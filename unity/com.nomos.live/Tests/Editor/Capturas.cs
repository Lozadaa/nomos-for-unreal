using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Nomos.Live.Tests
{
    /// <summary>
    /// Capturas de docs/vivo-ui.md con datos de mentira (un servicio falso en 127.0.0.1). Necesita el editor con ventana:
    ///   Unity -projectPath &lt;PruebaVivoUnity&gt; -executeMethod Nomos.Live.Tests.Capturas.Correr -capturas &lt;carpeta&gt;
    /// Lee cada ventana de su propia vista (GUIView.GrabPixels), así que no importa lo que haya encima. Al terminar cierra Unity.
    /// </summary>
    public static class Capturas
    {
        static string carpeta;
        static IEnumerator pasos;
        static double espera;
        static ServicioFalso falso;
        static readonly List<string> hechas = new List<string>();

        public static void Correr()
        {
            var args = Environment.GetCommandLineArgs();
            int i = Array.IndexOf(args, "-capturas");
            carpeta = i >= 0 && i + 1 < args.Length ? args[i + 1] : Path.Combine(Path.GetTempPath(), "nomos-capturas");
            Directory.CreateDirectory(carpeta);
            pasos = Guion();
            EditorApplication.update += Avanzar;
        }

        static void Avanzar()
        {
            if (EditorApplication.timeSinceStartup < espera) return;
            try
            {
                if (pasos.MoveNext())
                {
                    espera = EditorApplication.timeSinceStartup + (pasos.Current is float s ? s : 0);
                    return;
                }
                Debug.Log("CAPTURAS hechas: " + string.Join(", ", hechas));
            }
            catch (Exception e) { Debug.LogError("CAPTURAS fallaron: " + e); }
            EditorApplication.update -= Avanzar;
            falso?.Dispose();
            EditorApplication.Exit(0);
        }

        // ---------------- datos de mentira ----------------
        const string Agentes = @"[
 {""runId"":""run-director"",""nombre"":""Director"",""color"":""#F5A623"",""rol"":""director"",""taskId"":""director"",""titulo"":"""",""ahora"":""Atendiendo tus mensajes"",""desde"":""{D35}"",""archivos"":[]},
 {""runId"":""run-nora"",""nombre"":""Nora"",""color"":""#4A90E2"",""rol"":""implementación"",""taskId"":""t2"",""titulo"":""Bajar la cámara del ring"",""ahora"":""Moviendo la cámara 40 cm hacia abajo"",""desde"":""{D12}"",""archivos"":[""Assets/Scenes/Ring.unity"",""Assets/Scripts/Camara.cs""]}]";

        const string Tareas = @"[
 {""id"":""t1"",""title"":""Elegir el color del suelo del ring"",""state"":""preparada"",""priority"":3,""createdAt"":""1"",""decisionId"":""d1"",""ahora"":""Espera a que elijas un color"",""spec"":""## Qué\nEl suelo del ring necesita un color que contraste con los luchadores."",""acceptance"":[""El suelo se distingue de los dos luchadores""]},
 {""id"":""t2"",""title"":""Bajar la cámara del ring para que se vea entero"",""state"":""implementando"",""priority"":2,""createdAt"":""2"",""ahora"":""Moviendo la cámara 40 cm hacia abajo"",""spec"":""## Qué\nBaja la cámara 40 cm para que el ring se vea entero desde el principio del combate, sin cortar las cuerdas de arriba.\n\n## Notas\nNo toques la luz."",""acceptance"":[""El ring entero cabe en pantalla a 1920×1080"",""Las cuerdas de arriba no se cortan"",""Un Ctrl+Z la devuelve a donde estaba""]},
 {""id"":""t3"",""title"":""Luz cálida en el ring"",""state"":""revisando"",""priority"":1,""createdAt"":""3"",""ahora"":""Un revisor está mirando el cambio"",""spec"":""Luz cálida."",""acceptance"":[]},
 {""id"":""t7"",""title"":""Exportar la build de prueba"",""state"":""implementando"",""priority"":1,""createdAt"":""4"",""blockedReason"":""disk"",""motivo"":""No queda sitio en el disco para la build"",""ahora"":""Parada: falta sitio en el disco"",""spec"":""Build."",""acceptance"":[]},
 {""id"":""t4"",""title"":""Sonido de los golpes con un tono distinto cada vez"",""state"":""pendiente"",""priority"":0,""createdAt"":""5"",""ahora"":""En cola"",""spec"":""Sonido."",""acceptance"":[]},
 {""id"":""t5"",""title"":""Cinco cajas en fila"",""state"":""done"",""priority"":0,""createdAt"":""0"",""ahora"":""Hecha"",""spec"":""Cajas."",""acceptance"":[]},
 {""id"":""t6"",""title"":""Menú de pausa"",""state"":""done"",""priority"":0,""createdAt"":""0"",""ahora"":""Hecha"",""spec"":""Menú."",""acceptance"":[]}]";

        const string Mensajes = @"[
 {""id"":""m1"",""text"":""Pon las cinco cajas en fila con un metro entre cada una"",""createdAt"":""2026-11-23T11:30:00Z"",""state"":""respondido"",""from"":null,""replies"":[{""text"":""Hecho: las cinco cajas están en fila, a un metro. Un Ctrl+Z las devuelve a su sitio."",""at"":""x""}],""links"":[{""kind"":""task"",""taskId"":""t5"",""at"":""x""}]},
 {""id"":""m2"",""text"":""¿Puedo tocar la luz del ring esta tarde?"",""createdAt"":""2026-11-23T11:40:00Z"",""state"":""leido"",""from"":""Ana (Arte)"",""replies"":[],""links"":[]},
 {""id"":""m3"",""text"":""Baja la cámara para que se vea el ring entero"",""createdAt"":""2026-11-23T11:47:00Z"",""state"":""respondiendo"",""from"":null,""replies"":[],""links"":[{""kind"":""task"",""taskId"":""t2"",""at"":""x""}]}]";

        const string Decisiones = @"[
 {""id"":""d1"",""taskId"":""t1"",""reason"":""¿De qué color quieres el suelo del ring?"",""options"":[
   {""id"":""gris"",""label"":""Gris piedra"",""description"":""Contrasta con los dos luchadores y no cansa la vista."",""recommended"":true},
   {""id"":""arena"",""label"":""Arena"",""description"":""Más cálido; se confunde un poco con la piel.""},
   {""id"":""negro"",""label"":""Negro"",""description"":""Mucho contraste, pero las sombras se pierden.""}]}]";

        const string Aprobaciones = @"{""pending"":1,""general"":[],""items"":[
 {""id"":""a1"",""taskId"":""t3"",""state"":""pending"",""type"":""task"",""title"":""Luz cálida en el ring"",""summary"":""La luz del ring pasa a un tono cálido de atardecer."",""focus"":[""Que la cara de los luchadores no quede quemada"",""Que el suelo se siga leyendo""]}]}";

        const string Equipo = @"{""github"":true,
 ""me"":{""id"":""yo"",""name"":""Richard"",""frente"":""gameplay"",""estado"":""trabajando"",""haciendo"":[
   {""taskId"":""t2"",""titulo"":""Bajar la cámara del ring"",""ahora"":""Implementando""},
   {""taskId"":""t3"",""titulo"":""Luz cálida en el ring"",""ahora"":""En revisión""}],""pausado"":false},
 ""peers"":[
  {""id"":""g"",""name"":""German"",""frente"":""interfaz"",""updatedAt"":""{D3}"",""latido"":""{D3}"",""estado"":""conectado"",""haciendo"":[{""taskId"":""x"",""titulo"":""Menú de opciones"",""ahora"":""En cola""}],
   ""tasks"":[],""leases"":[{""path"":""Assets/Scenes/Ring.unity"",""taskId"":""x"",""until"":"""",""at"":""""}],""decisions"":[],""build"":{""commit"":""abcdef123456"",""at"":""{D90}""},""requests"":[],""present"":true},
  {""id"":""a"",""name"":""Ana"",""frente"":""arte"",""updatedAt"":""{D45}"",""latido"":""{D45}"",""estado"":""ausente"",""haciendo"":[],
   ""tasks"":[],""leases"":[],""decisions"":[],""build"":null,""requests"":[],""present"":false}]}";

        const string Reservas = @"[{""path"":""Assets/Scenes/Ring.unity"",""taskId"":""t2"",""runId"":""run-nora""}]";

        /// <summary>«{D12}» = hace 12 minutos: los datos parecen de ahora mismo, sea cuando sea la captura.</summary>
        static string Fechas(string json) => System.Text.RegularExpressions.Regex.Replace(json, @"\{D(\d+)\}",
            m => DateTime.UtcNow.AddMinutes(-int.Parse(m.Groups[1].Value)).ToString("o"));

        static void Servir(string ruta, string json) { lock (falso.Respuestas) falso.Respuestas[ruta] = Fechas(json); }

        static void Normal()
        {
            Servir("/health", "{\"ok\":true}");
            Servir("/status", "{\"paused\":false}");
            Servir("/vivo/agentes", Agentes);
            Servir("/vivo/toques", "{\"n\":0,\"toques\":[]}");
            Servir("/tasks", Tareas);
            Servir("/messages", Mensajes);
            Servir("/decisions", Decisiones);
            Servir("/approvals", Aprobaciones);
            Servir("/team", Equipo);
            Servir("/leases", Reservas);
        }

        static void Vacio()
        {
            Servir("/vivo/agentes", "[]");
            Servir("/tasks", "[]");
            Servir("/messages", "[]");
            Servir("/decisions", "[]");
            Servir("/approvals", "{\"pending\":0,\"items\":[],\"general\":[]}");
        }

        static void Roto()
        {
            foreach (var r in new[] { "/tasks", "/messages", "/decisions", "/approvals" }) Servir(r, "<html>502</html>");
        }

        // ---------------- el guion ----------------
        static IEnumerator Guion()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            NomosServicio.RaizPruebas = raiz;

            // Nomos parado y arrancando (sin service.json)
            var w = NomosVentana.Abrir();
            foreach (var tam in Tamanos())
            {
                w.position = new Rect(80, 80, tam.x, tam.y);
                NomosServicio.FijarParaCapturas(NomosEstado.Parado);
                yield return 1.5f;
                Capturar(w, $"nomos-parado-{tam.x}x{tam.y}");
                NomosServicio.FijarParaCapturas(NomosEstado.Arrancando);
                yield return 1f;
                Capturar(w, $"nomos-arrancando-{tam.x}x{tam.y}");
            }

            // Listo: el servicio falso responde
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            NomosVivo.LeerAgentes(Fechas(Agentes));
            foreach (var tam in Tamanos())
            {
                w.position = new Rect(80, 80, tam.x, tam.y);
                string[] nombres = { "conversacion", "tareas", "teesperan" };
                for (int s = 0; s < 3; s++)
                {
                    Normal();
                    NomosVivo.LeerAgentes(Fechas(Agentes));
                    w.Mostrar(s);
                    w.Refrescar();
                    yield return 1f;
                    w.Refrescar();   // la segunda ya trae los títulos de las tareas para los chips
                    yield return 1.5f;
                    Capturar(w, $"nomos-{nombres[s]}-{tam.x}x{tam.y}");
                    if (s == 1)
                    {
                        w.tareas.AbrirDetalle("t2");
                        yield return 1f;
                        Capturar(w, $"nomos-tareas-detalle-{tam.x}x{tam.y}");
                        w.tareas.Volver();
                        yield return 0.5f;
                    }
                    Vacio();
                    NomosVivo.LeerAgentes("[]");
                    w.Refrescar();
                    yield return 2f;
                    Capturar(w, $"nomos-{nombres[s]}-vacia-{tam.x}x{tam.y}");
                    Roto();
                    w.Refrescar();
                    yield return 2f;
                    Capturar(w, $"nomos-{nombres[s]}-error-{tam.x}x{tam.y}");
                }
            }
            Normal();
            NomosVivo.LeerAgentes(Fechas(Agentes));
            w.Close();

            // Equipo
            NomosEquipo.Abrir();
            var e = EditorWindow.GetWindow<NomosEquipo>();
            foreach (var tam in new[] { new Vector2Int(360, 560) }.Concat(Tamanos()))
            {
                e.position = new Rect(80, 80, tam.x, tam.y);
                yield return 17f;   // refresca cada 15 s
                Capturar(e, $"equipo-{tam.x}x{tam.y}");
            }
            e.Close();

            // Presencia: dos agentes en la escena, uno con el tooltip abierto
            EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            var suelo = GameObject.CreatePrimitive(PrimitiveType.Plane);
            suelo.name = "Suelo";
            suelo.transform.localScale = new Vector3(2, 1, 2);
            for (int c = 1; c <= 5; c++)
            {
                var caja = GameObject.CreatePrimitive(PrimitiveType.Cube);
                caja.name = "Caja " + c;
                caja.transform.position = new Vector3((c - 3) * 2f, 0.5f, 0);
            }
            double ahora = EditorApplication.timeSinceStartup;
            NomosVivo.Reloj = () => ahora;
            NomosVivo.LeerAgentes(Fechas(Agentes));
            string nivel = NomosPaso.Nivel();
            NomosVivo.Recibir(Json.Parse($@"{{""runId"":""run-nora"",""nivel"":""{nivel}"",""texto"":""Pongo la caja 4 a un metro de la 3"",""mas"":0,""actores"":[{{""ruta"":""/Caja 4"",""etiqueta"":""Caja 4"",""centro"":[2,0.5,0],""extension"":[0.5,0.5,0.5]}}]}}"));
            NomosVivo.Recibir(Json.Parse($@"{{""runId"":""run-director"",""nivel"":""{nivel}"",""texto"":""Bajo la cámara 40 cm"",""mas"":0,""actores"":[{{""ruta"":""/Caja 1"",""etiqueta"":""Caja 1"",""centro"":[-4,0.5,0],""extension"":[0.5,0.5,0.5]}},{{""ruta"":""/Main Camera"",""etiqueta"":""Main Camera"",""centro"":[0,1,-10],""extension"":[0.25,0.25,0.25]}}]}}"));
            NomosPresencia.TooltipFijo = "run-nora";
            var sv = ScriptableObject.CreateInstance<SceneView>();
            sv.Show();
            sv.position = new Rect(40, 40, 1920, 1080);
            sv.Focus();
            yield return 1f;
            sv.LookAt(new Vector3(0, 0.5f, 0), Quaternion.Euler(28, -20, 0), 9f, false, true);
            yield return 3f;
            Capturar(sv, "presencia-1920x1080");
            sv.Close();
        }

        static IEnumerable<Vector2Int> Tamanos() => new[] { new Vector2Int(480, 720), new Vector2Int(960, 1080) };

        // ---------------- leer los píxeles de una ventana ----------------
        static void Capturar(EditorWindow w, string nombre)
        {
            w.Repaint();
            float ppp = EditorGUIUtility.pixelsPerPoint;
            int ancho = Mathf.RoundToInt(w.position.width * ppp), alto = Mathf.RoundToInt(w.position.height * ppp);
            var padre = typeof(EditorWindow).GetField("m_Parent", BindingFlags.NonPublic | BindingFlags.Instance)?.GetValue(w);
            var grab = padre?.GetType().GetMethod("GrabPixels", BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.Instance, null,
                new[] { typeof(RenderTexture), typeof(Rect) }, null);
            Texture2D tex;
            if (grab != null)
            {
                var rt = new RenderTexture(ancho, alto, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
                grab.Invoke(padre, new object[] { rt, new Rect(0, 0, ancho, alto) });
                var antes = RenderTexture.active;
                RenderTexture.active = rt;
                tex = new Texture2D(ancho, alto, TextureFormat.RGB24, false);
                tex.ReadPixels(new Rect(0, 0, ancho, alto), 0, 0);
                var filas = tex.GetPixels32();   // GrabPixels deja la imagen boca abajo
                var derecha = new Color32[filas.Length];
                for (int y = 0; y < alto; y++) Array.Copy(filas, y * ancho, derecha, (alto - 1 - y) * ancho, ancho);
                tex.SetPixels32(derecha);
                tex.Apply();
                RenderTexture.active = antes;
                rt.Release();
            }
            else
            {
                var px = UnityEditorInternal.InternalEditorUtility.ReadScreenPixel(w.position.position, ancho, alto);
                tex = new Texture2D(ancho, alto, TextureFormat.RGB24, false);
                tex.SetPixels(px);
                tex.Apply();
            }
            File.WriteAllBytes(Path.Combine(carpeta, nombre + ".png"), tex.EncodeToPNG());
            UnityEngine.Object.DestroyImmediate(tex);
            hechas.Add(nombre + (grab != null ? "" : " (pantalla)"));
        }
    }
}
