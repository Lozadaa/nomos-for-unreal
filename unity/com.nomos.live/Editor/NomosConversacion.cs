using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>Conversación: los mensajes de GET /messages con su estado y respuestas, y la caja para pedirle algo a Nomos.</summary>
    public class NomosConversacion
    {
        public readonly VisualElement Raiz = new VisualElement();
        readonly ScrollView lista = new ScrollView();
        readonly TextField caja;
        readonly Label aviso;
        readonly Action<string> abrirTarea;
        int vistos = -1;

        static readonly Dictionary<string, string> Estados = new Dictionary<string, string>
            { { "recibido", "recibido" }, { "leido", "leído" }, { "respondiendo", "respondiendo" }, { "respondido", "respondido" } };

        public NomosConversacion(Action<string> abrirTarea)
        {
            this.abrirTarea = abrirTarea;
            Raiz.style.flexGrow = 1;
            lista.style.flexGrow = 1;
            Raiz.Add(lista);
            aviso = NomosUI.Texto("", tenue: true);
            aviso.style.display = DisplayStyle.None;
            aviso.style.marginLeft = 6;
            Raiz.Add(aviso);
            caja = NomosUI.Caja("Pídele algo a Nomos", Enviar);
            caja.style.marginLeft = caja.style.marginRight = 4;
            caja.style.marginBottom = 4;
            Raiz.Add(caja);
        }

        public void Refrescar() => NomosServicio.Get("/messages", (ok, texto) => Pintar(ok ? texto : null));

        /// <summary>Pinta la respuesta de GET /messages; con JSON ilegible dice «No pude leer Nomos».</summary>
        public void Pintar(string json)
        {
            List<object> mensajes;
            try { mensajes = Json.Parse(json) as List<object> ?? throw new FormatException(); }
            catch (FormatException) { NoPude(lista); vistos = -1; return; }
            lista.Clear();
            if (mensajes.Count == 0) lista.Add(Vacio("Aún no le has pedido nada a Nomos."));
            foreach (var m in mensajes) lista.Add(Mensaje(m));
            if (mensajes.Count != vistos)
            {
                vistos = mensajes.Count;
                lista.schedule.Execute(() => lista.scrollOffset = new Vector2(0, float.MaxValue));
            }
        }

        VisualElement Mensaje(object m)
        {
            var caja = new VisualElement();
            caja.style.marginLeft = caja.style.marginRight = 6;
            caja.style.marginTop = 6;
            string de = Json.Str(m, "from", null);
            string estado = Estados.TryGetValue(Json.Str(m, "state"), out var e) ? e : Json.Str(m, "state");
            var cabecera = NomosUI.Texto((de ?? "Tú") + " · " + estado, tenue: true);
            caja.Add(cabecera);
            var texto = NomosUI.Texto(Json.Str(m, "text"));
            caja.Add(texto);
            foreach (var r in Json.Lista(Json.De(m, "replies")))
            {
                var respuesta = NomosUI.Texto("Nomos: " + Json.Str(r, "text"));
                respuesta.style.marginLeft = 10;
                caja.Add(respuesta);
            }
            foreach (var l in Json.Lista(Json.De(m, "links")))
            {
                string taskId = Json.Str(l, "taskId");
                string tipo = Json.Str(l, "kind");
                var enlace = NomosUI.Texto(tipo == "decision" ? "Abrió una Decisión en una tarea" : tipo == "correction" ? "Corrigió una tarea" : "Creó una tarea");
                enlace.style.marginLeft = 10;
                enlace.style.color = EditorGUIUtility.isProSkin ? new Color(0.5f, 0.7f, 1f) : new Color(0.1f, 0.3f, 0.8f);
                enlace.tooltip = "Abrir la tarea " + taskId;
                enlace.RegisterCallback<ClickEvent>(_ => abrirTarea?.Invoke(taskId));
                caja.Add(enlace);
            }
            var cuando = NomosUI.Fecha(Json.Str(m, "createdAt"));
            caja.tooltip = cuando.HasValue ? "Enviado " + NomosUI.Hace(cuando.Value, DateTime.UtcNow) + ". Clic derecho: copiar." : "Clic derecho: copiar.";
            NomosUI.Menu(caja, menu => menu.AddItem(new GUIContent("Copiar el texto"), false, () => EditorGUIUtility.systemCopyBuffer = Json.Str(m, "text")));
            return caja;
        }

        /// <summary>El contexto que acompaña al mensaje: la escena abierta y los objetos seleccionados.</summary>
        public static Dictionary<string, object> Contexto() => new Dictionary<string, object>
        {
            { "nivel", SceneManager.GetActiveScene().name },
            { "seleccion", Selection.gameObjects.Select(g => (object)g.name).ToList() },
        };

        void Enviar(string texto)
        {
            var cuerpo = new Dictionary<string, object> { { "text", texto }, { "origin", "unity" }, { "contexto", Contexto() } };
            NomosServicio.Post("/messages", cuerpo, (ok, _) =>
            {
                aviso.style.display = ok ? DisplayStyle.None : DisplayStyle.Flex;
                aviso.text = ok ? "" : "No se pudo enviar. Nomos no responde.";
                if (!ok) return;
                caja.value = "";
                Refrescar();
            });
        }

        internal static void NoPude(VisualElement donde)
        {
            donde.Clear();
            donde.Add(Vacio("No pude leer Nomos"));
        }

        internal static Label Vacio(string texto)
        {
            var l = NomosUI.Texto(texto, tenue: true);
            l.style.marginLeft = l.style.marginTop = 8;
            return l;
        }
    }
}
