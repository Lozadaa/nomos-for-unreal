using System;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live.Tests
{
    /// <summary>
    /// Mando de la prueba de punta a punta (docs/aceptacion-tarea-chat.md): el editor con ventana lee una orden de
    /// `Library/NomosMando/orden.json`, la hace sobre la ventana Nomos y deja el resultado en `resultado.txt`. No guarda estado
    /// en memoria, así que sigue funcionando tras las recargas de scripts que provoca cada paso de un agente. Sin ese archivo
    /// no hace nada. Pulsa los botones llamando a lo mismo que su clic: no es el ratón de verdad.
    /// </summary>
    [InitializeOnLoad]
    static class MandoPrueba
    {
        static string Dir => Path.Combine(Path.GetDirectoryName(Application.dataPath), "Library", "NomosMando");
        static double proximo;

        static MandoPrueba()
        {
            if (!Application.isBatchMode) EditorApplication.update += Tick;
        }

        static void Tick()
        {
            if (EditorApplication.timeSinceStartup < proximo) return;
            proximo = EditorApplication.timeSinceStartup + 0.3;
            var f = Path.Combine(Dir, "orden.json");
            if (!File.Exists(f) || EditorApplication.isCompiling || EditorApplication.isUpdating) return;
            string texto = File.ReadAllText(f);
            File.Delete(f);
            string resultado;
            try { resultado = Ejecutar(Json.Parse(texto)); }
            catch (Exception e) { resultado = "ERROR " + e; }
            File.WriteAllText(Path.Combine(Dir, "resultado.txt"), resultado);
        }

        static void Pulsar(Button b)
        {
            var clicked = typeof(Clickable).GetField("clicked", BindingFlags.NonPublic | BindingFlags.Instance);
            ((Action)clicked.GetValue(b.clickable))?.Invoke();
        }

        static string Ejecutar(object o)
        {
            var w = NomosVentana.Abrir();
            string tarea = Json.Str(o, "tarea", null);
            switch (Json.Str(o, "accion"))
            {
                case "tam": w.position = new Rect(80, 80, (float)Json.Num(o, "ancho"), (float)Json.Num(o, "alto")); return "ok";
                case "seccion": w.Mostrar((int)Json.Num(o, "n")); w.Refrescar(); return "ok";
                case "refrescar": NomosServicio.Comprobar(); w.Refrescar(); return "ok " + NomosServicio.Estado;
                case "detalle": w.Mostrar(1); w.tareas.AbrirDetalle(tarea); return "ok";
                case "recompilar": AssetDatabase.Refresh(); return "ok";
                case "recargar": EditorUtility.RequestScriptReload(); return "ok";
                case "salir": EditorApplication.delayCall += () => EditorApplication.Exit(0); return "ok";
                case "volver": return w.tareas.Volver() ? "ok" : "no habia detalle";
                case "pulsar":
                {
                    VisualElement donde = tarea != null ? w.tareas.Raiz.Q("tarea-" + tarea) : w.rootVisualElement;
                    var b = donde?.Q<Button>(Json.Str(o, "boton"));
                    if (b == null) return "NO ESTA " + Json.Str(o, "boton");
                    if (!b.enabledSelf) return "APAGADO " + Json.Str(o, "boton");
                    Pulsar(b);
                    return "ok " + Json.Str(o, "boton");
                }
                case "enviar":
                {
                    var chat = Json.Bool(o, "general") ? w.conversacion : w.tareas.Chat;
                    typeof(NomosConversacion).GetMethod("Enviar", BindingFlags.NonPublic | BindingFlags.Instance, null, new[] { typeof(string) }, null)
                        .Invoke(chat, new object[] { Json.Str(o, "texto") });
                    return "ok";
                }
                case "capturar":
                    Capturas.carpeta = Json.Str(o, "carpeta");
                    Capturas.Capturar(w, Json.Str(o, "nombre"));
                    return "ok";
                case "escena":
                case "jerarquia":
                {
                    // la vista de escena o la jerarquía tal como están (las marcas de presencia duran unos segundos tras cada toque)
                    var tipo = Json.Str(o, "accion") == "escena" ? typeof(SceneView) : typeof(Editor).Assembly.GetType("UnityEditor.SceneHierarchyWindow");
                    var ventana = Resources.FindObjectsOfTypeAll(tipo).OfType<EditorWindow>().FirstOrDefault();
                    if (ventana == null) return "NO HAY " + tipo.Name;
                    Capturas.carpeta = Json.Str(o, "carpeta");
                    Capturas.Capturar(ventana, Json.Str(o, "nombre"));
                    return "ok " + string.Join(", ", NomosVivo.Agentes.Values.Where(NomosVivo.Activo).Select(a => a.nombre + ":" + string.Join("/", NomosVivo.Objetos(a).Select(g => g.name))));
                }
                case "vivo":
                    return $"desde={SessionState.GetInt("nomos.vivo.desde", -1)} reloj={NomosVivo.Reloj():0.0} ultimos={SessionState.GetString("nomos.vivo.ultimos", "")} agentes="
                        + string.Join(", ", NomosVivo.Agentes.Values.Select(a => $"{a.nombre}/{a.runId.Substring(0, Math.Min(8, a.runId.Length))} toque={(a.ultimo != null)} en={a.toqueEn:0.0} activo={NomosVivo.Activo(a)} objs={NomosVivo.Objetos(a).Count}"));
                case "leer":
                    // lo que se lee ahora en la ventana (para comprobar sin mirar la captura) y lo que se ha cortado sin «…»
                    return string.Join("\n", w.rootVisualElement.Query<Label>().ToList().Where(l => l.resolvedStyle.display != DisplayStyle.None && !string.IsNullOrEmpty(l.text))
                        .Select(l => l.text.Replace("\n", " ⏎ ")));
                case "medir":
                    // la fila de una tarea: anchos del título y del lado derecho, y si algo se sale de la fila
                    {
                        var fila = w.tareas.Raiz.Q("tarea-" + tarea);
                        if (fila == null) return "NO ESTA";
                        var lado = fila.Q(className: "lado-tarea");
                        var titulo = fila.Q(className: "titulo-tarea");
                        return $"fila {fila.worldBound} titulo {titulo.worldBound} lado {lado.worldBound} dentro {fila.worldBound.Contains(new Vector2(lado.worldBound.xMax - 1, lado.worldBound.center.y))}";
                    }
                default: return "orden desconocida";
            }
        }
    }
}
