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
    /// Conversación: tus mensajes a la derecha, los de Nomos a la izquierda, su estado debajo y lo que Nomos creó como chips.
    /// La caja de escribir va pegada abajo: Enter envía, Mayús+Enter salta de línea.
    /// </summary>
    public class NomosConversacion
    {
        public const string NoPudeLeer = "No pude leer Nomos. Lo vuelvo a intentar en unos segundos.";
        public readonly VisualElement Raiz = new VisualElement();
        readonly ScrollView lista = new ScrollView();
        readonly VisualElement mensajes = new VisualElement(), enviando = new VisualElement();
        readonly Label aviso;
        readonly TextField caja;
        readonly Action<string> abrirTarea;
        string ultimo;
        int vistos = -1, version = -1;

        static readonly Dictionary<string, string> Estados = new Dictionary<string, string>
            { { "recibido", "Enviado" }, { "leido", "Leído" }, { "respondiendo", "Respondiendo…" }, { "respondido", "Respondido" } };

        public NomosConversacion(Action<string> abrirTarea)
        {
            this.abrirTarea = abrirTarea;
            Raiz.style.flexGrow = 1;
            lista.AddToClassList("lista");
            lista.Add(mensajes);
            lista.Add(enviando);
            Raiz.Add(lista);
            NomosUI.Fantasmas(mensajes, 3);

            aviso = NomosUI.Texto("", "aviso", "margen-h");
            aviso.style.display = DisplayStyle.None;
            Raiz.Add(aviso);

            var escribir = NomosUI.Fila("escribir");
            caja = NomosUI.Campo("Pídele algo a Nomos", Enviar, varias: true);
            caja.RemoveFromClassList("campo");
            escribir.Add(caja);
            var enviar = new Button(() => { var t = caja.value?.Trim(); if (!string.IsNullOrEmpty(t)) Enviar(t); }) { tooltip = "Enviar (Enter). Mayús+Enter salta de línea." };
            enviar.AddToClassList("enviar");
            enviar.Add(NomosUI.Icono(NomosIconos.Flecha()));
            escribir.Add(enviar);
            Raiz.Add(escribir);
        }

        public void Refrescar() => NomosServicio.Get("/messages", (ok, texto) => { if (ok) Pintar(texto); else Error(); });

        void Error()
        {
            aviso.text = NoPudeLeer;
            aviso.style.display = DisplayStyle.Flex;
            mensajes.Query<Label>(className: "vacio").ForEach(l => l.RemoveFromHierarchy());
        }

        /// <summary>Pinta la respuesta de GET /messages. Si no cambió, no toca nada (sin parpadeo).</summary>
        public void Pintar(string json)
        {
            if (json != null && json == ultimo && version == NomosTareas.Version) return;
            List<object> lista;
            try { lista = Json.Parse(json) as List<object> ?? throw new FormatException(); }
            catch (FormatException) { Error(); return; }
            ultimo = json;
            version = NomosTareas.Version;
            aviso.style.display = DisplayStyle.None;
            mensajes.Clear();
            if (lista.Count == 0 && enviando.childCount == 0)
                mensajes.Add(NomosUI.Vacio("Todavía no le has pedido nada a Nomos.\nEscribe abajo qué quieres hacer."));
            foreach (var m in lista) mensajes.Add(Mensaje(m));
            enviando.Clear();
            if (lista.Count != vistos)
            {
                vistos = lista.Count;
                this.lista.schedule.Execute(() => this.lista.scrollOffset = new Vector2(0, float.MaxValue));
            }
        }

        VisualElement Mensaje(object m)
        {
            var bloque = new VisualElement();
            string de = Json.Str(m, "from", null);
            var burbuja = NomosUI.Caja("burbuja", de == null ? "mia" : "nomos-dice");
            if (de != null) burbuja.Add(NomosUI.Texto(de, "faint"));
            burbuja.Add(NomosUI.Texto(Json.Str(m, "text")));
            var cuando = NomosUI.Fecha(Json.Str(m, "createdAt"));
            burbuja.tooltip = (cuando.HasValue ? "Enviado " + NomosUI.Hace(cuando.Value, DateTime.UtcNow) + ". " : "") + "Clic derecho: copiar el texto.";
            NomosUI.Menu(burbuja, menu => menu.AddItem(new GUIContent("Copiar el texto"), false, () => EditorGUIUtility.systemCopyBuffer = Json.Str(m, "text")));
            bloque.Add(burbuja);

            string estado = Json.Str(m, "state");
            if (de == null)   // el estado es de lo que escribiste tú; bajo el mensaje de un compañero no va nada
            {
                var linea = NomosUI.Texto(Estados.TryGetValue(estado, out var e) ? e : "Enviado", "estado-mensaje");
                if (estado == "respondiendo") Latir(linea);
                bloque.Add(linea);
            }

            var chips = NomosUI.Caja("chips");
            foreach (var l in Json.Lista(Json.De(m, "links")))
            {
                string taskId = Json.Str(l, "taskId"), tipo = Json.Str(l, "kind");
                string titulo = NomosTareas.TituloDe(taskId);
                string texto = tipo == "decision" ? "Te pregunta algo" : tipo == "correction" ? "Corrigió una tarea" : "Creó una tarea";
                var chip = new Button(() => abrirTarea?.Invoke(taskId)) { text = titulo != null ? $"{texto}: {titulo}" : texto, tooltip = "Abrir la tarea" };
                chip.AddToClassList("chip");
                chips.Add(chip);
            }
            if (chips.childCount > 0) bloque.Add(chips);

            foreach (var r in Json.Lista(Json.De(m, "replies")))
            {
                var respuesta = NomosUI.Caja("burbuja", "nomos-dice");
                respuesta.Add(NomosUI.Texto("Nomos", "faint"));
                respuesta.Add(NomosUI.Texto(Json.Str(r, "text")));
                bloque.Add(respuesta);
            }
            return bloque;
        }

        /// <summary>«Respondiendo…»: late con la opacidad, sin moverse.</summary>
        static void Latir(Label l)
        {
            l.AddToClassList("latido");
            l.schedule.Execute(() => l.ToggleInClassList("apagado")).Every(600);
        }

        /// <summary>El contexto que acompaña al mensaje: la escena abierta y los objetos seleccionados.</summary>
        public static Dictionary<string, object> Contexto() => new Dictionary<string, object>
        {
            { "nivel", SceneManager.GetActiveScene().name },
            { "seleccion", Selection.gameObjects.Select(g => (object)g.name).ToList() },
        };

        /// <summary>Respuesta inmediata: la caja se vacía y el mensaje sale ya como «Enviando…».</summary>
        void Enviar(string texto)
        {
            caja.value = "";
            aviso.style.display = DisplayStyle.None;
            mensajes.Q<Label>(className: "vacio")?.RemoveFromHierarchy();
            var bloque = new VisualElement();
            var burbuja = NomosUI.Caja("burbuja", "mia");
            burbuja.Add(NomosUI.Texto(texto));
            bloque.Add(burbuja);
            var estado = NomosUI.Texto("Enviando…", "estado-mensaje");
            Latir(estado);
            bloque.Add(estado);
            enviando.Add(bloque);
            lista.schedule.Execute(() => lista.scrollOffset = new Vector2(0, float.MaxValue));

            var cuerpo = new Dictionary<string, object> { { "text", texto }, { "origin", "unity" }, { "contexto", Contexto() } };
            NomosServicio.Post("/messages", cuerpo, (ok, _) =>
            {
                if (ok) { Refrescar(); return; }
                bloque.RemoveFromHierarchy();
                if (string.IsNullOrEmpty(caja.value)) caja.value = texto;
                aviso.text = NomosServicio.Estado == NomosEstado.Listo
                    ? "No pude enviar el mensaje. Vuelve a pulsar Enter en un momento."
                    : "No pude enviar el mensaje. Nomos no responde: pulsa Iniciar.";
                aviso.style.display = DisplayStyle.Flex;
            });
        }
    }
}
