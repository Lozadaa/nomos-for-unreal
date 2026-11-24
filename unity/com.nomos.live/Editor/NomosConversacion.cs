using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// Conversación: tus mensajes a la derecha con sus marcas (reloj, una marca, dos marcas, dos marcas azules) y su hora;
    /// lo de Nomos a la izquierda en Markdown; las reacciones pegadas a tu burbuja; debajo la caja de escribir y la
    /// selección de la escena como chips que se pueden quitar. Enter envía, Mayús+Enter salta de línea.
    /// </summary>
    public class NomosConversacion
    {
        public const string NoPudeLeer = NomosCarga.TextoError;
        public const string SinSeleccion = "Selecciona algo en la escena para hablar de eso";
        public readonly VisualElement Raiz = new VisualElement();
        public readonly NomosCarga Carga;
        readonly ScrollView lista = new ScrollView();
        readonly VisualElement mensajes = new VisualElement(), enviando = new VisualElement(), seleccion;
        readonly TextField caja;
        readonly Action<string> abrirTarea;
        readonly HashSet<EntityId> quitados = new HashSet<EntityId>();
        string ultimo;
        int vistos = -1, version = -1;

        /// <summary>El último aviso de sesión caída de Claude Code (la fila de estado lo enseña mientras dure); null si no hay.</summary>
        public string Sesion { get; private set; }

        public NomosConversacion(Action<string> abrirTarea)
        {
            this.abrirTarea = abrirTarea;
            Raiz.style.flexGrow = 1;
            Carga = new NomosCarga(Refrescar);
            Raiz.Add(Carga.Cabecera);
            Raiz.Add(Carga.LineaError);
            lista.AddToClassList("lista");
            lista.Add(mensajes);
            lista.Add(enviando);
            Raiz.Add(lista);
            NomosUI.Fantasmas(mensajes, 3);

            var escribir = NomosUI.Fila("escribir");
            caja = NomosUI.Campo("Pídele algo a Nomos", Enviar, varias: true);
            caja.RemoveFromClassList("campo");
            escribir.Add(caja);
            var enviar = NomosUI.BotonIcono("arrow-up", null, () => { var t = caja.value?.Trim(); if (!string.IsNullOrEmpty(t)) Enviar(t); });
            enviar.RemoveFromClassList("boton");
            enviar.AddToClassList("enviar");
            enviar.tooltip = "Enviar (Enter). Mayús+Enter salta de línea.";
            escribir.Add(enviar);
            Raiz.Add(escribir);

            seleccion = NomosUI.Caja("seleccion");
            Raiz.Add(seleccion);
            PintarSeleccion();
            Raiz.RegisterCallback<AttachToPanelEvent>(_ => Selection.selectionChanged += CambioSeleccion);
            Raiz.RegisterCallback<DetachFromPanelEvent>(_ => Selection.selectionChanged -= CambioSeleccion);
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
            mensajes.Query<Label>(className: "vacio").ForEach(l => l.RemoveFromHierarchy());
            if (ultimo == null) mensajes.Clear();
        }

        /// <summary>Pinta la respuesta de GET /messages. Si no cambió, no toca nada (sin parpadeo).</summary>
        public void Pintar(string json)
        {
            if (json != null && json == ultimo && version == NomosTareas.Version) return;
            List<object> datos;
            try { datos = Json.Parse(json) as List<object> ?? throw new FormatException(); }
            catch (FormatException) { Error(); return; }
            ultimo = json;
            version = NomosTareas.Version;
            Carga.Bien();
            mensajes.Clear();
            if (datos.Count == 0 && enviando.childCount == 0)
                mensajes.Add(NomosUI.Vacio("Todavía no le has pedido nada a Nomos.\nEscribe abajo qué quieres hacer."));
            foreach (var m in datos) mensajes.Add(Mensaje(m));
            enviando.Clear();
            Sesion = datos.Select(m => Json.Str(m, "fallo", null)).LastOrDefault(f => f != null && f.Contains("claude auth login"));
            if (datos.Count != vistos)
            {
                vistos = datos.Count;
                lista.schedule.Execute(() => lista.scrollOffset = new Vector2(0, float.MaxValue));
            }
        }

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
            var bloque = new VisualElement();
            string de = Json.Str(m, "from", null), texto = Json.Str(m, "text");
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

            var chips = NomosUI.Caja("chips");
            foreach (var l in Json.Lista(Json.De(m, "links")))
            {
                string taskId = Json.Str(l, "taskId"), tipo = Json.Str(l, "kind");
                string titulo = NomosTareas.TituloDe(taskId);
                string que = tipo == "decision" ? "Te pregunta algo" : tipo == "correction" ? "Corrigió una tarea" : "Creó una tarea";
                var chip = new Button(() => abrirTarea?.Invoke(taskId)) { text = titulo != null ? $"{que}: {titulo}" : que, tooltip = "Abrir la tarea" };
                chip.AddToClassList("chip");
                chip.AddToClassList(NomosUI.Pulsable);
                chips.Add(chip);
            }
            if (chips.childCount > 0) bloque.Add(chips);

            foreach (var a in Json.Lista(Json.De(m, "avisos")).Where(a => Json.Str(a, "tipo") != "fallo"))
                bloque.Add(NomosUI.Texto(Json.Str(a, "text"), "aviso-nomos"));
            if (de == null && Json.Str(m, "state") == "respondiendo") bloque.Add(Escribiendo());
            foreach (var r in Json.Lista(Json.De(m, "replies")))
            {
                var respuesta = NomosUI.Caja("burbuja", "nomos-dice", "md");
                respuesta.Add(NomosUI.Texto("Nomos", "faint"));
                respuesta.Add(NomosMarkdown.Etiqueta(Json.Str(r, "text")));
                Copiable(respuesta, Json.Str(r, "text"));
                bloque.Add(respuesta);
            }
            return bloque;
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
                chip.schedule.Execute(() => chip.AddToClassList("visible"));   // entra en 120 ms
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

        /// <summary>Donde irá la respuesta: una burbuja con tres puntos que laten (círculos de Lucide).</summary>
        static VisualElement Escribiendo()
        {
            var b = NomosUI.Caja("burbuja", "nomos-dice", "escribiendo");
            b.tooltip = "Nomos está respondiendo";
            for (int i = 0; i < 3; i++)
            {
                var p = NomosUI.Punto("e-cola");
                int fase = i, paso = 0;
                p.schedule.Execute(() => { paso++; p.EnableInClassList("apagado", (paso + fase) % 3 != 0); }).Every(300);
                b.Add(p);
            }
            return b;
        }

        static void Copiable(VisualElement e, string texto) =>
            NomosUI.Menu(e, menu => menu.AddItem(new GUIContent("Copiar el texto"), false, () => EditorGUIUtility.systemCopyBuffer = texto));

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
                chip.Add(NomosUI.Texto(go.name, "corta"));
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

        /// <summary>Respuesta inmediata: la caja se vacía y el mensaje sale ya con el reloj.</summary>
        void Enviar(string texto)
        {
            caja.value = "";
            mensajes.Q<Label>(className: "vacio")?.RemoveFromHierarchy();
            var bloque = new VisualElement();
            bloque.Add(MiBurbuja(texto, DateTime.UtcNow.ToString("o"), "enviando", null, null));
            enviando.Add(bloque);
            lista.schedule.Execute(() => lista.scrollOffset = new Vector2(0, float.MaxValue));

            var cuerpo = new Dictionary<string, object> { { "text", texto }, { "origin", "unity" }, { "contexto", Contexto() } };
            NomosServicio.Post("/messages", cuerpo, r =>
            {
                if (r.Ok) { Refrescar(); return; }
                bloque.Clear();
                bloque.Add(MiBurbuja(texto, DateTime.UtcNow.ToString("o"), "fallo", null, null));
                var fallo = NomosUI.Caja("fallo");
                fallo.Add(NomosUI.Texto(NomosServicio.Estado == NomosEstado.Listo
                    ? "No pude enviar el mensaje: Nomos no respondió."
                    : "No pude enviar el mensaje. Nomos no responde: pulsa Iniciar.", "aviso"));
                fallo.Add(NomosUI.BotonIcono("rotate-cw", "Reintentar", () => { bloque.RemoveFromHierarchy(); Enviar(texto); }));
                bloque.Add(fallo);
            });
        }
    }
}
