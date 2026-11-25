using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// La presencia en la vista de escena: una caja de contorno del color del agente (2 px en pantalla, esquinas marcadas)
    /// por cada objeto de su último toque, y un cursor (flecha del editor teñida con borde, etiqueta «Nombre · rol» y la
    /// pastilla con lo que hace) sobre el último objeto tocado. Su tooltip es una tarjeta de Nomos.
    /// Solo en el editor de la persona y nunca en modo Play.
    /// </summary>
    [InitializeOnLoad]
    static class NomosPresencia
    {
        const float Viaje = 0.25f, Grosor = 2f, GrosorEsquina = 4f, Esquina = 0.25f;
        const long EsperaTooltip = 400;
        static readonly Dictionary<string, VisualElement> cursores = new Dictionary<string, VisualElement>();
        static SceneView vista;
        /// <summary>Solo capturas: deja abierto el tooltip de este agente.</summary>
        internal static string TooltipFijo;

        static NomosPresencia()
        {
            if (!NomosServicio.EsEditorDePersona) return;
            SceneView.duringSceneGui += Dibujar;
            EditorApplication.update += Animar;
            EditorApplication.hierarchyWindowItemByEntityIdOnGUI += Jerarquia;
        }

        // ---- en la jerarquía: lo que toca un agente lleva su nombre, mientras lo toca y unos segundos después ----
        static readonly Dictionary<EntityId, Agente> marcados = new Dictionary<EntityId, Agente>();
        static double marcadosEn = double.NegativeInfinity;
        static bool habiaMarcas;
        static GUIStyle estiloMarca;

        /// <summary>Qué objeto de la escena abierta está tocando cada agente activo (se recalcula 4 veces por segundo, no por fila).</summary>
        internal static IReadOnlyDictionary<EntityId, Agente> Marcados()
        {
            if (NomosVivo.Reloj() - marcadosEn < 0.25) return marcados;
            marcadosEn = NomosVivo.Reloj();
            marcados.Clear();
            foreach (var a in NomosVivo.Agentes.Values.Where(NomosVivo.Activo))
                foreach (var go in NomosVivo.Objetos(a)) marcados[go.GetEntityId()] = a;
            return marcados;
        }

        /// <summary>Halo suave del color del agente en la fila y, a la derecha, su nombre en una pastilla de su color.</summary>
        static void Jerarquia(EntityId id, Rect fila)
        {
            if (Event.current.type != EventType.Repaint || !Marcados().TryGetValue(id, out var a)) return;
            EditorGUI.DrawRect(fila, new Color(a.color.r, a.color.g, a.color.b, 0.14f));
            estiloMarca ??= new GUIStyle(EditorStyles.miniLabel) { alignment = TextAnchor.MiddleCenter, padding = new RectOffset(6, 6, 0, 0), normal = { textColor = new Color32(0x0A, 0x0A, 0x0A, 0xFF) } };
            var texto = new GUIContent(a.nombre, NomosVivo.Tooltip(a));
            float ancho = estiloMarca.CalcSize(texto).x;
            var pastilla = new Rect(fila.xMax - ancho - 4, fila.y + 2, ancho, fila.height - 4);
            EditorGUI.DrawRect(pastilla, a.color);
            GUI.Label(pastilla, texto, estiloMarca);
        }

        static bool HayQueDibujar(Agente a) => NomosVivo.Activo(a) && NomosVivo.EnOtraEscena(a) == null && NomosVivo.Objetos(a).Count > 0;

        static void Animar()
        {
            bool activos = NomosVivo.Agentes.Values.Any(NomosVivo.Activo);
            if (activos || cursores.Count > 0) SceneView.lastActiveSceneView?.Repaint();
            // la jerarquía se repinta mientras haya marcas y una vez más al apagarse la última
            if (activos || habiaMarcas) EditorApplication.RepaintHierarchyWindow();
            habiaMarcas = activos;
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
            // ponytail: caja de alambre, no silueta; si se queda corta, usar el contorno de selección del editor con otro color
            foreach (var a in agentes)
            {
                Handles.color = a.color;
                foreach (var b in NomosVivo.Cajas(a)) Caja(b);
                Colocar(sv, a);
            }
        }

        /// <summary>Aristas de 2 px en pantalla (Handles mide el grosor en píxeles) y un tramo más grueso en cada esquina.</summary>
        static void Caja(Bounds b)
        {
            Vector3 c = b.center, e = b.extents;
            var p = new Vector3[8];
            for (int i = 0; i < 8; i++) p[i] = c + Vector3.Scale(e, new Vector3((i & 1) == 0 ? -1 : 1, (i & 2) == 0 ? -1 : 1, (i & 4) == 0 ? -1 : 1));
            int[,] aristas = { { 0, 1 }, { 2, 3 }, { 4, 5 }, { 6, 7 }, { 0, 2 }, { 1, 3 }, { 4, 6 }, { 5, 7 }, { 0, 4 }, { 1, 5 }, { 2, 6 }, { 3, 7 } };
            for (int i = 0; i < 12; i++)
            {
                Vector3 a = p[aristas[i, 0]], z = p[aristas[i, 1]];
                Handles.DrawLine(a, z, Grosor);
                Handles.DrawLine(a, Vector3.Lerp(a, z, Esquina), GrosorEsquina);
                Handles.DrawLine(z, Vector3.Lerp(z, a, Esquina), GrosorEsquina);
            }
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
            // mouse-pointer-2 ya apunta arriba a la izquierda (-135°); fuera de la vista se gira hacia el objeto
            float angulo = fuera ? Mathf.Atan2(gui.y - punto.y, gui.x - punto.x) * Mathf.Rad2Deg + 135f : 0f;
            cursor.Q(className: "flechas").style.rotate = new Rotate(new Angle(angulo, AngleUnit.Degree));
            cursor.Q<Image>(className: "flecha").tintColor = a.color;
            cursor.Q(className: "etiqueta").style.backgroundColor = a.color;
            cursor.Q<Label>("nombre").text = a.nombre;
            cursor.Q<Label>("rol").text = NomosVivo.RolVisible(a);
            cursor.Q<Label>("texto").text = a.ultimo?.texto ?? "";
            Tarjeta(cursor.Q("tooltip"), a);
            if (TooltipFijo == a.runId) cursor.Q("tooltip").AddToClassList("visible");
        }

        static Image Flecha(string clase)
        {
            var img = new Image { vectorImage = NomosIconos.Cursor(), scaleMode = ScaleMode.ScaleToFit };
            img.AddToClassList(clase);
            return img;
        }

        static VisualElement Cursor(SceneView sv, Agente a)
        {
            if (cursores.TryGetValue(a.runId, out var c) && c.panel != null) return c;
            c = NomosUI.Aplicar(new VisualElement { pickingMode = PickingMode.Position });
            c.AddToClassList("nomos-cursor");
            c.AddToClassList(NomosUI.Pulsable);
            var flechas = NomosUI.Caja("flechas");
            flechas.Add(Flecha("flecha-fondo"));
            flechas.Add(Flecha("flecha"));
            c.Add(flechas);
            var columna = new VisualElement();
            var etiqueta = NomosUI.Fila("etiqueta");
            var nombre = new Label { name = "nombre" };
            nombre.AddToClassList("semi");
            etiqueta.Add(nombre);
            etiqueta.Add(new Label { name = "rol" });
            columna.Add(etiqueta);
            var pastilla = NomosUI.Caja("pastilla");
            pastilla.Add(new Label { name = "texto" });
            columna.Add(pastilla);
            c.Add(columna);
            var tooltip = NomosUI.Caja("tooltip");
            tooltip.name = "tooltip";
            tooltip.pickingMode = PickingMode.Ignore;
            tooltip.style.top = 52;   // ponytail: debajo de la pastilla; si se sale de la vista, voltearlo hacia arriba
            tooltip.style.left = 20;
            c.Add(tooltip);

            string runId = a.runId;
            IVisualElementScheduledItem mostrar = null;
            c.RegisterCallback<PointerEnterEvent>(_ => mostrar = tooltip.schedule.Execute(() => tooltip.AddToClassList("visible")).StartingIn(EsperaTooltip));
            c.RegisterCallback<PointerLeaveEvent>(_ => { mostrar?.Pause(); if (TooltipFijo != runId) tooltip.RemoveFromClassList("visible"); });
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

        /// <summary>La tarjeta del tooltip: título de la tarea, qué hace, cuánto lleva, qué toca y qué tiene reservado.</summary>
        internal static void Tarjeta(VisualElement t, Agente a)
        {
            string clave = a.titulo + a.ahora + a.desde + a.ultimo?.texto + a.ultimo?.actores.Count + a.archivos.Count + (a.desde.HasValue ? (int)(DateTime.UtcNow - a.desde.Value).TotalMinutes : 0);
            if (t.userData as string == clave) return;   // rehacerla en cada fotograma no deja que el texto llegue a pintarse
            t.userData = clave;
            t.Clear();
            t.Add(NomosUI.Texto(a.titulo.Length > 0 ? a.titulo : a.nombre, "semi"));
            if (a.ahora.Length > 0) t.Add(NomosUI.Texto(a.ahora, "abajo-4"));
            if (a.desde.HasValue) t.Add(NomosUI.Texto("Lleva " + NomosUI.Duracion(DateTime.UtcNow - a.desde.Value), "faint", "abajo-4"));
            if (a.ultimo != null && a.ultimo.actores.Count > 0)
            {
                int resto = a.ultimo.actores.Count - 5 + a.ultimo.mas;
                Lista(t, "Toca", a.ultimo.actores.Take(5).Select(x => x.etiqueta), resto);
            }
            if (a.archivos.Count > 0) Lista(t, "Tiene reservado", a.archivos.Take(5).Select(Path.GetFileName), a.archivos.Count - 5);
        }

        static void Lista(VisualElement t, string titulo, IEnumerable<string> cosas, int resto)
        {
            var bloque = NomosUI.Caja("lista-corta");
            bloque.Add(NomosUI.Texto(titulo, "faint"));
            foreach (var c in cosas) bloque.Add(NomosUI.Texto("· " + c, "apoyo", "corta"));
            if (resto > 0) bloque.Add(NomosUI.Texto($"y {resto} más", "faint"));
            t.Add(bloque);
        }

        static void Quitar()
        {
            foreach (var c in cursores.Values) c.RemoveFromHierarchy();
            cursores.Clear();
        }
    }
}
