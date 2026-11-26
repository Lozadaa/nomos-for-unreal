using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// La conversación viva (docs/vivo-ui.md): un hilo de bloques, no solo burbujas. Mensajes con sus marcas, respuestas de
    /// Nomos con componentes (Editor/Bloques), tarjetas de tarea vivas, líneas de actividad de los agentes, Nomos escribiendo
    /// con lo que hace y separadores de día. Se reconcilia por claves: lo que ya está en pantalla no se recrea ni salta;
    /// lo nuevo entra abajo en 180 ms y, si estás leyendo arriba, sale «N nuevos».
    /// </summary>
    public class NomosConversacion
    {
        public const string NoPudeLeer = NomosCarga.TextoError;
        public const string SinSeleccion = "Selecciona algo en la escena para hablar de eso";
        static readonly string[] Sugerencias = { "Baja la cámara 40 cm", "¿Qué estás haciendo?", "Enséñame lo último" };
        static readonly string[] Ordenes = { "parar", "seguir", "estado", "recargar" };
        const int MaxActividad = 40;

        public readonly VisualElement Raiz = new VisualElement();
        public readonly NomosCarga Carga;
        readonly ScrollView lista = new ScrollView();
        readonly VisualElement hilo = new VisualElement(), seleccion, ordenes;
        readonly Button nuevos, enviar;
        readonly TextField caja;
        readonly Action<string> abrirTarea;
        /// <summary>Chat de una tarea (docs/plan-tarea-chat.md): su id; null en la conversación general.</summary>
        public readonly string Tarea;
        // la última respuesta de GET /tasks/<id>/chat: turno, agente y línea viva
        Dictionary<string, object> chat;
        readonly HashSet<EntityId> quitados = new HashSet<EntityId>();
        readonly Dictionary<string, VisualElement> enPantalla = new Dictionary<string, VisualElement>();
        readonly Dictionary<string, string> firmas = new Dictionary<string, string>();
        readonly List<(DateTime cuando, Agente agente, Toque toque)> actividad = new List<(DateTime, Agente, Toque)>();
        readonly List<(string clave, DateTime cuando, string texto)> enviando = new List<(string, DateTime, string)>();
        readonly HashSet<string> gruposAbiertos = new HashSet<string>(), historialAbierto = new HashSet<string>();
        // ponytail: cuántos archivos mandó a la papelera cada «Deshacer» de esta sesión; el servicio no lo guarda
        readonly Dictionary<string, int> aLaPapelera = new Dictionary<string, int>();
        // avisos sonoros: lo que ya estaba al abrir no suena (NomosSonidos)
        readonly AvisadorSonoro avisador = new AvisadorSonoro();
        List<object> mensajes = new List<object>();
        string ultimo;
        bool leido, primera = true;
        int sinVer;

        /// <summary>El último aviso de sesión caída de Claude Code (la fila de estado lo enseña mientras dure); null si no hay.</summary>
        public string Sesion { get; private set; }

        public NomosConversacion(Action<string> abrirTarea, string tarea = null)
        {
            this.abrirTarea = abrirTarea;
            Tarea = tarea;
            Raiz.AddToClassList("crece");
            Carga = new NomosCarga(Refrescar);
            Raiz.Add(Carga.LineaError);
            var zona = NomosUI.Caja("zona-hilo");
            lista.AddToClassList("lista");
            lista.Add(hilo);
            zona.Add(lista);
            nuevos = NomosUI.BotonIcono("chevron-down", " ", () => Bajar(true), "pastilla-nuevos");
            nuevos.style.display = DisplayStyle.None;
            zona.Add(nuevos);
            Raiz.Add(zona);
            NomosUI.Fantasmas(hilo, 3);
            lista.verticalScroller.valueChanged += _ =>
            {
                // solo lo que mueves tú decide si sigues pegado al final; nuestra bajada animada pasa por valores intermedios
                if (!Bajando) pegado = CercaDelFinal();
                if (CercaDelFinal()) { sinVer = 0; nuevos.style.display = DisplayStyle.None; }
            };
            // pegado al final: si crece lo de dentro (la burbuja de «escribiendo», una captura que carga, un mensaje que entra)
            // o encoge el hueco (la caja de escribir crece), sigues viendo lo último. Si subiste a leer, no se mueve nada.
            EventCallback<GeometryChangedEvent> seguir = e =>
            {
                if (pegado && !Bajando && !Mathf.Approximately(e.oldRect.height, e.newRect.height)) lista.scrollOffset = new Vector2(0, float.MaxValue);
            };
            lista.contentContainer.RegisterCallback(seguir);
            lista.contentViewport.RegisterCallback(seguir);

            ordenes = NomosUI.Caja("ordenes");
            ordenes.style.display = DisplayStyle.None;
            Raiz.Add(ordenes);

            var escribir = NomosUI.Fila("escribir");
            caja = NomosUI.Campo(Tarea == null ? "Pídele algo a Nomos" : "Escríbele a esta tarea", Enviar, varias: true);
            caja.tooltip = Tarea == null ? "Enter envía, Mayús+Enter salta de línea. Escribe / para órdenes: parar, seguir, estado, recargar."
                : "Enter envía, Mayús+Enter salta de línea. Le llega a su agente; si está parada, la arranca.";
            caja.RemoveFromClassList("campo");
            // crece con lo que escribes (las líneas largas doblan) hasta su tope y desde ahí desliza
            caja.style.whiteSpace = WhiteSpace.Normal;
            caja.verticalScrollerVisibility = ScrollerVisibility.Auto;
            // lo que estabas escribiendo sobrevive a la recarga de scripts (compilar vacía la ventana)
            caja.SetValueWithoutNotify(SessionState.GetString(ClaveBorrador, ""));
            caja.RegisterValueChangedCallback(e => { SessionState.SetString(ClaveBorrador, e.newValue ?? ""); AlEscribir(e.newValue); });
            escribir.Add(caja);
            // con qué modelo corre: el orquestador en el chat principal, el agente de la tarea en el suyo
            modelo = NomosUI.BotonIcono("chevron-down", " ", AbrirModelos, "texto", "modelo");
            modelo.name = "modelo";
            modelo.style.display = DisplayStyle.None;
            escribir.Add(modelo);
            PintarModelo();
            NomosModelos.Pedir();
            enviar = NomosUI.BotonIcono("arrow-up", null, () => { var t = caja.value?.Trim(); if (!string.IsNullOrEmpty(t)) Enviar(t); });
            enviar.RemoveFromClassList("boton");
            enviar.AddToClassList("enviar");
            enviar.tooltip = "Enviar (Enter). Mayús+Enter salta de línea.";
            escribir.Add(enviar);
            Raiz.Add(escribir);
            AlEscribir(caja.value);

            seleccion = NomosUI.Caja("seleccion");
            if (Tarea == null) Raiz.Add(seleccion);   // en el chat de una tarea no viaja la selección
            PintarSeleccion();
            Raiz.RegisterCallback<AttachToPanelEvent>(_ => { Selection.selectionChanged += CambioSeleccion; NomosVivo.NuevoToque += AlTocar; NomosModelos.Cambio += PintarModelo; PintarModelo(); });
            Raiz.RegisterCallback<DetachFromPanelEvent>(_ => { Selection.selectionChanged -= CambioSeleccion; NomosVivo.NuevoToque -= AlTocar; NomosModelos.Cambio -= PintarModelo; });
        }

        public void Refrescar() => NomosServicio.Get(Tarea == null ? "/messages" : $"/tasks/{Uri.EscapeDataString(Tarea)}/chat", Recibir);

        /// <summary>Sin servicio no es un error (la fila de estado ya lo dice); 2xx se pinta; lo demás, la línea de error.</summary>
        public void Recibir(NomosServicio.Respuesta r)
        {
            if (r.SinServicio) return;
            if (r.Ok) Pintar(r.Texto); else Error();
        }

        double ultimoError;

        void Error()
        {
            // una respuesta ilegible se anota con su motivo; y se vuelve a pedir al segundo, una vez por racha de fallos
            double ahora = EditorApplication.timeSinceStartup;
            if (ahora - ultimoError > 10) Raiz.schedule.Execute(Refrescar).StartingIn(1000);
            ultimoError = ahora;
            Carga.Error();
            if (!leido) hilo.Clear();
            hilo.Query(className: "sugerencias").ForEach(l => l.RemoveFromHierarchy());
        }

        /// <summary>Pinta la respuesta de GET /messages: solo cambia lo que cambió.</summary>
        public void Pintar(string json)
        {
            if (json == null || json != ultimo)
            {
                List<object> datos;
                try
                {
                    var leido = Json.Parse(json);
                    chat = Tarea == null ? null : Json.Obj(leido) ?? throw new FormatException();
                    datos = Tarea == null ? leido as List<object> ?? throw new FormatException() : Json.Lista(Json.De(chat, "items"));
                }
                catch (FormatException e)
                {
                    Debug.LogWarning($"Nomos: no pude leer {(Tarea == null ? "/messages" : "el chat de la tarea " + Tarea)}: {e.Message} ({(json == null ? "sin cuerpo" : json.Length + " caracteres")})");
                    Error();
                    return;
                }
                ultimo = json;
                mensajes = datos;
                if (Tarea == null)
                {
                    NomosSonidos.Sonar(avisador.Refresco(AvisadorSonoro.DeMensajes(datos)));
                    Sesion = datos.Select(m => Json.Str(m, "fallo", null)).LastOrDefault(f => f != null && f.Contains("claude auth login"));
                }
            }
            Carga.Bien();
            if (!leido) hilo.Clear();
            leido = true;
            Reconciliar();
        }

        // ---------------- el hilo ----------------

        struct Item { public string Clave, Firma; public DateTime Cuando; public Func<VisualElement> Crear; }

        /// <summary>Lo que va en el hilo, en orden: separadores de día, mensajes, actividad, lo que se está enviando y Nomos escribiendo.</summary>
        List<Item> Items()
        {
            var items = new List<Item>();
            if (Tarea != null) items.AddRange(ItemsDeTarea());
            else foreach (var m in mensajes)
            {
                var mm = m;
                items.Add(new Item { Clave = "m:" + Json.Str(m, "id"), Cuando = NomosUI.Fecha(Json.Str(m, "createdAt")) ?? DateTime.UtcNow, Firma = Json.Write(m), Crear = () => Mensaje(mm) });
            }
            // la actividad seguida de un mismo agente se pliega en un grupo
            for (int i = 0; i < actividad.Count;)
            {
                int j = i;
                while (j + 1 < actividad.Count && actividad[j + 1].agente.runId == actividad[i].agente.runId) j++;
                var grupo = actividad.GetRange(i, j - i + 1);
                string clave = "a:" + actividad[i].agente.runId + ":" + actividad[i].cuando.Ticks;
                items.Add(new Item { Clave = clave, Cuando = grupo[0].cuando, Firma = grupo.Count + "|" + gruposAbiertos.Contains(clave), Crear = () => Actividad(clave, grupo) });
                i = j + 1;
            }
            foreach (var e in enviando)
            {
                var ee = e;
                items.Add(new Item { Clave = ee.clave, Cuando = ee.cuando, Firma = "enviando", Crear = () => Envoltura(MiBurbuja(ee.texto, ee.cuando.ToString("o"), "enviando", null, null)) });
            }
            items.Sort((a, b) => a.Cuando.CompareTo(b.Cuando));
            var conDias = new List<Item>();
            string dia = null;
            foreach (var it in items)
            {
                string d = it.Cuando.ToLocalTime().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                if (d != dia) { dia = d; var cuando = it.Cuando; conDias.Add(new Item { Clave = "d:" + d, Cuando = cuando, Firma = Dia(cuando), Crear = () => Separador(cuando) }); }
                conDias.Add(it);
            }
            if (Escribiendo() is string que)
            {
                var (nombre, color) = QuienEscribe();
                conDias.Add(new Item { Clave = "escribiendo", Cuando = DateTime.MaxValue, Firma = que + nombre, Crear = () => BurbujaEscribiendo(que, nombre, color) });
            }
            return conDias;
        }

        void Reconciliar()
        {
            var items = Items();
            bool abajo = primera || pegado;
            var claves = new HashSet<string>(items.Select(i => i.Clave));
            foreach (var k in enPantalla.Keys.Where(k => !claves.Contains(k)).ToList()) { enPantalla[k].RemoveFromHierarchy(); enPantalla.Remove(k); firmas.Remove(k); }
            hilo.Query(className: "sugerencias").ForEach(f => f.RemoveFromHierarchy());
            hilo.Query(className: "fantasma").ForEach(f => f.RemoveFromHierarchy());
            int nuevosAhora = 0, entrando = 0;
            for (int i = 0; i < items.Count; i++)
            {
                var it = items[i];
                if (!enPantalla.TryGetValue(it.Clave, out var e) || firmas[it.Clave] != it.Firma)
                {
                    var nuevo = it.Crear();
                    if (e != null)
                    {
                        int at = hilo.IndexOf(e); e.RemoveFromHierarchy(); hilo.Insert(Math.Max(0, Math.Min(at, hilo.childCount)), nuevo);
                        if (it.Clave.StartsWith("m:")) nuevosAhora++;   // un avance (paso, tarea) también es una novedad
                    }
                    else { if (!primera) Entrar(nuevo, Math.Min(entrando++ * 40, 200)); if (!it.Clave.StartsWith("d:") && it.Clave != "escribiendo") nuevosAhora++; }
                    enPantalla[it.Clave] = e = nuevo;
                    firmas[it.Clave] = it.Firma;
                }
                if (hilo.IndexOf(e) != i) { e.RemoveFromHierarchy(); hilo.Insert(Math.Min(i, hilo.childCount), e); }
            }
            // las tarjetas de tarea están vivas: se ponen al día con el sondeo de Tareas, sin recrearse
            hilo.Query(className: "con-flecha").ForEach(t => { if (t.name != null && t.name.StartsWith("tarea-")) BloqueTarea.Pintar(t, t.name.Substring(6)); });
            if (mensajes.Count == 0 && enviando.Count == 0 && Escribiendo() == null) hilo.Add(Vacio());
            if (nuevosAhora > 0)
            {
                if (abajo) Bajar(primera);
                else { sinVer += nuevosAhora; nuevos.Q<Label>().text = $"{sinVer} {(sinVer == 1 ? "novedad" : "novedades")}"; nuevos.style.display = DisplayStyle.Flex; }
            }
            primera = false;
        }

        bool CercaDelFinal() => lista.verticalScroller.highValue - lista.verticalScroller.value < 40;

        /// <summary>Estás viendo lo último (true al abrir). Lo cambia tu rueda o tu barra, no lo que llega.</summary>
        bool pegado = true;
        double bajandoHasta;
        bool Bajando => EditorApplication.timeSinceStartup < bajandoHasta;

        /// <summary>Para las pruebas: como si la persona hubiera subido a leer (false) o vuelto al final (true).</summary>
        internal bool Pegado { get => pegado; set => pegado = value; }

        void Bajar(bool ya)
        {
            pegado = true;
            bajandoHasta = EditorApplication.timeSinceStartup + 0.3;
            sinVer = 0;
            nuevos.style.display = DisplayStyle.None;
            if (ya) { lista.schedule.Execute(() => lista.scrollOffset = new Vector2(0, float.MaxValue)); return; }
            // baja suave, 180 ms con salida suave, hasta lo último (se mide un fotograma después, cuando ya creció)
            lista.schedule.Execute(() =>
            {
                float desde = lista.scrollOffset.y, hasta = Mathf.Max(0, lista.contentContainer.layout.height - lista.contentViewport.layout.height);
                double t0 = EditorApplication.timeSinceStartup;
                IVisualElementScheduledItem paso = null;
                paso = lista.schedule.Execute(() =>
                {
                    float t = Mathf.Clamp01((float)((EditorApplication.timeSinceStartup - t0) / 0.18));
                    lista.scrollOffset = new Vector2(0, Mathf.Lerp(desde, hasta, 1 - (1 - t) * (1 - t)));
                    if (t >= 1) paso.Pause();
                }).Every(16);
            }).StartingIn(30);
        }

        /// <summary>Entrada: sube 8 px y aparece en 180 ms (la clase «entra» se quita un fotograma después).</summary>
        static void Entrar(VisualElement e, long retraso = 0)
        {
            e.AddToClassList("entra");
            e.schedule.Execute(() => e.RemoveFromClassList("entra")).StartingIn(16 + retraso);
        }

        static VisualElement Envoltura(VisualElement dentro)
        {
            var b = NomosUI.Caja("item");
            b.Add(dentro);
            return b;
        }

        static string Dia(DateTime cuando)
        {
            var d = cuando.ToLocalTime().Date;
            return d == DateTime.Now.Date ? "Hoy" : d == DateTime.Now.Date.AddDays(-1) ? "Ayer" : d.ToString("d 'de' MMMM", new CultureInfo("es-ES"));
        }

        static VisualElement Separador(DateTime cuando)
        {
            var s = NomosUI.Fila("separador");
            s.Add(NomosUI.Caja("raya"));
            s.Add(NomosUI.Texto(Dia(cuando), "faint", "sep-8"));
            s.Add(NomosUI.Caja("raya", "sep-8"));
            return s;
        }

        VisualElement Vacio()
        {
            var v = NomosUI.Caja("sugerencias");
            if (Tarea != null)
            {
                v.Add(NomosUI.Vacio("Nadie ha trabajado todavía en esta tarea.\nPulsa Empezar, o escríbele abajo qué quieres y arranca sola."));
                return v;
            }
            v.Add(NomosUI.Vacio("Todavía no le has pedido nada a Nomos.\nEscribe abajo qué quieres hacer, o empieza por:"));
            var chips = NomosUI.Caja("chips", "chips-centro");
            foreach (var s in Sugerencias)
            {
                var texto = s;
                var chip = new Button(() => { caja.value = texto; caja.Focus(); }) { text = s };
                chip.AddToClassList("chip");
                chip.AddToClassList(NomosUI.Pulsable);
                chips.Add(chip);
            }
            v.Add(chips);
            return v;
        }

        // ---------------- mensajes ----------------

        /// <summary>Estado de un mensaje de la persona, de los campos de GET /messages (docs/vivo-protocolo.md).</summary>
        public static string Estado(object m)
        {
            if (Json.Str(m, "fallo", null) != null) return "fallo";
            string s = Json.Str(m, "state");
            if (s == "respondiendo") return "respondiendo";
            if (s == "leido" || s == "respondido") return "leido";
            return Json.Bool(m, "entregado") ? "entregado" : "enviado";
        }

        VisualElement Mensaje(object m)
        {
            var bloque = NomosUI.Caja("item");
            string id = Json.Str(m, "id"), de = Json.Str(m, "from", null), texto = Json.Str(m, "text");
            if (de != null)
            {
                // un compañero: a la izquierda, con su nombre; sin marcas, que son de lo que escribes tú
                var suya = NomosUI.Caja("burbuja", "nomos-dice");
                suya.Add(NomosUI.Texto(de, "faint"));
                suya.Add(NomosUI.Texto(texto));
                Copiable(suya, texto);
                bloque.Add(suya);
            }
            else bloque.Add(MiBurbuja(texto, Json.Str(m, "createdAt"), Estado(m), Json.Str(m, "contexto", null), Json.Str(m, "reaccion", null), Json.De(m, "coste")));
            var actividad = Json.Lista(Json.De(m, "actividad"));
            if (actividad.Count > 0) bloque.Add(ActividadViva(id, actividad));

            if (de == null && Json.Bool(m, "demora"))
                bloque.Add(NomosUI.Texto("Nomos está arrancando, tarda más de lo normal", "demora"));
            if (de == null && Json.Str(m, "fallo", null) is string fallo)
            {
                var cajaFallo = NomosUI.Caja("fallo");
                cajaFallo.Add(NomosUI.Texto(fallo, "aviso"));
                var otra = NomosUI.BotonIcono("rotate-cw", "Reintentar", () => Enviar(texto));
                otra.tooltip = "Vuelve a enviar este mensaje";
                cajaFallo.Add(otra);
                bloque.Add(cajaFallo);
            }
            foreach (var a in Json.Lista(Json.De(m, "avisos")).Where(a => Json.Str(a, "tipo") == "sin_cerrar"))
                bloque.Add(SinCerrar(Json.Str(a, "text"), Json.Str(a, "taskId")));
            foreach (var a in Json.Lista(Json.De(m, "avisos")).Where(a => Json.Str(a, "tipo") != "fallo" && Json.Str(a, "tipo") != "sin_cerrar"))
                bloque.Add(Json.Str(a, "taskId", null) is string deTarea && Json.Str(a, "tipo").StartsWith("tarea_") ? AvisoDeTarea(a, deTarea) : NomosUI.Texto(Json.Str(a, "text"), "aviso-nomos"));

            // lo que Nomos creó a partir del mensaje: la tarjeta viva de la tarea, la misma que el bloque `tarea`
            var ctx = new ContextoBloque { MessageId = id, AbrirTarea = abrirTarea, Refrescar = Refrescar, Ventana = Raiz };
            // una tarea, una tarjeta por mensaje: si una respuesta trae su bloque `tarea`, va ahí, junto a la respuesta
            var enRespuestas = new HashSet<string>(Json.Lista(Json.De(m, "replies")).SelectMany(r => Json.Lista(Json.De(r, "bloques")))
                .Where(b => Json.Str(b, "tipo") == "tarea").Select(b => Json.Str(b, "taskId")));
            foreach (var taskId in Json.Lista(Json.De(m, "links")).Where(l => Json.Str(l, "kind") != "correction").Select(l => Json.Str(l, "taskId")).Distinct().Where(id => !enRespuestas.Contains(id)))
                bloque.Add(Tarjeta(ctx, taskId));   // la misma tarjeta cambia en su sitio: en marcha, hecha (resultado) o atascada

            bool primeraRespuesta = true;
            foreach (var r in Json.Lista(Json.De(m, "replies")))
            {
                // varias respuestas seguidas: solo la primera lleva el nombre
                var respuesta = NomosUI.Caja("burbuja", "nomos-dice", "md");
                if (primeraRespuesta) respuesta.Add(NomosUI.Texto("Nomos", "faint"));
                primeraRespuesta = false;
                respuesta.Add(NomosMarkdown.Etiqueta(Json.Str(r, "text")));
                Copiable(respuesta, Json.Str(r, "text"));
                bloque.Add(respuesta);
                foreach (var b in Json.Lista(Json.De(r, "bloques")))
                {
                    var e = NomosBloques.Dibujar(ctx, b);
                    if (Json.Str(b, "tipo") == "tarea") e.name = "tarea-" + Json.Str(b, "taskId");
                    bloque.Add(e);
                }
            }
            return bloque;
        }

        // ---------------- el chat de una tarea (GET /tasks/<id>/chat) ----------------

        /// <summary>Lo que dice su agente, cada paso y prueba (con capturas), cada archivo que toca, tus mensajes y sus cambios de estado.</summary>
        List<Item> ItemsDeTarea()
        {
            var items = new List<Item>();
            int i = 0;
            foreach (var it in mensajes)
            {
                var x = it;
                string tipo = Json.Str(x, "tipo"), at = Json.Str(x, "at");
                var paso = Json.De(x, "paso");
                string clave = tipo == "mensaje" ? "m:" + Json.Str(x, "id") : tipo == "paso" ? "p:" + Json.Str(paso, "id", at) : $"{tipo}:{at}:{i}";
                i++;
                items.Add(new Item { Clave = clave, Cuando = NomosUI.Fecha(at) ?? DateTime.UtcNow, Firma = Json.Write(x), Crear = () => ElementoDeTarea(x) });
            }
            return items;
        }

        VisualElement ElementoDeTarea(object x)
        {
            string tipo = Json.Str(x, "tipo"), texto = Json.Str(x, "texto");
            var item = NomosUI.Caja("item");
            switch (tipo)
            {
                case "mensaje" when Json.Str(x, "de") != "nomos":
                    item.Add(MiBurbuja(texto, Json.Str(x, "at"), Json.Bool(x, "leido") ? "leido" : "enviado", null, null));
                    break;
                case "mensaje":
                case "agente":
                {
                    // lo que dice su agente (o lo que le pasó el orquestador): burbuja de Nomos con su nombre y su color
                    var b = NomosUI.Caja("burbuja", "nomos-dice", "md");
                    var cabeza = NomosUI.Fila();
                    if (ColorUtility.TryParseHtmlString(Json.Str(x, "color"), out var c)) cabeza.Add(NomosUI.PuntoAgente(c));
                    cabeza.Add(NomosUI.Texto(tipo == "mensaje" ? "Nomos (orquestador)" : Json.Str(x, "nombre", "Agente"), "faint"));
                    b.Add(cabeza);
                    b.Add(NomosMarkdown.Etiqueta(texto));
                    b.tooltip = NomosUI.Hora(Json.Str(x, "at"));
                    Copiable(b, texto);
                    item.Add(b);
                    break;
                }
                case "paso":
                    item.Add(Paso(Json.De(x, "paso")));
                    break;
                case "archivo":
                {
                    var fila = NomosUI.Fila("linea-actividad");
                    if (ColorUtility.TryParseHtmlString(Json.Str(x, "color"), out var c)) fila.style.borderLeftColor = c;
                    fila.Add(NomosUI.Icono("file", "i-faint"));
                    fila.Add(NomosUI.Texto(texto, "apoyo", "corta", "sep-8"));
                    string ruta = Json.Str(x, "archivo");
                    fila.tooltip = ruta + "\nClic: mostrarlo en el proyecto.";
                    NomosUI.AlPulsar(fila, () => { var o = AssetDatabase.LoadMainAssetAtPath(ruta); if (o != null) EditorGUIUtility.PingObject(o); });
                    item.Add(fila);
                    break;
                }
                default:
                    item.Add(NomosUI.Texto(texto, "aviso-nomos"));
                    break;
            }
            return item;
        }

        /// <summary>El chat general anuncia lo que pasa en una tarea en una línea, con el chip que lleva a su chat.</summary>
        VisualElement AvisoDeTarea(object a, string taskId)
        {
            string tipo = Json.Str(a, "tipo");
            var fila = NomosUI.Fila("aviso-tarea");
            fila.Add(NomosUI.Icono(tipo == "tarea_hecha" ? "circle-check" : tipo == "tarea_pregunta" ? "message-square" : "circle-dot",
                tipo == "tarea_hecha" ? "i-ok" : tipo == "tarea_pregunta" ? "i-attn" : "i-faint"));
            var t = NomosUI.Texto(Json.Str(a, "text"), "apoyo", "sep-8");
            t.AddToClassList("crece");
            fila.Add(t);
            var ir = NomosUI.BotonIcono("chevron-right", "Su chat", () => abrirTarea?.Invoke(taskId), "texto", "apoyo");
            ir.tooltip = "Abrir el chat de esta tarea";
            fila.Add(ir);
            fila.tooltip = NomosUI.Hora(Json.Str(a, "at"));
            return fila;
        }

        // ---------------- lo que Nomos hace por un mensaje (`actividad`) ----------------

        /// <summary>
        /// Bajo el pedido de la persona: la última acción, con giro mientras está «ahora», marca al terminar y el motivo si
        /// falló; «N cambios» despliega el historial (pasos y tareas, con su hora al pasar el ratón; lo creado se selecciona).
        /// </summary>
        VisualElement ActividadViva(string messageId, List<object> actividad)
        {
            var caja = NomosUI.Caja("actividad-viva");
            var ultima = actividad.Last();
            var fila = NomosUI.Fila("linea-viva");
            var hechos = actividad.Where(a => Json.Str(a, "tipo") == "paso" && Json.Str(a, "estado") == "hecho").ToList();
            var sinDeshacer = hechos.Where(a => !Json.Bool(a, "deshecho")).ToList();
            bool todoDeshecho = hechos.Count > 0 && sinDeshacer.Count == 0;
            fila.Add(todoDeshecho ? NomosUI.Icono("undo-2", "i-faint", "i-deshecho") : IconoDe(ultima));
            var texto = NomosUI.Texto(todoDeshecho ? Deshecho(messageId, hechos.Count) : TextoActividad(ultima), "apoyo", "corta", "sep-8");
            texto.AddToClassList("crece");
            fila.Add(texto);
            fila.tooltip = NomosUI.Hora(Json.Str(ultima, "at")) + ErroresDePrueba(ultima, 10);
            // con un solo paso también hay historial si trae algo que ver ahí: su antes y después o los errores de una prueba
            if (actividad.Count > 1 || actividad.Any(a => Json.De(a, "capturas") != null || Json.Lista(Json.De(a, "errores")).Count > 0))
            {
                bool abierto = historialAbierto.Contains(messageId);
                var ver = NomosUI.BotonIcono(abierto ? "chevron-down" : "chevron-right", $"{actividad.Count} cambio{(actividad.Count == 1 ? "" : "s")}", null, "texto", "apoyo");
                ver.clicked += () => { if (!historialAbierto.Remove(messageId)) historialAbierto.Add(messageId); firmas["m:" + messageId] = ""; Reconciliar(); };
                ver.tooltip = abierto ? "Ocultar el historial" : "Ver todo lo que hizo";
                fila.Add(ver);
                BotonDeshacer(fila, texto, messageId, actividad, sinDeshacer);
                caja.Add(fila);
                if (abierto)
                {
                    var historial = NomosUI.Caja("historial");
                    foreach (var a in actividad) historial.Add(Paso(a));
                    caja.Add(historial);
                }
            }
            else { BotonDeshacer(fila, texto, messageId, actividad, sinDeshacer); caja.Add(fila); }
            return caja;
        }

        // ---------------- antes y después de un paso (capturas) ----------------

        readonly HashSet<string> comparacionAbierta = new HashSet<string>();

        /// <summary>Un paso con `capturas`: botón `images` a la derecha que despliega debajo su antes y después (y lo pliega).</summary>
        void BotonCapturas(VisualElement paso, VisualElement fila, object a)
        {
            var capturas = Json.De(a, "capturas");
            if (capturas == null) return;
            string clave = Json.Str(a, "id", Json.Str(a, "at"));
            VisualElement abierta = null;
            void Pintar()
            {
                abierta?.RemoveFromHierarchy();
                abierta = null;
                if (!comparacionAbierta.Contains(clave)) return;
                abierta = BloqueComparacion.Caja(Json.Str(capturas, "antes"), Json.Str(capturas, "despues"));
                abierta.AddToClassList("comparacion-paso");
                paso.Add(abierta);
            }
            var ver = NomosUI.BotonIcono("images", null, () => { if (!comparacionAbierta.Remove(clave)) comparacionAbierta.Add(clave); Pintar(); }, "texto", "boton-capturas");
            ver.tooltip = "Ver antes y después";
            fila.Add(ver);
            Pintar();
        }

        // ---------------- deshacer un pedido entero (NomosDeshacer) ----------------

        public const string CambiosDespues = "Hiciste cambios después: deshazlos primero con Ctrl+Z";
        public const string NadaQueDeshacer = "No queda nada que deshacer";

        string Deshecho(string messageId, int pasos) => $"Deshecho · {pasos} paso{(pasos == 1 ? "" : "s")}"
            + (aLaPapelera.TryGetValue(messageId, out var n) ? $" · {n} archivo{(n == 1 ? "" : "s")} a la papelera" : "");

        /// <summary>«Deshacer» a la derecha de «N cambios», si hay pasos hechos sin deshacer y ninguno en marcha.</summary>
        void BotonDeshacer(VisualElement fila, Label texto, string messageId, List<object> actividad, List<object> sinDeshacer)
        {
            if (sinDeshacer.Count == 0 || actividad.Any(a => Json.Str(a, "tipo") == "paso" && Json.Str(a, "estado") == "ahora")) return;
            var boton = NomosUI.BotonIcono("undo-2", "Deshacer", () => DeshacerPedido(messageId, sinDeshacer, texto), "texto", "apoyo");
            boton.name = "deshacer";
            boton.tooltip = $"Deshace todo lo que hizo Nomos por este mensaje ({sinDeshacer.Count} paso{(sinDeshacer.Count == 1 ? "" : "s")})";
            fila.Add(boton);
        }

        void DeshacerPedido(string messageId, List<object> pasos, Label texto)
        {
            var r = NomosDeshacer.Deshacer(pasos.Select(a => new NomosDeshacer.PasoHecho
            {
                Id = Json.Str(a, "id"), Texto = Json.Str(a, "texto"),
                ArchivosCreados = Json.Lista(Json.De(Json.De(Json.De(a, "cambios"), "archivos"), "creados")).Select(x => x?.ToString()).Where(x => !string.IsNullOrEmpty(x)).ToList(),
            }).ToList());
            if (!r.Ok)
            {
                // sin diálogo: la línea viva lo dice 6 s en attn y vuelve a lo que era
                string antes = texto.text;
                texto.text = r.Motivo == "cambios_despues" ? CambiosDespues : NadaQueDeshacer;
                texto.AddToClassList("aviso-deshacer");
                texto.schedule.Execute(() => { texto.text = antes; texto.RemoveFromClassList("aviso-deshacer"); }).StartingIn(6000);
                return;
            }
            if (r.ALaPapelera.Count > 0) aLaPapelera[messageId] = r.ALaPapelera.Count;
            NomosServicio.Post("/vivo/deshecho", new Dictionary<string, object> { { "messageId", messageId }, { "pasos", r.Deshechos.Cast<object>().ToList() } },
                (Action<NomosServicio.Respuesta>)(_ => Refrescar()));
        }

        VisualElement Paso(object a)
        {
            var paso = NomosUI.Caja("paso-historial");
            var fila = NomosUI.Fila();
            if (Json.Bool(a, "deshecho"))
            {
                // deshecho por la persona: faint, tachado y con el icono de deshacer
                paso.AddToClassList("deshecho");
                fila.Add(NomosUI.Icono("undo-2", "i-faint", "i-deshecho"));
                var tachado = NomosUI.Texto("<s><noparse>" + TextoActividad(a) + "</noparse></s>", "apoyo", "sep-8");
                tachado.enableRichText = true;
                fila.Add(tachado);
                paso.tooltip = NomosUI.Hora(Json.Str(a, "at")) + " · deshecho";
                paso.Add(fila);
                return paso;
            }
            fila.Add(IconoDe(a));
            fila.Add(NomosUI.Texto(TextoActividad(a), "apoyo", "sep-8", "crece"));
            BotonCapturas(paso, fila, a);
            paso.tooltip = NomosUI.Hora(Json.Str(a, "at")) + (Json.Num(a, "ms") > 0 ? $" · {Json.Num(a, "ms") / 1000:0.#} s" : "") + ErroresDePrueba(a, 10);
            paso.Add(fila);
            // los errores de una prueba, como mucho 3 y «y N más»
            var errores = Json.Lista(Json.De(a, "errores")).Select(x => x?.ToString()).ToList();
            foreach (var e in errores.Take(3)) paso.Add(NomosUI.Texto(e, "t-detalle", "error-prueba"));
            if (errores.Count > 3) paso.Add(NomosUI.Texto($"y {errores.Count - 3} más", "t-detalle", "error-prueba"));
            var cambios = Json.De(a, "cambios");
            var creados = Json.Lista(Json.De(cambios, "creados")).Select(x => x?.ToString()).Where(x => !string.IsNullOrEmpty(x)).ToList();
            if (creados.Count > 0)
            {
                var chips = NomosUI.Caja("chips", "chips-cambios");
                foreach (var ruta in creados.Take(5))
                {
                    var r = ruta;
                    var chip = NomosUI.BotonIcono("box", r.Split('/').Last(), () =>
                    {
                        var go = NomosVivo.Buscar("/" + r);
                        if (go == null) return;
                        Selection.activeGameObject = go;
                        SceneView.lastActiveSceneView?.FrameSelected();
                    }, "chip-objeto", "apoyo");
                    chip.tooltip = NomosVivo.Buscar("/" + r) != null ? "Seleccionar " + r : r + " " + BloqueObjeto.NoEsta;
                    chip.SetEnabled(NomosVivo.Buscar("/" + r) != null);
                    chips.Add(chip);
                }
                int mod = Json.Lista(Json.De(cambios, "modificados")).Count, bor = Json.Lista(Json.De(cambios, "borrados")).Count;
                if (mod + bor > 0) chips.Add(NomosUI.Texto((mod > 0 ? $"{mod} cambiado{(mod == 1 ? "" : "s")}" : "") + (mod > 0 && bor > 0 ? " · " : "") + (bor > 0 ? $"{bor} borrado{(bor == 1 ? "" : "s")}" : ""), "faint", "sep-8"));
                paso.Add(chips);
            }
            return paso;
        }

        /// <summary>El texto de una entrada; si falló, con el motivo en llano.</summary>
        public static string TextoActividad(object a)
        {
            string texto = Json.Str(a, "texto"), error = Json.Str(a, "error", null);
            if (Json.Bool(a, "prueba") && Json.Str(a, "estado") == "hecho") return TextoPrueba(a);
            if (Json.Str(a, "estado") != "error" || error == null) return texto;
            string llano = error == "editor_cerrado" ? "Unity estaba cerrado" : error == "sin_respuesta" ? "no respondió en 10 minutos"
                : error == "paso_repetido" ? "ya estaba hecho" : error.Split('\n')[0];
            return $"{texto}: {llano}";
        }

        // ---------------- una prueba (nomos unity probar) ----------------

        /// <summary>«Probé el juego 5 s: sin errores», «…: 2 errores» o «…: falta Tablero».</summary>
        public static string TextoPrueba(object a)
        {
            var m = System.Text.RegularExpressions.Regex.Match(Json.Str(a, "texto"), @"(\d+) s");
            string base_ = m.Success ? $"Probé el juego {m.Groups[1].Value} s" : "Probé el juego";
            int errores = Json.Lista(Json.De(a, "errores")).Count;
            var faltan = (Json.Obj(Json.De(a, "objetos")) ?? new Dictionary<string, object>()).Where(o => !(o.Value is bool b && b)).Select(o => o.Key.Split('/').Last()).ToList();
            if (errores > 0) return $"{base_}: {errores} error{(errores == 1 ? "" : "es")}";
            if (faltan.Count > 0) return $"{base_}: falta {string.Join(", ", faltan.Take(3))}";
            return $"{base_}: sin errores";
        }

        /// <summary>Los errores de una prueba para el tooltip, uno por línea.</summary>
        static string ErroresDePrueba(object a, int max)
        {
            var errores = Json.Lista(Json.De(a, "errores")).Select(x => x?.ToString()).ToList();
            return errores.Count == 0 ? "" : "\n" + string.Join("\n", errores.Take(max)) + (errores.Count > max ? $"\ny {errores.Count - max} más" : "");
        }

        /// <summary>Una prueba: play mientras corre; al acabar circle-check, o triangle-alert en attn si encontró errores o faltan objetos.</summary>
        static VisualElement IconoDe(object a)
        {
            if (!Json.Bool(a, "prueba")) return IconoEstado(Json.Str(a, "estado"));
            string estado = Json.Str(a, "estado");
            if (estado == "ahora") return NomosUI.Icono("play", "i-run");
            if (estado == "error") return NomosUI.Icono("circle-x", "i-bad");
            return Json.Bool(a, "ok") ? NomosUI.Icono("circle-check", "i-ok") : NomosUI.Icono("triangle-alert", "i-attn");
        }

        /// <summary>loader-circle girando mientras está «ahora»; circle-check en ok al terminar; circle-x en bad si falló.</summary>
        static VisualElement IconoEstado(string estado)
        {
            if (estado == "ahora")
            {
                var giro = NomosUI.Icono("loader-circle", "i-run");
                float angulo = 0;
                giro.schedule.Execute(() => { angulo += 8; giro.style.rotate = new Rotate(new Angle(angulo, AngleUnit.Degree)); }).Every(16);
                return giro;
            }
            return estado == "error" ? NomosUI.Icono("circle-x", "i-bad") : NomosUI.Icono("circle-check", "i-ok");
        }

        /// <summary>«Nomos dejó «X» sin cerrar»: aviso de atención con «Marcar como hecha» y «Ver tarea».</summary>
        VisualElement SinCerrar(string texto, string idAviso = null)
        {
            var titulo = System.Text.RegularExpressions.Regex.Match(texto, "«(.+)»").Groups[1].Value;
            var tarea = NomosTareas.Todas().FirstOrDefault(t => string.IsNullOrEmpty(idAviso) ? Json.Str(t, "title") == titulo : Json.Str(t, "id") == idAviso);
            string taskId = string.IsNullOrEmpty(idAviso) ? Json.Str(tarea, "id") : idAviso;
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat", "aviso-atencion");
            var arriba = NomosUI.Fila();
            arriba.Add(NomosUI.Icono("bell", "i-attn"));
            var t = NomosUI.Texto(texto, "sep-8");
            t.AddToClassList("crece");
            arriba.Add(t);
            caja.Add(arriba);
            caja.tooltip = "Si ya está terminada, márcala como hecha; si no, pídele a Nomos que la cierre.";
            var aviso = NomosUI.Texto("", "aviso");
            aviso.style.display = DisplayStyle.None;
            var botones = NomosUI.Fila("abajo-8");
            var hecha = NomosUI.Boton("Marcar como hecha", () => NomosTareas.MarcarHecha(Raiz, taskId, titulo, motivo =>
            {
                aviso.text = motivo;
                aviso.style.display = motivo == null ? DisplayStyle.None : DisplayStyle.Flex;
                if (motivo == null) Refrescar();
            }), principal: true);
            hecha.AddToClassList("sep-derecha");
            hecha.SetEnabled(taskId.Length > 0);
            botones.Add(hecha);
            var ver = NomosUI.Boton("Ver tarea", () => abrirTarea?.Invoke(taskId));
            ver.SetEnabled(taskId.Length > 0);
            botones.Add(ver);
            caja.Add(botones);
            caja.Add(aviso);
            return caja;
        }

        static VisualElement Tarjeta(ContextoBloque ctx, string taskId)
        {
            var e = NomosBloques.Dibujar(ctx, new Dictionary<string, object> { { "tipo", "tarea" }, { "id", "l-" + taskId }, { "taskId", taskId } });
            e.name = "tarea-" + taskId;
            return e;
        }

        /// <summary>Tu burbuja: el texto tal cual; abajo a la derecha la hora y la marca de su estado; la reacción en su esquina.</summary>
        static VisualElement MiBurbuja(string texto, string creado, string estado, string contexto, string reaccion, object coste = null)
        {
            var burbuja = NomosUI.Caja("burbuja", "mia");
            burbuja.Add(NomosUI.Texto(texto));
            var pie = NomosUI.Caja("pie");
            string hora = NomosUI.Hora(creado);
            pie.Add(NomosUI.Texto(hora, "hora"));
            pie.Add(Marca(estado));
            pie.tooltip = Palabras(estado) + (hora.Length > 0 ? " · " + hora : "");
            if (TextoCoste(coste) is string gasto) pie.tooltip += "\n" + gasto;
            burbuja.Add(pie);
            if (contexto != null) burbuja.tooltip = "Contexto: " + contexto;
            Copiable(burbuja, texto);
            if (!string.IsNullOrEmpty(reaccion))
            {
                var chip = NomosUI.Texto(reaccion, "reaccion");
                chip.tooltip = "Nomos reaccionó";
                burbuja.Add(chip);
                chip.schedule.Execute(() => chip.AddToClassList("visible")).StartingIn(16);   // entra con un rebote de 120 ms
            }
            return burbuja;
        }

        /// <summary>
        /// Lo que costó el pedido (`coste` de GET /messages), en dos líneas para el tooltip de la hora; null sin medición
        /// (llega unos 30 s después de cerrar la run).
        /// </summary>
        public static string TextoCoste(object coste)
        {
            if (Json.Obj(coste) == null) return null;
            int s = (int)Math.Round(Json.Num(coste, "ms") / 1000);
            string tiempo = s < 60 ? $"{s} s" : $"{s / 60} min {s % 60} s";
            double entrada = Json.Num(coste, "entrada"), salida = Json.Num(coste, "salida");
            return $"Nomos tardó {tiempo} en {NomosUI.Cuenta((int)Json.Num(coste, "turnos"), "turno", "turnos")}\n"
                + $"{NomosUI.Tokens(entrada + salida)} tokens ({NomosUI.Tokens(entrada)} de entrada, {NomosUI.Tokens(salida)} de salida) · {NomosUI.Tokens(Json.Num(coste, "cache"))} de caché";
        }

        public static string Palabras(string estado)
        {
            switch (estado)
            {
                case "enviando": return "Enviando";
                case "entregado": return "Entregado: Nomos está arrancando";
                case "leido": return "Leído";
                case "respondiendo": return "Leído · Nomos está respondiendo";
                case "fallo": return "No llegó a Nomos";
                default: return "Enviado";
            }
        }

        /// <summary>Reloj, una marca, dos marcas (faint) o dos marcas azules; un aviso rojo si falló. Iconos de Lucide.</summary>
        public static VisualElement Marca(string estado)
        {
            string icono = estado == "enviando" ? "clock" : estado == "enviado" ? "check" : estado == "fallo" ? "circle-x" : "check-check";
            string tinte = estado == "fallo" ? "i-bad" : estado == "leido" || estado == "respondiendo" ? "i-run" : "i-faint";
            var marca = NomosUI.Icono(icono, "marca", tinte);
            marca.name = "marca-" + estado;
            return marca;
        }

        /// <summary>Qué dice la burbuja de Nomos escribiendo, o null si nadie escribe.</summary>
        string Escribiendo()
        {
            // chat de una tarea: la línea viva de su agente (la saca el servicio de su transcripción; nunca muda)
            if (Tarea != null)
            {
                string turno = Json.Str(chat, "turno", null);
                return turno == "trabajando" ? Json.Str(chat, "ahora", "Trabajando") : turno == "arrancando" ? "Arrancando a su agente" : null;
            }
            var ultimoMio = mensajes.LastOrDefault(m => Json.Str(m, "from", null) == null);
            if (ultimoMio == null) return null;
            string estado = Estado(ultimoMio);
            var director = NomosVivo.Agentes.Values.FirstOrDefault(a => a.rol == "director");
            if (estado == "respondiendo") return director != null && director.ahora.Length > 0 ? director.ahora : "escribiendo la respuesta";
            if ((estado == "leido" || estado == "entregado") && Json.Lista(Json.De(ultimoMio, "replies")).Count == 0 && director != null)
                return estado == "entregado" ? "leyendo tu mensaje" : director.ahora.Length > 0 ? director.ahora : "pensando";
            return null;
        }

        /// <summary>Quién escribe: el agente de la tarea, o el director en la conversación general.</summary>
        (string nombre, Color? color) QuienEscribe()
        {
            if (Tarea != null)
            {
                var ag = Json.De(chat, "agente");
                return (Json.Str(ag, "nombre", "Nomos"), ColorUtility.TryParseHtmlString(Json.Str(ag, "color"), out var c) ? c : (Color?)null);
            }
            var director = NomosVivo.Agentes.Values.FirstOrDefault(a => a.rol == "director");
            return (director?.nombre ?? "Nomos", director?.color);
        }

        /// <summary>Nomos escribiendo: nombre y color del agente, tres puntos que laten y lo que hace en faint.</summary>
        static VisualElement BurbujaEscribiendo(string que, string nombre, Color? color)
        {
            var b = NomosUI.Caja("burbuja", "nomos-dice", "escribiendo");
            b.name = "linea-viva";
            var cabeza = NomosUI.Fila();
            if (color.HasValue) cabeza.Add(NomosUI.PuntoAgente(color.Value));
            cabeza.Add(NomosUI.Texto(nombre, "faint"));
            b.Add(cabeza);
            var puntos = NomosUI.Fila("puntos", "abajo-4");
            for (int i = 0; i < 3; i++)
            {
                var p = NomosUI.Punto("e-cola");
                int fase = i, paso = 0;
                p.schedule.Execute(() => { paso++; p.EnableInClassList("apagado", (paso + fase) % 3 != 0); }).Every(300);
                puntos.Add(p);
            }
            b.Add(puntos);
            var ahora = NomosUI.Texto(que, "faint", "abajo-4");
            ahora.name = "ahora";
            b.Add(ahora);
            return b;
        }

        static void Copiable(VisualElement e, string texto) =>
            NomosUI.Menu(e, menu => menu.AddItem(new GUIContent("Copiar el texto"), false, () => EditorGUIUtility.systemCopyBuffer = texto));

        // ---------------- actividad de los agentes ----------------

        internal void AlTocar(Agente agente, Toque toque)
        {
            if (Tarea != null && agente.taskId != Tarea) return;   // en el chat de una tarea, solo lo que toca su agente
            // ponytail: actividad efímera; si el dueño quiere verla al reabrir, guardarla en el servicio
            actividad.Add((DateTime.UtcNow, agente, toque));
            if (actividad.Count > MaxActividad) actividad.RemoveAt(0);
            if (leido) Reconciliar();
        }

        /// <summary>«Director · bajo la cámara 40 cm», pequeño y con su color; un clic encuadra. Varias seguidas, un grupo que se abre.</summary>
        VisualElement Actividad(string clave, List<(DateTime cuando, Agente agente, Toque toque)> grupo)
        {
            var caja = NomosUI.Caja("item", "actividad");
            var agente = grupo[0].agente;
            if (grupo.Count > 1 && !gruposAbiertos.Contains(clave))
            {
                var fila = Linea(agente, $"{agente.nombre} hizo {grupo.Count} cambios", null);
                fila.Add(NomosUI.Icono("chevron-right", "flecha-ir"));
                NomosUI.AlPulsar(fila, () => { gruposAbiertos.Add(clave); Reconciliar(); });
                fila.tooltip = "Ver los cambios";
                caja.Add(fila);
                return caja;
            }
            foreach (var (_, a, t) in grupo) caja.Add(Linea(a, $"{a.nombre} · {t.texto}", t));
            return caja;
        }

        static VisualElement Linea(Agente a, string texto, Toque t)
        {
            var fila = NomosUI.Fila("linea-actividad");
            fila.style.borderLeftColor = a.color;
            fila.Add(NomosUI.PuntoAgente(a.color));
            fila.Add(NomosUI.Texto(texto, "apoyo", "corta"));
            if (t != null)
            {
                fila.tooltip = "Toca: " + string.Join(", ", t.actores.Take(5).Select(x => x.etiqueta)) + ". Clic: encuadrarlo.";
                NomosUI.AlPulsar(fila, () => NomosVivo.Enfocar(a));
            }
            return fila;
        }

        // ---------------- la caja: órdenes con / y botón que se enciende ----------------

        readonly Button modelo;
        string QuienModelo => Tarea == null ? "orquestador" : "tarea";

        internal void PintarModelo()
        {
            string actual = NomosModelos.De(QuienModelo);
            modelo.style.display = actual == null ? DisplayStyle.None : DisplayStyle.Flex;
            if (actual == null) return;
            modelo.Q<Label>().text = NomosModelos.Nombre(actual);
            modelo.tooltip = (Tarea == null ? "Modelo del orquestador (este chat)." : "Modelo de los agentes de tarea.") + " El cambio vale desde su próximo turno.";
        }

        void AbrirModelos()
        {
            var menu = new GenericMenu();
            string actual = NomosModelos.De(QuienModelo);
            foreach (var m in NomosModelos.Permitidos)
            {
                string elegido = m;
                menu.AddItem(new GUIContent(NomosModelos.Nombre(m)), m == actual, () => NomosModelos.Elegir(QuienModelo, elegido));
            }
            menu.DropDown(modelo.worldBound);
        }

        string ClaveBorrador => "nomos.borrador." + (Tarea ?? "general");

        void AlEscribir(string texto)
        {
            enviar.EnableInClassList("lleno", !string.IsNullOrWhiteSpace(texto));
            ordenes.Clear();
            bool orden = Tarea == null && texto != null && texto.StartsWith("/") && !texto.Contains("\n");
            ordenes.style.display = orden ? DisplayStyle.Flex : DisplayStyle.None;
            if (!orden) return;
            foreach (var o in Ordenes.Where(o => ("/" + o).StartsWith(texto.Trim())))
            {
                var nombre = o;
                var b = NomosUI.Boton("/" + o, () => Orden(nombre));
                b.AddToClassList("texto");
                b.tooltip = o == "parar" ? "Nomos deja de repartir trabajo" : o == "seguir" ? "Nomos vuelve a repartir trabajo"
                    : o == "estado" ? "Pregúntale qué está haciendo" : "Vuelve a pedirlo todo";
                ordenes.Add(b);
            }
        }

        void Orden(string o)
        {
            caja.value = "";
            if (o == "parar") NomosVentana.PararDesdeFuera();
            else if (o == "seguir") NomosServicio.Post("/director/resume", new Dictionary<string, object>(), r => Refrescar());
            else if (o == "estado") Enviar("¿Qué estás haciendo?");
            else Refrescar();
        }

        // ---------------- la selección bajo la caja ----------------

        void CambioSeleccion()
        {
            quitados.Clear();   // lo quitado vuelve solo cuando cambia la selección
            PintarSeleccion();
        }

        /// <summary>Lo que viaja en contexto.seleccion: lo seleccionado menos lo que quitaste.</summary>
        public List<GameObject> Seleccionados() => Selection.gameObjects.Where(g => !quitados.Contains(g.GetEntityId())).ToList();

        internal void Quitar(GameObject go) { quitados.Add(go.GetEntityId()); PintarSeleccion(); }

        internal void PintarSeleccion()
        {
            seleccion.Clear();
            var objetos = Seleccionados();
            if (objetos.Count == 0)
            {
                seleccion.Add(NomosUI.Texto(SinSeleccion, "faint"));
                return;
            }
            foreach (var go in objetos.Take(3))
            {
                var chip = NomosUI.Fila("chip-sel");
                chip.Add(NomosUI.Icono("box", "i-faint"));
                chip.Add(NomosUI.Texto(go.name, "corta", "sep-4"));
                var objeto = go;
                var quitar = NomosUI.BotonIcono("x", null, () => Quitar(objeto));
                quitar.AddToClassList("quitar");
                quitar.tooltip = "No mandar " + go.name;
                chip.Add(quitar);
                chip.tooltip = "Va con tu mensaje para que Nomos sepa de qué hablas";
                seleccion.Add(chip);
            }
            if (objetos.Count > 3) seleccion.Add(NomosUI.Texto($"y {objetos.Count - 3} más", "faint", "sep-4"));
            var todos = NomosUI.Boton("Quitar", () => { foreach (var g in Selection.gameObjects) quitados.Add(g.GetEntityId()); PintarSeleccion(); });
            todos.AddToClassList("texto");
            todos.tooltip = "Mandar el mensaje sin lo seleccionado";
            seleccion.Add(todos);
        }

        /// <summary>El contexto que acompaña al mensaje: la escena abierta y lo que queda en los chips.</summary>
        public Dictionary<string, object> Contexto() => new Dictionary<string, object>
        {
            { "nivel", SceneManager.GetActiveScene().name },
            { "seleccion", Seleccionados().Select(g => (object)g.name).ToList() },
        };

        /// <summary>Respuesta inmediata: la caja se vacía y el mensaje entra ya con el reloj; el botón de enviar pasa a reloj.</summary>
        void Enviar(string texto)
        {
            if (Tarea == null && texto.StartsWith("/") && Ordenes.Contains(texto.Substring(1).Trim())) { Orden(texto.Substring(1).Trim()); return; }
            caja.value = "";
            string clave = "e:" + Guid.NewGuid().ToString("N");
            enviando.Add((clave, DateTime.UtcNow, texto));
            var icono = enviar.Q(className: "icono");
            icono.style.backgroundImage = new StyleBackground(NomosIconos.Lucide("clock"));
            leido = true;
            Reconciliar();
            Bajar(false);
            var cuerpo = new Dictionary<string, object> { { "text", texto }, { "origin", "unity" }, { "contexto", Contexto() } };
            NomosServicio.Post(Tarea == null ? "/messages" : $"/tasks/{Uri.EscapeDataString(Tarea)}/mensajes", cuerpo, r =>
            {
                icono.style.backgroundImage = new StyleBackground(NomosIconos.Lucide("arrow-up"));
                enviando.RemoveAll(e => e.clave == clave);
                if (r.Ok) { Refrescar(); return; }
                Reconciliar();
                var fallo = NomosUI.Caja("item");
                fallo.Add(MiBurbuja(texto, DateTime.UtcNow.ToString("o"), "fallo", null, null));
                var linea = NomosUI.Caja("fallo");
                linea.Add(NomosUI.Texto(NomosServicio.Estado == NomosEstado.Listo
                    ? "No pude enviar el mensaje: Nomos no respondió."
                    : "No pude enviar el mensaje. Nomos no responde: pulsa Iniciar.", "aviso"));
                linea.Add(NomosUI.BotonIcono("rotate-cw", "Reintentar", () => { fallo.RemoveFromHierarchy(); Enviar(texto); }));
                fallo.Add(linea);
                hilo.Add(fallo);
            });
        }
    }

    /// <summary>
    /// El selector de modelo (GET y POST /vivo/modelos): con cuál arranca el próximo turno del orquestador y el de las tareas.
    /// Una sola copia para todos los chats abiertos; quien la pinta se apunta a `Cambio`.
    /// </summary>
    public static class NomosModelos
    {
        public static event Action Cambio;
        public static List<string> Permitidos { get; private set; } = new List<string>();
        static readonly Dictionary<string, string> actual = new Dictionary<string, string>();

        /// <summary>El modelo de "orquestador" o de "tarea"; null hasta que el servicio lo diga.</summary>
        public static string De(string quien) => actual.TryGetValue(quien, out var m) ? m : null;

        /// <summary>«opus» → «Opus»: como se lee en el botón y en el menú.</summary>
        public static string Nombre(string modelo) => string.IsNullOrEmpty(modelo) ? "" : char.ToUpperInvariant(modelo[0]) + modelo.Substring(1);

        public static void Pedir() => NomosServicio.Get("/vivo/modelos", (ok, texto) => { if (ok) Leer(texto); });

        public static void Elegir(string quien, string modelo)
        {
            if (De(quien) == modelo) return;
            string antes = De(quien);
            actual[quien] = modelo;   // se ve ya; si el servicio no lo guarda, vuelve atrás
            Cambio?.Invoke();
            NomosServicio.Post("/vivo/modelos", new Dictionary<string, object> { { quien, modelo } }, (ok, texto) =>
            {
                if (ok) { Leer(texto); return; }
                if (antes == null) actual.Remove(quien); else actual[quien] = antes;
                Cambio?.Invoke();
            });
        }

        public static void Leer(string json)
        {
            try
            {
                var datos = Json.Parse(json);
                Permitidos = Json.Lista(Json.De(datos, "permitidos")).Select(x => x?.ToString()).Where(x => !string.IsNullOrEmpty(x)).ToList();
                foreach (var quien in new[] { "orquestador", "tarea" })
                {
                    string m = Json.Str(datos, quien, null);
                    if (m != null) actual[quien] = m;
                }
                Cambio?.Invoke();
            }
            catch (FormatException) { }
        }

        /// <summary>Solo pruebas.</summary>
        internal static void Vaciar() { actual.Clear(); Permitidos = new List<string>(); }
    }
}
