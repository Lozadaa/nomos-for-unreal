using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// La ventana «Nomos»: arriba qué pasa y qué puedes hacer; debajo Conversación, Tareas y Te esperan.
    /// UI Toolkit con el estilo de Nomos (Nomos.uss). Refresca cada 3 s solo mientras se ve.
    /// </summary>
    public class NomosVentana : EditorWindow
    {
        const string KPosicion = "nomos.ventana.posicion", KSeccion = "nomos.ventana.seccion";
        const double Refresco = 3;
        static readonly string[] Segmentos = { "Conversación", "Tareas", "Te esperan" };

        VisualElement punto, sinNomos, cuerpo, contenido, recargar;
        Label frase, pista, esperan, contador;
        Button iniciar, pausa, sonido;
        internal VisualElement fichas;
        readonly Button[] segmentos = new Button[3];
        internal NomosConversacion conversacion;
        internal NomosTareas tareas;
        internal NomosTeEsperan teEsperan;
        bool visible, pausado;
        int esperanTotal;
        // decisiones y aprobaciones que esperan (de /status): cuando sube, suena «te espera»; -1 hasta la primera lectura
        int decidirAntes = -1;
        double proximo;
        int seccion;

        [MenuItem("Window/Nomos")]
        public static NomosVentana Abrir()
        {
            if (!NomosServicio.EsEditorDePersona) return null;
            if (HasOpenInstances<NomosVentana>())
            {
                var abierta = GetWindow<NomosVentana>();
                abierta.Focus();
                return abierta;
            }
            var w = CreateInstance<NomosVentana>();
            w.titleContent = new GUIContent("Nomos");
            w.minSize = new Vector2(360, 420);
            w.position = Guardada(KPosicion, new Vector2(480, 720));
            w.Show();   // flotante; se puede acoplar arrastrando la pestaña
            return w;
        }

        /// <summary>Abre la ventana en el detalle de una tarea.</summary>
        public static void AbrirTarea(string taskId)
        {
            var w = Abrir();
            if (w == null) return;
            w.Mostrar(1);
            w.tareas.AbrirDetalle(taskId);
        }

        internal static Rect Guardada(string clave, Vector2 tam)
        {
            var partes = EditorPrefs.GetString(clave, "").Split(';');
            if (partes.Length == 4)
            {
                var n = Array.ConvertAll(partes, p => float.TryParse(p, NumberStyles.Float, CultureInfo.InvariantCulture, out var f) ? f : -1);
                if (n[2] > 100 && n[3] > 100) return new Rect(n[0], n[1], n[2], n[3]);
            }
            var pantalla = EditorGUIUtility.GetMainWindowPosition();
            return new Rect(pantalla.center.x - tam.x / 2, pantalla.center.y - tam.y / 2, tam.x, tam.y);
        }

        internal static void Guardar(string clave, Rect r) =>
            EditorPrefs.SetString(clave, string.Join(";", new[] { r.x, r.y, r.width, r.height }.Select(f => f.ToString(CultureInfo.InvariantCulture))));

        void OnEnable()
        {
            NomosServicio.Cambio += PintarEstado;
            NomosVivo.Cambio += PintarFichas;
            EditorApplication.update += Tick;
        }

        void OnDisable()
        {
            NomosServicio.Cambio -= PintarEstado;
            NomosVivo.Cambio -= PintarFichas;
            EditorApplication.update -= Tick;
            if (!docked) Guardar(KPosicion, position);
        }

        void OnBecameVisible() { visible = true; proximo = 0; }
        void OnBecameInvisible() => visible = false;

        void CreateGUI()
        {
            var raiz = NomosUI.Aplicar(rootVisualElement);
            // estrecho (menos de 600 px): los agentes se compactan a puntos con su nombre al pasar el ratón
            raiz.RegisterCallback<GeometryChangedEvent>(e => raiz.EnableInClassList("estrecho", e.newRect.width < 600));

            var cabecera = NomosUI.Caja("cabecera");
            var fila = NomosUI.Caja("cabecera-fila");
            punto = NomosUI.Punto("e-cola");
            frase = NomosUI.Texto("", "titulo-ventana", "corta");
            iniciar = NomosUI.Boton("Iniciar", Iniciar, principal: true);
            iniciar.tooltip = "Arranca el servicio de Nomos de este proyecto.";
            pausa = NomosUI.BotonIcono("pause", "Pausar a Nomos", PedirPausa);
            sonido = NomosUI.BotonIcono(NomosSonidos.Activos ? "volume-2" : "volume-x", null, () => { NomosSonidos.Activos = !NomosSonidos.Activos; PintarSonido(); }, "boton-sonido");
            sonido.name = "sonido";
            PintarSonido();
            fila.Add(punto); fila.Add(frase); fila.Add(NomosUI.Caja("hueco")); fila.Add(iniciar); fila.Add(pausa); fila.Add(sonido);
            cabecera.Add(fila);
            pista = NomosUI.Texto("", "dim", "abajo-4");
            cabecera.Add(pista);
            esperan = NomosUI.Texto("", "attn", "abajo-4");
            NomosUI.AlPulsar(esperan, () => Mostrar(2));
            cabecera.Add(esperan);
            fichas = NomosUI.Caja("fichas");
            cabecera.Add(fichas);
            raiz.Add(cabecera);

            sinNomos = NomosUI.Caja("lista");
            var tarjeta = NomosUI.Caja("tarjeta");
            tarjeta.Add(NomosUI.Texto("Este proyecto todavía no tiene Nomos.", "titulo-seccion"));
            tarjeta.Add(NomosUI.Texto("Para traerlo, abre una terminal en el repo de Nomos y escribe:", "dim", "abajo-8"));
            tarjeta.Add(NomosUI.Texto("nomos embed <carpeta de este juego>", "mono", "abajo-8"));
            tarjeta.Add(NomosUI.Texto("Luego vuelve aquí: esta ventana lo detecta sola.", "dim", "abajo-8"));
            sinNomos.Add(tarjeta);
            raiz.Add(sinNomos);

            cuerpo = NomosUI.Caja();
            cuerpo.AddToClassList("crece");
            var barra = NomosUI.Caja("segmentos");
            for (int i = 0; i < Segmentos.Length; i++)
            {
                int indice = i;
                var b = new Button(() => Mostrar(indice)) { text = "" };
                b.AddToClassList("segmento");
                b.AddToClassList(NomosUI.Pulsable);
                b.Add(NomosUI.Texto(Segmentos[i]));
                if (i == 2) { contador = NomosUI.Texto("", "contador"); b.Add(contador); }
                segmentos[i] = b;
                barra.Add(b);
            }
            recargar = NomosUI.Caja("recargar-seccion");
            barra.Add(recargar);
            cuerpo.Add(barra);
            contenido = NomosUI.Caja();
            contenido.AddToClassList("crece");
            contenido.AddToClassList("recorta");
            cuerpo.Add(contenido);
            raiz.Add(cuerpo);

            conversacion = new NomosConversacion(AbrirDetalleDeTarea);
            tareas = new NomosTareas();
            teEsperan = new NomosTeEsperan();
            teEsperan.CuentaCambio += _ => PintarEstado();

            raiz.RegisterCallback<KeyDownEvent>(e =>
            {
                if (e.keyCode == KeyCode.Escape && seccion == 1 && tareas.Volver()) e.StopPropagation();
            });

            Mostrar(Mathf.Clamp(EditorPrefs.GetInt(KSeccion, 0), 0, 2));
            if (seccion == 1) tareas.Restaurar();
            PintarFichas();
            NomosServicio.Comprobar();
        }

        void Iniciar()
        {
            iniciar.SetEnabled(false);   // respuesta inmediata: la frase pasa a «arrancando»
            NomosServicio.Iniciar();
            PintarEstado();
        }

        void AbrirDetalleDeTarea(string taskId)
        {
            Mostrar(1);
            tareas.AbrirDetalle(taskId);
        }

        internal void Mostrar(int indice)
        {
            seccion = indice;
            EditorPrefs.SetInt(KSeccion, indice);
            for (int i = 0; i < segmentos.Length; i++) segmentos[i]?.EnableInClassList("activo", i == indice);
            if (contenido == null) return;
            contenido.Clear();
            contenido.Add(indice == 0 ? conversacion.Raiz : indice == 1 ? tareas.Raiz : teEsperan.Raiz);
            recargar.Clear();
            recargar.Add(indice == 0 ? conversacion.Carga.Cabecera : indice == 1 ? tareas.Carga.Cabecera : teEsperan.Carga.Cabecera);
            proximo = 0;
        }

        /// <summary>Lo primero que se lee: qué pasa, en una frase llana.</summary>
        internal string FraseEstado()
        {
            var e = NomosServicio.Estado;
            if (e == NomosEstado.SinNomos) return "Nomos no está en este proyecto";
            if (e == NomosEstado.Arrancando) return "Nomos está arrancando…";
            if (e == NomosEstado.Parado) return NomosServicio.Frase;
            if (pausado) return "Nomos está en pausa";
            if (conversacion?.Sesion != null) return "Claude Code no tiene sesión";
            int tareasEnMarcha = NomosVivo.Agentes.Values.Select(a => a.taskId).Where(t => t.Length > 0 && t != "director").Distinct().Count();
            if (tareasEnMarcha > 0) return "Nomos está trabajando en " + NomosUI.Cuenta(tareasEnMarcha, "tarea", "tareas");
            return NomosVivo.Agentes.Count > 0 ? "Nomos está atendiendo tus mensajes" : "Nomos está listo";
        }

        internal void PintarEstado()
        {
            if (frase == null) return;
            var e = NomosServicio.Estado;
            bool hay = e != NomosEstado.SinNomos;
            sinNomos.style.display = hay ? DisplayStyle.None : DisplayStyle.Flex;
            // parado no hay nada que leer: solo la frase y Iniciar (unas filas fantasma dirían que algo está cargando)
            cuerpo.style.display = hay && e != NomosEstado.Parado ? DisplayStyle.Flex : DisplayStyle.None;
            foreach (var c in new[] { "e-ok", "e-toca", "e-mal", "e-cola", "e-run" }) punto.RemoveFromClassList(c);
            punto.AddToClassList(e == NomosEstado.Listo ? (pausado ? "e-toca" : "e-ok") : e == NomosEstado.Arrancando ? "e-run" : e == NomosEstado.Parado ? "e-mal" : "e-cola");
            frase.text = FraseEstado();
            frase.tooltip = frase.text;
            pista.text = e == NomosEstado.Parado ? "Pulsa Iniciar para arrancarlo. Tarda unos segundos."
                : e == NomosEstado.Arrancando ? "Suele tardar menos de medio minuto."
                : e == NomosEstado.Listo && conversacion?.Sesion != null ? "Abre una terminal, ejecuta claude auth login y vuelve a escribir." : "";
            pista.style.display = pista.text.Length > 0 ? DisplayStyle.Flex : DisplayStyle.None;
            iniciar.style.display = e == NomosEstado.Parado ? DisplayStyle.Flex : DisplayStyle.None;
            iniciar.SetEnabled(true);
            pausa.style.display = e == NomosEstado.Listo ? DisplayStyle.Flex : DisplayStyle.None;
            pausa.Q<Label>().text = pausado ? "Seguir" : "Pausar a Nomos";
            var iconoPausa = pausa.Q(className: "icono");
            iconoPausa.style.backgroundImage = new StyleBackground(NomosIconos.Lucide(pausado ? "play" : "pause"));
            pausa.tooltip = pausado ? "Nomos vuelve a atender mensajes y a repartir trabajo." : "Nomos acaba lo que tiene entre manos y no empieza nada nuevo: ni tareas ni respuestas. Seguir lo reanuda.";
            // un solo criterio, el del servicio: teEsperan.total de /status
            int n = e == NomosEstado.Listo ? esperanTotal : 0;
            esperan.text = n == 0 ? "" : n == 1 ? "1 cosa te espera" : $"{n} cosas te esperan";
            esperan.style.display = n == 0 ? DisplayStyle.None : DisplayStyle.Flex;
            contador.text = n > 0 ? n.ToString(CultureInfo.InvariantCulture) : "";
            fichas.style.display = e == NomosEstado.Listo && NomosVivo.Agentes.Count > 0 ? DisplayStyle.Flex : DisplayStyle.None;
        }

        /// <summary>Una ficha por agente en marcha: punto y borde de su color, nombre y rol, y «en &lt;escena&gt;» si toca otra.</summary>
        void PintarFichas()
        {
            if (fichas == null) return;
            fichas.Clear();
            // «Trabajando ahora»: una fila por agente en marcha, su punto latiendo y lo que hace; sin nadie, no existe
            foreach (var a in NomosVivo.Agentes.Values)
            {
                var ficha = NomosUI.Fila("trabajando");
                ficha.style.borderLeftColor = a.color;
                var punto = NomosUI.PuntoAgente(a.color);
                punto.AddToClassList("latiendo");
                punto.schedule.Execute(() => punto.ToggleInClassList("apagado")).Every(700);
                ficha.Add(punto);
                ficha.Add(NomosUI.Texto(NomosVivo.TextoFicha(a), "semi", "apoyo"));
                if (a.ahora.Length > 0) ficha.Add(NomosUI.Texto(" · " + a.ahora, "t-detalle", "corta"));
                ficha.tooltip = NomosVivo.Tooltip(a);
                var agente = a;
                NomosUI.AlPulsar(ficha, () => NomosVivo.Enfocar(agente));
                NomosUI.Menu(ficha, m => NomosVivo.Menu(agente, m));
                fichas.Add(ficha);
            }
            PintarEstado();
        }

        /// <summary>Parar o Seguir, al momento.</summary>
        void PedirPausa()
        {
            CambiarPausa();   // sin confirmación: Parar se deshace con Seguir
        }

        /// <summary>«Parar Nomos» desde el menú del cursor de un agente: abre la ventana y confirma allí.</summary>
        public static void PararDesdeFuera()
        {
            var w = Abrir();
            if (w != null && !w.pausado) w.PedirPausa();
        }

        void CambiarPausa()
        {
            pausado = !pausado;   // respuesta inmediata; se corrige si el servicio dice otra cosa
            PintarEstado();
            NomosServicio.Post(pausado ? "/director/pause" : "/director/resume", new Dictionary<string, object>(), (ok, texto) =>
            {
                if (ok) LeerPausa(texto);
                else { pausado = !pausado; PintarEstado(); }
            });
        }

        void LeerPausa(string texto)
        {
            try
            {
                var st = Json.Parse(texto); pausado = Json.Bool(st, "paused"); esperanTotal = (int)Json.Num(Json.De(st, "teEsperan"), "total", teEsperan?.Cuenta ?? 0);
                // las preguntas suenan desde el chat (su bloque); aquí, lo que sube de decisiones y aprobaciones
                var te = Json.De(st, "teEsperan");
                int decidir = (int)(Json.Num(te, "decisiones") + Json.Num(te, "aprobaciones"));
                if (decidirAntes >= 0 && decidir > decidirAntes) NomosSonidos.Sonar(Timbre.Espera);
                decidirAntes = decidir;
            }
            catch (FormatException) { }
            PintarEstado();
        }

        /// <summary>volume-2 con sonido, volume-x sin él; el tooltip dice lo que hará el clic.</summary>
        void PintarSonido()
        {
            sonido.Q(className: "icono").style.backgroundImage = new StyleBackground(NomosIconos.Lucide(NomosSonidos.Activos ? "volume-2" : "volume-x"));
            sonido.tooltip = NomosSonidos.Activos ? "Silenciar los avisos" : "Activar los avisos";
        }

        void Tick()
        {
            if (!visible || EditorApplication.timeSinceStartup < proximo || contenido == null) return;
            proximo = EditorApplication.timeSinceStartup + Refresco;
            // ponytail: sondeo de 3 s desde C# (cero tokens); si se nota lento, una petición larga sobre /events como la de los toques
            if (NomosServicio.Estado != NomosEstado.Listo) return;
            Refrescar();
        }

        internal void Refrescar()
        {
            NomosServicio.Get("/status", (ok, texto) => { if (ok) LeerPausa(texto); });
            teEsperan.Refrescar();   // también es el contador
            tareas.Refrescar();   // también da los títulos a los chips de la conversación
            conversacion.Refrescar();   // también dice si Claude Code se quedó sin sesión (fila de estado)
        }
    }
}
