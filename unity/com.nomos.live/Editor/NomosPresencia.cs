using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// La presencia en la vista de escena: un cubo de alambre del color del agente por cada objeto de su último toque
    /// y un cursor (flecha del editor teñida, «Nombre · rol» y el texto del paso) sobre el último objeto tocado.
    /// Solo en el editor de la persona y nunca en modo Play.
    /// </summary>
    [InitializeOnLoad]
    static class NomosPresencia
    {
        const float Viaje = 0.25f, Grosor = 2f;
        static readonly Dictionary<string, VisualElement> cursores = new Dictionary<string, VisualElement>();
        static SceneView vista;

        static NomosPresencia()
        {
            if (!NomosServicio.EsEditorDePersona) return;
            SceneView.duringSceneGui += Dibujar;
            EditorApplication.update += Animar;
        }

        static bool HayQueDibujar(Agente a) => NomosVivo.Activo(a) && NomosVivo.EnOtraEscena(a) == null && NomosVivo.Objetos(a).Count > 0;

        static void Animar()
        {
            if (NomosVivo.Agentes.Values.Any(NomosVivo.Activo) || cursores.Count > 0) SceneView.lastActiveSceneView?.Repaint();
        }

        static void Dibujar(SceneView sv)
        {
            if (sv != SceneView.lastActiveSceneView) return;
            if (vista != sv) { Quitar(); vista = sv; }
            if (EditorApplication.isPlayingOrWillChangePlaymode) { Quitar(); return; }
            var agentes = NomosVivo.Agentes.Values.Where(HayQueDibujar).ToList();
            foreach (var id in cursores.Keys.Where(id => agentes.All(a => a.runId != id)).ToList())
            {
                cursores[id].RemoveFromHierarchy();
                cursores.Remove(id);
            }
            if (Event.current.type != EventType.Repaint) return;
            // ponytail: cubo de alambre, no silueta; si se queda corto, usar el contorno de selección del editor con otro color
            foreach (var a in agentes)
            {
                Handles.color = a.color;
                foreach (var b in NomosVivo.Cajas(a)) Caja(b);
                Colocar(sv, a);
            }
        }

        static void Caja(Bounds b)
        {
            Vector3 c = b.center, e = b.extents;
            var p = new Vector3[8];
            for (int i = 0; i < 8; i++) p[i] = c + Vector3.Scale(e, new Vector3((i & 1) == 0 ? -1 : 1, (i & 2) == 0 ? -1 : 1, (i & 4) == 0 ? -1 : 1));
            int[,] aristas = { { 0, 1 }, { 2, 3 }, { 4, 5 }, { 6, 7 }, { 0, 2 }, { 1, 3 }, { 4, 6 }, { 5, 7 }, { 0, 4 }, { 1, 5 }, { 2, 6 }, { 3, 7 } };
            for (int i = 0; i < 12; i++) Handles.DrawLine(p[aristas[i, 0]], p[aristas[i, 1]], Grosor);
        }

        /// <summary>Coloca el cursor en la proyección del centro; viaja 0,25 s desde el toque anterior y se pega al borde si queda fuera.</summary>
        static void Colocar(SceneView sv, Agente a)
        {
            var cursor = Cursor(sv, a);
            var destino = NomosVivo.Centro(a);
            float t = Mathf.Clamp01((float)((NomosVivo.Reloj() - a.viajeEn) / Viaje));
            var mundo = a.anterior.HasValue ? Vector3.Lerp(a.anterior.Value, destino, Mathf.SmoothStep(0, 1, t)) : destino;

            var cam = sv.camera;
            float ppp = EditorGUIUtility.pixelsPerPoint;
            var area = new Rect(0, 0, cam.pixelWidth / ppp, cam.pixelHeight / ppp);
            Vector3 pantalla = cam.WorldToScreenPoint(mundo);
            var gui = new Vector2(pantalla.x / ppp, area.height - pantalla.y / ppp);
            if (pantalla.z < 0) gui = area.center - (gui - area.center) * 1000f;   // detrás de la cámara: hacia el lado contrario
            bool fuera = !area.Contains(gui);
            var margen = new Rect(area.x + 12, area.y + 12, area.width - 24, area.height - 24);
            var punto = fuera ? new Vector2(Mathf.Clamp(gui.x, margen.xMin, margen.xMax), Mathf.Clamp(gui.y, margen.yMin, margen.yMax)) : gui;

            // del espacio GUI de la cámara al del rootVisualElement de la vista, pasando por la pantalla
            var local = sv.rootVisualElement.WorldToLocal(GUIUtility.GUIToScreenPoint(punto) - sv.position.position);
            cursor.style.left = local.x;
            cursor.style.top = local.y;
            var flecha = cursor.Q<Image>();
            float angulo = fuera ? Mathf.Atan2(gui.y - punto.y, gui.x - punto.x) * Mathf.Rad2Deg : -135f;
            flecha.style.rotate = new Rotate(new Angle(angulo, AngleUnit.Degree));
            flecha.tintColor = a.color;
            var nombre = cursor.Q<Label>("nombre");
            nombre.text = a.rol.Length > 0 ? $"{a.nombre} · {a.rol}" : a.nombre;
            nombre.style.backgroundColor = a.color;
            nombre.style.color = a.color.grayscale > 0.55f ? Color.black : Color.white;
            cursor.Q<Label>("texto").text = a.ultimo?.texto ?? "";
            cursor.tooltip = NomosVivo.Tooltip(a);
        }

        static VisualElement Cursor(SceneView sv, Agente a)
        {
            if (cursores.TryGetValue(a.runId, out var c) && c.panel != null) return c;
            c = new VisualElement { pickingMode = PickingMode.Position };
            c.style.position = Position.Absolute;
            c.style.flexDirection = FlexDirection.Row;
            c.style.alignItems = Align.FlexStart;
            c.Add(NomosIconos.Imagen(NomosIconos.Flecha(), 18, a.color));
            var columna = new VisualElement();
            var nombre = new Label { name = "nombre" };
            nombre.style.unityFontStyleAndWeight = FontStyle.Bold;
            nombre.style.paddingLeft = nombre.style.paddingRight = 4;
            nombre.style.borderTopLeftRadius = nombre.style.borderTopRightRadius = nombre.style.borderBottomLeftRadius = nombre.style.borderBottomRightRadius = 3;
            var texto = new Label { name = "texto" };
            texto.style.paddingLeft = texto.style.paddingRight = 4;
            texto.style.maxWidth = 260;
            texto.style.whiteSpace = WhiteSpace.Normal;
            texto.style.backgroundColor = new Color(0, 0, 0, 0.6f);
            texto.style.color = Color.white;
            columna.Add(nombre);
            columna.Add(texto);
            c.Add(columna);
            string runId = a.runId;
            c.RegisterCallback<MouseDownEvent>(e =>
            {
                if (!NomosVivo.Agentes.TryGetValue(runId, out var ag)) return;
                if (e.button == 0) NomosVivo.Enfocar(ag);
                else if (e.button == 1)
                {
                    var m = new GenericMenu();
                    NomosVivo.Menu(ag, m);
                    m.ShowAsContext();
                }
                e.StopPropagation();
            });
            sv.rootVisualElement.Add(c);
            cursores[a.runId] = c;
            return c;
        }

        static void Quitar()
        {
            foreach (var c in cursores.Values) c.RemoveFromHierarchy();
            cursores.Clear();
        }
    }
}
