using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>Tareas: GET /tasks, abiertas primero y por prioridad; un clic abre su detalle en la misma ventana.</summary>
    public class NomosTareas
    {
        public readonly VisualElement Raiz = new VisualElement();
        readonly ScrollView lista = new ScrollView();
        readonly VisualElement detalle = new VisualElement();
        List<Dictionary<string, object>> ultimas = new List<Dictionary<string, object>>();
        string abierta;

        /// <summary>El punto de color del agente que lleva cada tarea (lo pone la presencia, tarea 17).</summary>
        public static Func<string, Color?> ColorDeTarea = _ => null;

        public NomosTareas()
        {
            Raiz.style.flexGrow = 1;
            lista.style.flexGrow = 1;
            detalle.style.flexGrow = 1;
            Raiz.Add(lista);
            Raiz.Add(detalle);
            detalle.style.display = DisplayStyle.None;
        }

        public void Refrescar() => NomosServicio.Get("/tasks", (ok, texto) => Pintar(ok ? texto : null));

        /// <summary>Abiertas antes que hechas; dentro, mayor prioridad primero y luego la más antigua.</summary>
        public static List<Dictionary<string, object>> Ordenar(List<object> tareas) =>
            tareas.OfType<Dictionary<string, object>>()
                .OrderBy(t => Json.Str(t, "state") == "done" ? 1 : 0)
                .ThenByDescending(t => Json.Num(t, "priority"))
                .ThenBy(t => Json.Str(t, "createdAt"), StringComparer.Ordinal)
                .ToList();

        public static string Palabra(string estado) => estado == "done" ? "hecha" : estado;

        public void Pintar(string json)
        {
            List<object> tareas;
            try { tareas = Json.Parse(json) as List<object> ?? throw new FormatException(); }
            catch (FormatException) { NomosConversacion.NoPude(lista); return; }
            ultimas = Ordenar(tareas);
            lista.Clear();
            if (ultimas.Count == 0) lista.Add(NomosConversacion.Vacio("No hay tareas todavía."));
            foreach (var t in ultimas) lista.Add(Fila(t));
            if (abierta != null) PintarDetalle();
        }

        VisualElement Fila(Dictionary<string, object> t)
        {
            var fila = NomosUI.Fila();
            fila.style.paddingLeft = fila.style.paddingRight = 6;
            fila.style.paddingTop = fila.style.paddingBottom = 3;
            var color = ColorDeTarea(Json.Str(t, "id"));
            var punto = NomosIconos.Imagen(color.HasValue ? NomosIconos.Punto() : null, 10, color);
            punto.style.marginRight = 4;
            fila.Add(punto);
            var titulo = NomosUI.Texto(Json.Str(t, "title"), negrita: Json.Str(t, "state") != "done");
            titulo.style.flexGrow = 1;
            titulo.style.flexShrink = 1;
            fila.Add(titulo);
            fila.Add(NomosUI.Texto(Palabra(Json.Str(t, "state")), tenue: true));
            string ahora = Json.Str(t, "ahora"), motivo = Json.Str(t, "motivo", null);
            fila.tooltip = ahora + (string.IsNullOrEmpty(motivo) ? "" : "\n" + motivo) + "\nClic: ver el detalle.";
            string id = Json.Str(t, "id");
            fila.RegisterCallback<ClickEvent>(_ => AbrirDetalle(id));
            NomosUI.Menu(fila, m =>
            {
                m.AddItem(new GUIContent("Ver el detalle"), false, () => AbrirDetalle(id));
                m.AddItem(new GUIContent("Copiar el id"), false, () => EditorGUIUtility.systemCopyBuffer = id);
            });
            return fila;
        }

        public void AbrirDetalle(string taskId)
        {
            abierta = taskId;
            if (!ultimas.Any(t => Json.Str(t, "id") == taskId)) Refrescar();
            PintarDetalle();
        }

        void Volver()
        {
            abierta = null;
            detalle.style.display = DisplayStyle.None;
            lista.style.display = DisplayStyle.Flex;
        }

        void PintarDetalle()
        {
            lista.style.display = DisplayStyle.None;
            detalle.style.display = DisplayStyle.Flex;
            detalle.Clear();
            var volver = new Button(Volver) { tooltip = "Volver a la lista" };
            volver.Add(NomosIconos.Imagen(NomosIconos.Buscar(EditorGUIUtility.isProSkin ? "d_back" : "back", "back", "d_tab_prev", "tab_prev"), 16));
            volver.style.alignSelf = Align.FlexStart;
            detalle.Add(volver);
            var t = ultimas.FirstOrDefault(x => Json.Str(x, "id") == abierta);
            if (t == null) { detalle.Add(NomosConversacion.Vacio("Cargando…")); return; }
            var cuerpo = new ScrollView();
            cuerpo.style.flexGrow = 1;
            cuerpo.style.paddingLeft = cuerpo.style.paddingRight = 8;
            cuerpo.Add(NomosUI.Texto(Json.Str(t, "title"), negrita: true));
            cuerpo.Add(NomosUI.Texto(Palabra(Json.Str(t, "state")) + " · " + Json.Str(t, "ahora"), tenue: true));
            cuerpo.Add(Titulo("Lo que pide"));
            cuerpo.Add(NomosUI.Texto(Json.Str(t, "spec")));
            var criterios = Json.Lista(Json.De(t, "acceptance"));
            if (criterios.Count > 0)
            {
                cuerpo.Add(Titulo("Criterios"));
                foreach (var c in criterios) cuerpo.Add(NomosUI.Texto("· " + c));
            }
            detalle.Add(cuerpo);
        }

        static Label Titulo(string texto)
        {
            var l = NomosUI.Texto(texto, negrita: true);
            l.style.marginTop = 8;
            return l;
        }
    }
}
