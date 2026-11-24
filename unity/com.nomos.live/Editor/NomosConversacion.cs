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
        readonly HashSet<EntityId> quitados = new HashSet<EntityId>();
        readonly Dictionary<string, VisualElement> enPantalla = new Dictionary<string, VisualElement>();
        readonly Dictionary<string, string> firmas = new Dictionary<string, string>();
        readonly List<(DateTime cuando, Agente agente, Toque toque)> actividad = new List<(DateTime, Agente, Toque)>();
        readonly List<(string clave, DateTime cuando, string texto)> enviando = new List<(string, DateTime, string)>();
        readonly HashSet<string> gruposAbiertos = new HashSet<string>();
        List<object> mensajes = new List<object>();
        string ultimo;
        bool leido, primera = true;
        int sinVer;

        /// <summary>El último aviso de sesión caída de Claude Code (la fila de estado lo enseña mientras dure); null si no hay.</summary>
        public string Sesion { get; private set; }

        public NomosConversacion(Action<string> abrirTarea)
        {
            this.abrirTarea = abrirTarea;
            Raiz.style.flexGrow = 1;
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
            lista.verticalScroller.valueChanged += _ => { if (CercaDelFinal()) { sinVer = 0; nuevos.style.display = DisplayStyle.None; } };

            ordenes = NomosUI.Caja("ordenes");
            ordenes.style.display = DisplayStyle.None;
            Raiz.Add(ordenes);

            var escribir = NomosUI.Fila("escribir");
            caja = NomosUI.Campo("Pídele algo a Nomos", Enviar, varias: true);
            caja.tooltip = "Enter envía, Mayús+Enter salta de línea. Escribe / para órdenes: parar, seguir, estado, recargar.";
            caja.RemoveFromClassList("campo");
            caja.RegisterValueChangedCallback(e => AlEscribir(e.newValue));
            escribir.Add(caja);
            enviar = NomosUI.BotonIcono("arrow-up", null, () => { var t = caja.value?.Trim(); if (!string.IsNullOrEmpty(t)) Enviar(t); });
            enviar.RemoveFromClassList("boton");
            enviar.AddToClassList("enviar");
            enviar.tooltip = "Enviar (Enter). Mayús+Enter salta de línea.";
            escribir.Add(enviar);
            Raiz.Add(escribir);

            seleccion = NomosUI.Caja("seleccion");
            Raiz.Add(seleccion);
            PintarSeleccion();
            Raiz.RegisterCallback<AttachToPanelEvent>(_ => { Selection.selectionChanged += CambioSeleccion; NomosVivo.NuevoToque += AlTocar; });
            Raiz.RegisterCallback<DetachFromPanelEvent>(_ => { Selection.selectionChanged -= CambioSeleccion; NomosVivo.NuevoToque -= AlTocar; });
        }

        public void Refrescar() => NomosServicio.Get("/messages", Recibir);

        /// <summary>Sin servicio no es un error (la fila de estado ya lo dice); 2xx se pinta; lo demás, la línea de error.</summary>
        public void Recibir(NomosServicio.Respuesta r)
        {
            if (r.SinServicio) return;
            if (r.Ok) Pintar(r.Texto); else Error();
        }

        void Error()
        {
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
                try { datos = Json.Parse(json) as List<object> ?? throw new FormatException(); }
                catch (FormatException) { Error(); return; }
                ultimo = json;
                mensajes = datos;
                Sesion = datos.Select(m => Json.Str(m, "fallo", null)).LastOrDefault(f => f != null && f.Contains("claude auth login"));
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
            foreach (var m in mensajes)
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
            if (Escribiendo() is string que) conDias.Add(new Item { Clave = "escribiendo", Cuando = DateTime.MaxValue, Firma = que, Crear = () => BurbujaEscribiendo(que) });
            return conDias;
        }

        void Reconciliar()
        {
            var items = Items();
            bool abajo = primera || CercaDelFinal();
            var claves = new HashSet<string>(items.Select(i => i.Clave));
            foreach (var k in enPantalla.Keys.Where(k => !claves.Contains(k)).ToList()) { enPantalla[k].RemoveFromHierarchy(); enPantalla.Remove(k); firmas.Remove(k); }
            hilo.Query(className: "sugerencias").ForEach(f => f.RemoveFromHierarchy());
            hilo.Query(className: "fantasma").ForEach(f => f.RemoveFromHierarchy());
            int nuevosAhora = 0;
            for (int i = 0; i < items.Count; i++)
            {
                var it = items[i];
                if (!enPantalla.TryGetValue(it.Clave, out var e) || firmas[it.Clave] != it.Firma)
                {
                    var nuevo = it.Crear();
                    if (e != null) { int at = hilo.IndexOf(e); e.RemoveFromHierarchy(); hilo.Insert(Math.Max(0, Math.Min(at, hilo.childCount)), nuevo); }
                    else { if (!primera) Entrar(nuevo); if (!it.Clave.StartsWith("d:") && it.Clave != "escribiendo") nuevosAhora++; }
                    enPantalla[it.Clave] = e = nuevo;
                    firmas[it.Clave] = it.Firma;
                }
                if (hilo.IndexOf(e) != i) { e.RemoveFromHierarchy(); hilo.Insert(Math.Min(i, hilo.childCount), e); }
            }
            // las tarjetas de tarea están vivas: se ponen al día con el sondeo de Tareas, sin recrearse
            hilo.Query(className: "con-flecha").ForEach(t => { if (t.name != null && t.name.StartsWith("tarea-")) BloqueTarea.Pintar(t, t.name.Substring(6)); });
            if (mensajes.Count == 0 && enviando.Count == 0) hilo.Add(Vacio());
            if (nuevosAhora > 0)
            {
                if (abajo) Bajar(primera);
                else { sinVer += nuevosAhora; nuevos.Q<Label>().text = $"{sinVer} {(sinVer == 1 ? "nuevo" : "nuevos")}"; nuevos.style.display = DisplayStyle.Flex; }
            }
            primera = false;
        }

        bool CercaDelFinal() => lista.verticalScroller.highValue - lista.verticalScroller.value < 40;

        void Bajar(bool ya)
        {
            sinVer = 0;
            nuevos.style.display = DisplayStyle.None;
            lista.schedule.Execute(() => lista.scrollOffset = new Vector2(0, float.MaxValue)).StartingIn(ya ? 0 : 30);
        }

        /// <summary>Entrada: sube 8 px y aparece en 180 ms (la clase «entra» se quita un fotograma después).</summary>
        static void Entrar(VisualElement e)
        {
            e.AddToClassList("entra");
            e.schedule.Execute(() => e.RemoveFromClassList("entra")).StartingIn(16);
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
            else bloque.Add(MiBurbuja(texto, Json.Str(m, "createdAt"), Estado(m), Json.Str(m, "contexto", null), Json.Str(m, "reaccion", null)));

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
            foreach (var a in Json.Lista(Json.De(m, "avisos")).Where(a => Json.Str(a, "tipo") != "fallo"))
                bloque.Add(NomosUI.Texto(Json.Str(a, "text"), "aviso-nomos"));

            // lo que Nomos creó a partir del mensaje: la tarjeta viva de la tarea, la misma que el bloque `tarea`
            var ctx = new ContextoBloque { MessageId = id, AbrirTarea = abrirTarea, Refrescar = Refrescar, Ventana = Raiz };
            foreach (var taskId in Json.Lista(Json.De(m, "links")).Where(l => Json.Str(l, "kind") != "correction").Select(l => Json.Str(l, "taskId")).Distinct())
                bloque.Add(Json.Str(NomosTareas.Buscar(taskId), "state") == "done" ? Resultado(taskId) : Tarjeta(ctx, taskId));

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

        /// <summary>Tarjeta de resultado: lo que Nomos terminó, en una frase, y un botón para verlo.</summary>
        VisualElement Resultado(string taskId)
        {
            var t = NomosTareas.Buscar(taskId);
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat", "resultado");
            var arriba = NomosUI.Fila();
            arriba.Add(NomosUI.Icono("circle-check", "i-ok"));
            arriba.Add(NomosUI.Texto("Listo para probar", "contexto", "sep-8"));
            caja.Add(arriba);
            caja.Add(NomosUI.Texto(Json.Str(t, "title"), "semi", "abajo-4"));
            string resumen = Json.Str(t, "ahora");
            if (resumen.Length > 0 && resumen != "Hecha") caja.Add(NomosUI.Texto(resumen, "dim", "apoyo", "abajo-4"));
            var ver = NomosUI.BotonIcono("eye", "Ver la tarea", () => abrirTarea?.Invoke(taskId), "principal");
            ver.style.alignSelf = Align.FlexStart;
            ver.AddToClassList("abajo-12");
            caja.Add(ver);
            return caja;
        }

        static VisualElement Tarjeta(ContextoBloque ctx, string taskId)
        {
            var e = NomosBloques.Dibujar(ctx, new Dictionary<string, object> { { "tipo", "tarea" }, { "id", "l-" + taskId }, { "taskId", taskId } });
            e.name = "tarea-" + taskId;
            return e;
        }

        /// <summary>Tu burbuja: el texto tal cual; abajo a la derecha la hora y la marca de su estado; la reacción en su esquina.</summary>
        static VisualElement MiBurbuja(string texto, string creado, string estado, string contexto, string reaccion)
        {
            var burbuja = NomosUI.Caja("burbuja", "mia");
            burbuja.Add(NomosUI.Texto(texto));
            var pie = NomosUI.Caja("pie");
            string hora = NomosUI.Hora(creado);
            pie.Add(NomosUI.Texto(hora, "hora"));
            pie.Add(Marca(estado));
            pie.tooltip = Palabras(estado) + (hora.Length > 0 ? " · " + hora : "");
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
            var ultimoMio = mensajes.LastOrDefault(m => Json.Str(m, "from", null) == null);
            if (ultimoMio == null) return null;
            string estado = Estado(ultimoMio);
            var director = NomosVivo.Agentes.Values.FirstOrDefault(a => a.rol == "director");
            if (estado == "respondiendo") return director != null && director.ahora.Length > 0 ? director.ahora : "escribiendo la respuesta";
            if ((estado == "leido" || estado == "entregado") && Json.Lista(Json.De(ultimoMio, "replies")).Count == 0 && director != null)
                return estado == "entregado" ? "leyendo tu mensaje" : director.ahora.Length > 0 ? director.ahora : "pensando";
            return null;
        }

        /// <summary>Nomos escribiendo: nombre y color del agente, tres puntos que laten y lo que hace en faint.</summary>
        static VisualElement BurbujaEscribiendo(string que)
        {
            var director = NomosVivo.Agentes.Values.FirstOrDefault(a => a.rol == "director");
            var b = NomosUI.Caja("burbuja", "nomos-dice", "escribiendo");
            var cabeza = NomosUI.Fila();
            if (director != null) cabeza.Add(NomosUI.PuntoAgente(director.color));
            cabeza.Add(NomosUI.Texto(director?.nombre ?? "Nomos", "faint"));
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
            b.Add(NomosUI.Texto(que, "faint", "abajo-4"));
            return b;
        }

        static void Copiable(VisualElement e, string texto) =>
            NomosUI.Menu(e, menu => menu.AddItem(new GUIContent("Copiar el texto"), false, () => EditorGUIUtility.systemCopyBuffer = texto));

        // ---------------- actividad de los agentes ----------------

        internal void AlTocar(Agente agente, Toque toque)
        {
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

        void AlEscribir(string texto)
        {
            enviar.EnableInClassList("lleno", !string.IsNullOrWhiteSpace(texto));
            ordenes.Clear();
            bool orden = texto != null && texto.StartsWith("/") && !texto.Contains("\n");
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
            if (texto.StartsWith("/") && Ordenes.Contains(texto.Substring(1).Trim())) { Orden(texto.Substring(1).Trim()); return; }
            caja.value = "";
            string clave = "e:" + Guid.NewGuid().ToString("N");
            enviando.Add((clave, DateTime.UtcNow, texto));
            var icono = enviar.Q(className: "icono");
            icono.style.backgroundImage = new StyleBackground(NomosIconos.Lucide("clock"));
            leido = true;
            Reconciliar();
            Bajar(false);
            var cuerpo = new Dictionary<string, object> { { "text", texto }, { "origin", "unity" }, { "contexto", Contexto() } };
            NomosServicio.Post("/messages", cuerpo, r =>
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
}
