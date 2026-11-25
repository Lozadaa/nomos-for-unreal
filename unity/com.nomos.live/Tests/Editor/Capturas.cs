using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live.Tests
{
    /// <summary>
    /// Capturas de docs/vivo-ui.md con datos de mentira (un servicio falso en 127.0.0.1). Necesita el editor con ventana:
    ///   Unity -projectPath &lt;PruebaVivoUnity&gt; -executeMethod Nomos.Live.Tests.Capturas.Correr -capturas &lt;carpeta&gt;
    /// Lee cada ventana de su propia vista (GUIView.GrabPixels), así que no importa lo que haya encima. Al terminar cierra Unity.
    /// </summary>
    public static class Capturas
    {
        internal static string carpeta;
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
            pasos = Array.IndexOf(args, "-sonido") >= 0 ? GuionSonido() : Array.IndexOf(args, "-asset") >= 0 ? GuionAsset() : Array.IndexOf(args, "-ajuste") >= 0 ? GuionAjuste() : Array.IndexOf(args, "-reglas") >= 0 ? GuionReglas() : Array.IndexOf(args, "-comparacion") >= 0 ? GuionComparacion() : Array.IndexOf(args, "-deshacer") >= 0 ? GuionDeshacer() : Array.IndexOf(args, "-vivo3") >= 0 ? GuionVivo3() : Array.IndexOf(args, "-vivo2") >= 0 ? GuionVivo2() : Array.IndexOf(args, "-conversacion") >= 0 ? GuionConversacion() : Guion();
            EditorApplication.update += Avanzar;
        }

        /// <summary>
        /// De punta a punta contra un servicio real (el de la carpeta del proyecto, con el director en pausa): envía desde la
        /// ventana un texto con símbolos y Markdown, lo vuelve a leer de GET /messages y lo compara; publica una respuesta en
        /// Markdown y captura la ventana. Resultado en el log: «SIMBOLOS …».
        /// </summary>
        public const string TextoSimbolos = "á ñ ¿ « » · … — 😞 **negrita**, _cursiva_, `código`";

        public static void CorrerSimbolos()
        {
            var args = Environment.GetCommandLineArgs();
            int i = Array.IndexOf(args, "-capturas");
            carpeta = i >= 0 && i + 1 < args.Length ? args[i + 1] : Path.Combine(Path.GetTempPath(), "nomos-capturas");
            Directory.CreateDirectory(carpeta);
            pasos = GuionSimbolos();
            EditorApplication.update += Avanzar;
        }

        static IEnumerator GuionSimbolos()
        {
            NomosServicio.RaizPruebas = null;
            NomosServicio.Comprobar();
            for (int k = 0; k < 20 && NomosServicio.Estado != NomosEstado.Listo; k++) yield return 0.5f;
            Debug.Log("SIMBOLOS estado " + NomosServicio.Estado);
            var w = NomosVentana.Abrir();
            w.position = new Rect(80, 80, 480, 720);
            w.Mostrar(0);
            yield return 2f;
            typeof(NomosConversacion).GetMethod("Enviar", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance, null, new[] { typeof(string) }, null)
                .Invoke(w.conversacion, new object[] { TextoSimbolos });
            yield return 3f;
            string leido = null;
            NomosServicio.Get("/messages", (ok, texto) => leido = ok ? texto : "fallo");
            for (int k = 0; k < 20 && leido == null; k++) yield return 0.25f;
            var lista = Json.Parse(leido) as List<object>;
            var m = lista?.LastOrDefault();
            bool igual = Json.Str(m, "text") == TextoSimbolos;
            Debug.Log("SIMBOLOS ida y vuelta " + (igual ? "IGUAL" : "DISTINTO: «" + Json.Str(m, "text") + "»") + " contexto=" + Json.Str(m, "contexto", "null"));
            string respuesta = "Recibido: á ñ ¿ « » · … — 😞\n**Negrita**, _cursiva_ y `GeistMono()`:\n- uno\n- dos\n\nMás en [la guía](https://example.com/guia).";
            bool publicado = false;
            NomosServicio.Post($"/messages/{Json.Str(m, "id")}/reply", new Dictionary<string, object> { { "text", respuesta } }, (ok, _) => publicado = ok);
            yield return 1.5f;
            Debug.Log("SIMBOLOS respuesta publicada " + publicado);
            w.Refrescar();
            yield return 2.5f;
            Capturar(w, "simbolos-punta-a-punta");
            w.Close();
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

        // ---------------- la conversación viva y los componentes ----------------
        const string HiloVivo = @"[
 {""id"":""m1"",""text"":""Pon las cinco cajas en fila con un metro entre cada una"",""createdAt"":""{D30}"",""state"":""respondido"",""from"":null,""reaccion"":""👍"",
  ""replies"":[{""text"":""Hecho: las cinco cajas están en **fila**, a un metro. Antes de seguir, una cosa:"",""at"":""{D29}"",""bloques"":[{""tipo"":""decision"",""id"":""b1"",""decisionId"":""d1""}]}],""links"":[],""avisos"":[]},
 {""id"":""m2"",""text"":""Baja la cámara para que se vea el ring entero"",""createdAt"":""{D3}"",""state"":""leido"",""entregado"":false,""from"":null,""replies"":[],
  ""links"":[{""kind"":""task"",""taskId"":""t2"",""at"":""{D2}""}],""avisos"":[]}]";

        const string ConPregunta = @"[
 {""id"":""m3"",""text"":""Hazme un tetris"",""createdAt"":""{D5}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],
  ""replies"":[{""text"":""Antes de empezar, dime cómo quieres la cámara."",""at"":""{D4}"",""bloques"":[
   {""tipo"":""pregunta"",""id"":""b1"",""pregunta"":""¿Cómo se ve el tablero?"",""opciones"":[
     {""id"":""frente"",""etiqueta"":""De frente"",""detalle"":""Como el clásico, plano"",""recomendada"":true},
     {""id"":""tres-cuartos"",""etiqueta"":""En tres cuartos"",""detalle"":""Se nota que es 3D""},
     {""id"":""cenital"",""etiqueta"":""Desde arriba""}]RESPUESTA},
   {""tipo"":""pasos"",""id"":""b2"",""titulo"":""Lo que voy a hacer"",""pasos"":[{""texto"":""Tablero y piezas"",""estado"":""ahora""},
     {""texto"":""Caída y giro"",""estado"":""pendiente""},{""texto"":""Filas y puntos"",""estado"":""pendiente""}]}]}]}]";

        const string ConTareaObjetoCodigo = @"[
 {""id"":""m4"",""text"":""¿Qué has cambiado de la cámara?"",""createdAt"":""{D6}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],
  ""replies"":[{""text"":""La tarea va por la mitad. He tocado la cámara y este trozo de su script:"",""at"":""{D5}"",""bloques"":[
   {""tipo"":""tarea"",""id"":""b1"",""taskId"":""t2""},
   {""tipo"":""objeto"",""id"":""b2"",""ruta"":""/Caja 1"",""etiqueta"":""Caja 1""},
   {""tipo"":""codigo"",""id"":""b3"",""texto"":""transform.position += Vector3.down * 0.4f;\nCamera.main.fieldOfView = 55;"",""lenguaje"":""csharp""}]}]}]";

        static IEnumerator GuionConversacion()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            for (int c = 1; c <= 3; c++) { var caja = GameObject.CreatePrimitive(PrimitiveType.Cube); caja.name = "Caja " + c; caja.transform.position = new Vector3(c * 2, 0.5f, 0); }
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            NomosVivo.LeerAgentes(Fechas(Agentes));
            Servir("/messages", HiloVivo);
            var w = NomosVentana.Abrir();
            w.Mostrar(0);
            foreach (var tam in Tamanos())
            {
                w.position = new Rect(80, 80, tam.x, tam.y);
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1f;
                // tres toques seguidos del director: un grupo de actividad
                foreach (var (ruta, texto) in new[] { ("/Caja 1", "Muevo la caja 1"), ("/Caja 2", "Muevo la caja 2"), ("/Main Camera", "Bajo la cámara 40 cm") })
                    NomosVivo.Recibir(Json.Parse($@"{{""runId"":""run-director"",""nivel"":""{NomosPaso.Nivel()}"",""texto"":""{texto}"",""mas"":0,""actores"":[{{""ruta"":""{ruta}"",""etiqueta"":""{ruta.Substring(1)}"",""centro"":[0,0,0],""extension"":[0.5,0.5,0.5]}}]}}"));
                yield return 1.5f;
                Capturar(w, $"conversacion-viva-{tam.x}x{tam.y}");
            }
            w.position = new Rect(80, 80, 480, 720);
            // un mensaje entrando: cuatro fotogramas
            Servir("/messages", HiloVivo.TrimEnd(']') + @",
 {""id"":""m9"",""text"":""Y ahora sube un poco la luz"",""createdAt"":""{D0}"",""state"":""recibido"",""from"":null,""replies"":[],""links"":[],""avisos"":[]}]");
            w.Refrescar();
            for (int f = 0; f < 4; f++) { yield return 0.06f; Capturar(w, $"conversacion-entrada-{f + 1}"); }
            // una tarjeta cambiando de estado: cuatro fotogramas
            Servir("/tasks", Tareas.Replace(@"""state"":""implementando"",""priority"":2", @"""state"":""revisando"",""priority"":2"));
            w.Refrescar();
            for (int f = 0; f < 4; f++) { yield return 0.06f; Capturar(w, $"conversacion-cambio-{f + 1}"); }
            Normal();

            // componentes
            foreach (var (nombre, hilo) in new[] {
                ("componentes-pregunta-pasos", ConPregunta.Replace("RESPUESTA", "")),
                ("componentes-tarea-objeto-codigo", ConTareaObjetoCodigo),
                ("componentes-pregunta-contestada", ConPregunta.Replace("RESPUESTA", @",""respuesta"":{""elegidas"":[""tres-cuartos""],""texto"":""En tres cuartos"",""at"":""x""}")) })
            {
                w.Close();
                Servir("/messages", hilo);
                w = NomosVentana.Abrir();
                w.position = new Rect(80, 80, 480, 720);
                w.Mostrar(0);
                yield return 0.5f; w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                Capturar(w, nombre);
            }
            w.Close();
        }

        // ---------------- vivo2: actividad, tarjetas en sus tres estados, aviso sin cerrar, pregunta, prueba ----------------
        const string Vivo2Agentes = @"[{""runId"":""run-director"",""nombre"":""Director"",""color"":""#F5A623"",""rol"":""director"",""taskId"":""director"",""titulo"":"""",""ahora"":""Añadiendo el Tetris 3D a la escena"",""desde"":""{D6}"",""archivos"":[]}]";

        const string Vivo2Tareas = @"[
 {""id"":""t1"",""title"":""Tetris 3D simple"",""state"":""implementando"",""priority"":2,""createdAt"":""1"",""directa"":1,""teEspera"":false,""ahora"":""La lleva Nomos"",""spec"":""Un tetris en 3D."",""acceptance"":[]},
 {""id"":""t2"",""title"":""Cámara cenital"",""state"":""done"",""priority"":1,""createdAt"":""2"",""directa"":1,""teEspera"":false,""ahora"":""La cámara mira el tablero desde arriba"",""spec"":""Cámara."",""acceptance"":[]},
 {""id"":""t3"",""title"":""Sonido de las piezas"",""state"":""implementando"",""priority"":1,""createdAt"":""3"",""directa"":1,""teEspera"":false,""blockedReason"":""falta"",""motivo"":""Falta el archivo de audio de las piezas"",""ahora"":""Parada"",""spec"":""Sonido."",""acceptance"":[]},
 {""id"":""t4"",""title"":""Colores de las piezas"",""state"":""preparada"",""priority"":0,""createdAt"":""4"",""directa"":1,""teEspera"":true,""decisionId"":""d1"",""ahora"":""Espera a que elijas"",""spec"":""Colores."",""acceptance"":[]}]";

        const string Vivo2Hilo = @"[
 {""id"":""m1"",""text"":""Pon la cámara cenital"",""createdAt"":""{D20}"",""state"":""respondido"",""from"":null,""links"":[{""kind"":""task"",""taskId"":""t2"",""at"":""{D19}""}],""avisos"":[],
  ""replies"":[{""text"":""Hecho: la cámara mira el tablero desde arriba."",""at"":""{D17}"",""bloques"":[]}],
  ""actividad"":[{""at"":""{D19}"",""tipo"":""tarea"",""texto"":""Tarea «Cámara cenital» en marcha"",""estado"":""hecho"",""taskId"":""t2""},
   {""at"":""{D18}"",""tipo"":""paso"",""texto"":""Pongo la cámara cenital"",""estado"":""hecho"",""ms"":3100,""cambios"":{""creados"":[],""modificados"":[""Main Camera""],""borrados"":[]}},
   {""at"":""{D17}"",""tipo"":""tarea"",""texto"":""Tarea «Cámara cenital» terminada"",""estado"":""hecho"",""taskId"":""t2""}]},
 {""id"":""m2"",""text"":""Añádele sonido a las piezas"",""createdAt"":""{D12}"",""state"":""respondido"",""from"":null,""links"":[{""kind"":""task"",""taskId"":""t3"",""at"":""{D11}""}],
  ""avisos"":[{""tipo"":""sin_cerrar"",""text"":""Nomos dejó «Sonido de las piezas» sin cerrar."",""at"":""{D9}""}],
  ""replies"":[{""text"":""No encuentro el audio de las piezas: lo dejo parado."",""at"":""{D10}"",""bloques"":[]}],
  ""actividad"":[{""at"":""{D11}"",""tipo"":""tarea"",""texto"":""Tarea «Sonido de las piezas» en marcha"",""estado"":""hecho"",""taskId"":""t3""},
   {""at"":""{D10}"",""tipo"":""paso"",""texto"":""Conecto el audio de las piezas"",""estado"":""error"",""ms"":12,""error"":""editor_cerrado""}]},
 {""id"":""m3"",""text"":""Hazme un tetris 3D"",""createdAt"":""{D7}"",""state"":""leido"",""from"":null,""links"":[{""kind"":""task"",""taskId"":""t1"",""at"":""{D6}""}],""avisos"":[],""replies"":[],
  ""actividad"":[{""at"":""{D6}"",""tipo"":""tarea"",""texto"":""Tarea «Tetris 3D simple» en marcha"",""estado"":""hecho"",""taskId"":""t1""},
   {""at"":""{D5}"",""tipo"":""paso"",""texto"":""Creo el tablero y las piezas"",""estado"":""hecho"",""ms"":4210,""cambios"":{""creados"":[""Tetris3D""],""modificados"":[],""borrados"":[]}},
   {""at"":""{D1}"",""tipo"":""paso"",""texto"":""Añado el Tetris 3D a la escena"",""estado"":""ahora""}]}]";

        const string Vivo2Pregunta = @"[
 {""id"":""m4"",""text"":""¿Lo pruebo ya?"",""createdAt"":""{D3}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],""actividad"":[],
  ""replies"":[{""text"":""Está listo para probar. Antes, una cosa:"",""at"":""{D2}"",""bloques"":[
   {""tipo"":""pregunta"",""id"":""b1"",""pregunta"":""¿Cómo se ve el tablero?"",""opciones"":[
     {""id"":""frente"",""etiqueta"":""De frente"",""detalle"":""Como el clásico"",""recomendada"":true},
     {""id"":""cenital"",""etiqueta"":""Desde arriba"",""detalle"":""La cámara de ahora""}]RESPUESTA},
   {""tipo"":""prueba"",""id"":""b2"",""titulo"":""Tetris 3D listo"",""objetivo"":""Que las piezas caigan, giren y las filas se borren"",""rutaObjeto"":""Tetris3D""}]}]}]";

        static IEnumerator GuionVivo2()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            Servir("/status", "{\"paused\":false,\"teEsperan\":{\"total\":2,\"decisiones\":1,\"aprobaciones\":1,\"preguntas\":0}}");
            Servir("/vivo/agentes", Vivo2Agentes);
            Servir("/tasks", Vivo2Tareas);
            Servir("/messages", Vivo2Hilo);
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            new GameObject("Tetris3D");
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            NomosVivo.LeerAgentes(Fechas(Vivo2Agentes));
            var w = NomosVentana.Abrir();
            w.Mostrar(0);
            foreach (var tam in Tamanos().Reverse())
            {
                w.position = new Rect(80, 80, tam.x, tam.y);
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                Capturar(w, $"vivo2/hilo-actividad-{tam.x}x{tam.y}");
            }
            // el historial desplegado
            w.position = new Rect(80, 80, 480, 720);
            var ver = w.conversacion.Raiz.Query<Button>().ToList().LastOrDefault(b => b.Q<Label>()?.text?.EndsWith("cambios") == true);
            if (ver != null) { using (var e = NavigationSubmitEvent.GetPooled()) { e.target = ver; ver.SendEvent(e); } }
            yield return 0.5f;
            var desplazable = w.conversacion.Raiz.Q<ScrollView>();
            desplazable.scrollOffset = new Vector2(0, float.MaxValue);
            yield return 1f;
            Capturar(w, "vivo2/hilo-historial-480x720");
            // pregunta antes y después, con el bloque prueba
            Servir("/messages", Vivo2Pregunta.Replace("RESPUESTA", ""));
            w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
            Capturar(w, "vivo2/pregunta-antes-480x720");
            Servir("/messages", Vivo2Pregunta.Replace("RESPUESTA", @",""respuesta"":{""elegidas"":[""cenital""],""texto"":""Desde arriba"",""at"":""x""}"));
            w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
            Capturar(w, "vivo2/pregunta-despues-480x720");
            // Tareas con «Te esperan»
            Servir("/messages", Vivo2Hilo);
            foreach (var tam in Tamanos().Reverse())
            {
                w.position = new Rect(80, 80, tam.x, tam.y);
                w.Mostrar(1); w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                Capturar(w, $"vivo2/tareas-te-esperan-{tam.x}x{tam.y}");
            }
            w.Close();
        }

        // ---------------- vivo3: los patrones, en todas las piezas ----------------
        const string Vivo3Componentes = @"[
 {""id"":""m5"",""text"":""Hazme un tetris 3D"",""createdAt"":""{D4}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],""actividad"":[],
  ""replies"":[{""text"":""Antes de empezar, dos cosas:"",""at"":""{D3}"",""bloques"":[
   {""tipo"":""pregunta"",""id"":""b1"",""pregunta"":""¿Cómo se ve el tablero?"",""opciones"":[
     {""id"":""frente"",""etiqueta"":""De frente"",""detalle"":""Como el clásico, plano y fácil de leer"",""recomendada"":true},
     {""id"":""tres"",""etiqueta"":""En tres cuartos"",""detalle"":""Se nota que es 3D; cuesta un poco más ver los huecos""},
     {""id"":""cenital"",""etiqueta"":""Desde arriba""}]},
   {""tipo"":""pregunta"",""id"":""b2"",""pregunta"":""¿Qué le añado?"",""varias"":true,""opciones"":[
     {""id"":""sonido"",""etiqueta"":""Sonido"",""detalle"":""Un golpe distinto por pieza"",""recomendada"":true},
     {""id"":""musica"",""etiqueta"":""Música""},{""id"":""fantasma"",""etiqueta"":""Pieza fantasma"",""detalle"":""Dónde caerá la pieza""}]},
   {""tipo"":""opciones"",""id"":""b3"",""opciones"":[{""id"":""si"",""etiqueta"":""Sí, empieza""},{""id"":""luego"",""etiqueta"":""Luego""}]},
   {""tipo"":""pasos"",""id"":""b4"",""titulo"":""Lo que voy a hacer"",""pasos"":[{""texto"":""Cámara cenital"",""estado"":""hecho"",""taskId"":""t2""},
     {""texto"":""Tablero y piezas"",""estado"":""ahora"",""taskId"":""t1""},{""texto"":""Sonido de las piezas, con un golpe distinto para cada una de las siete"",""estado"":""pendiente"",""taskId"":""t3""},
     {""texto"":""Colores"",""estado"":""pendiente"",""taskId"":""t4""}]}]}]}]";

        static IEnumerator GuionVivo3()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            Servir("/status", "{\"paused\":false,\"teEsperan\":{\"total\":2,\"decisiones\":1,\"aprobaciones\":1,\"preguntas\":0}}");
            Servir("/vivo/agentes", Vivo2Agentes);
            Servir("/tasks", Vivo2Tareas);
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            new GameObject("Tetris3D");
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            NomosVivo.LeerAgentes(Fechas(Vivo2Agentes));
            var w = NomosVentana.Abrir();
            foreach (var tam in Tamanos())
            {
                string t = $"{tam.x}x{tam.y}";
                w.position = new Rect(80, 80, tam.x, tam.y);
                w.Mostrar(0);
                Servir("/messages", Vivo3Componentes);
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                var radio = w.conversacion.Raiz.Query<RadioButton>().ToList().ElementAtOrDefault(1);
                if (radio != null) radio.value = true;   // una elegida, para ver la diferencia con la recomendada
                var casilla = w.conversacion.Raiz.Query<Toggle>().ToList().FirstOrDefault(x => x.parent?.ClassListContains("col-control") == true);
                if (casilla != null) casilla.value = true;
                yield return 0.5f;
                w.conversacion.Raiz.Q<ScrollView>().scrollOffset = Vector2.zero;
                yield return 0.5f;
                Capturar(w, $"vivo3/pregunta-{t}");
                w.conversacion.Raiz.Q<ScrollView>().scrollOffset = new Vector2(0, float.MaxValue);
                yield return 0.8f;
                Capturar(w, $"vivo3/opciones-pasos-{t}");
                Servir("/messages", Vivo2Hilo);
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                var ver = w.conversacion.Raiz.Query<Button>().ToList().LastOrDefault(b => b.Q<Label>()?.text?.EndsWith("cambios") == true);
                if (ver != null) { using (var e = NavigationSubmitEvent.GetPooled()) { e.target = ver; ver.SendEvent(e); } }
                yield return 0.5f;
                w.conversacion.Raiz.Q<ScrollView>().scrollOffset = Vector2.zero;
                yield return 0.8f;
                Capturar(w, $"vivo3/tareas-y-aviso-{t}");
                w.conversacion.Raiz.Q<ScrollView>().scrollOffset = new Vector2(0, float.MaxValue);
                yield return 0.8f;
                Capturar(w, $"vivo3/actividad-historial-{t}");
                w.Mostrar(1); w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                Capturar(w, $"vivo3/lista-tareas-{t}");
                w.Mostrar(2); w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                Capturar(w, $"vivo3/te-esperan-{t}");
            }
            w.Close();
            Servir("/team", Equipo);
            NomosEquipo.Abrir();
            var eq = EditorWindow.GetWindow<NomosEquipo>();
            foreach (var tam in Tamanos())
            {
                eq.position = new Rect(80, 80, tam.x, tam.y);
                yield return 17f;
                Capturar(eq, $"vivo3/equipo-{tam.x}x{tam.y}");
            }
            eq.Close();
        }

        // ---------------- deshacer: la línea viva con «N cambios» y «Deshacer», y un pedido deshecho ----------------
        const string DeshacerHilo = @"[
 {""id"":""m1"",""text"":""Pon un cubo rojo delante de la cámara"",""createdAt"":""{D9}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],
  ""replies"":[{""text"":""Hecho: el cubo rojo está delante de la cámara."",""at"":""{D7}"",""bloques"":[]}],
  ""actividad"":[{""at"":""{D8}"",""tipo"":""paso"",""id"":""p1"",""deshecho"":DESHECHO,""texto"":""Creo el cubo rojo"",""estado"":""hecho"",""ms"":2100,""cambios"":{""creados"":[""Cubo rojo""],""modificados"":[],""borrados"":[],""archivos"":{""creados"":[""Assets/Materiales/Rojo.mat""],""borrados"":[]}}},
   {""at"":""{D7}"",""tipo"":""paso"",""id"":""p2"",""deshecho"":DESHECHO,""texto"":""Lo pongo delante de la cámara"",""estado"":""hecho"",""ms"":900,""cambios"":{""creados"":[],""modificados"":[""Cubo rojo""],""borrados"":[]}}]}]";

        /// <summary>Mide con worldBound que icono, texto, «N cambios» y «Deshacer» comparten centro en la línea viva («ALINEACION …» en el log).</summary>
        static IEnumerator GuionDeshacer()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            Servir("/status", "{\"paused\":false,\"teEsperan\":{\"total\":0,\"decisiones\":0,\"aprobaciones\":0,\"preguntas\":0}}");
            Servir("/vivo/agentes", Vivo2Agentes);
            Servir("/tasks", "[]");
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            new GameObject("Cubo rojo");
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            var w = NomosVentana.Abrir();
            w.Mostrar(0);
            foreach (var tam in Tamanos())
            {
                string t = $"{tam.x}x{tam.y}";
                w.position = new Rect(80, 80, tam.x, tam.y);
                Servir("/messages", DeshacerHilo.Replace("DESHECHO", "false"));
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                var fila = w.conversacion.Raiz.Q(className: "linea-viva");
                if (fila != null)
                {
                    var piezas = new (string, VisualElement)[] { ("icono", fila.Q(className: "icono")), ("texto", fila.Q<Label>()),
                        ("cambios", fila.Query<Button>().ToList().FirstOrDefault(b => b.name != "deshacer")), ("deshacer", fila.Q<Button>("deshacer")) };
                    var centros = piezas.Select(p => (p.Item1, y: p.Item2 == null ? float.NaN : p.Item2.worldBound.center.y)).ToList();
                    float max = centros.Max(c => c.y), min = centros.Min(c => c.y);
                    var lbl = fila.Q<Label>();
                    float cabe = lbl.MeasureTextSize(lbl.text, 0, VisualElement.MeasureMode.Undefined, 0, VisualElement.MeasureMode.Undefined).x;
                    Debug.Log($"RECORTE {t} texto={lbl.worldBound.width:0.#} necesita={cabe:0.#} " + (lbl.worldBound.width + 0.5f >= cabe ? "ENTERO" : "CORTADO"));
                    Debug.Log($"ALINEACION {t} " + string.Join(" ", centros.Select(c => $"{c.Item1}={c.y:0.##}")) + $" diferencia={max - min:0.##} " + (max - min <= 1f ? "OK" : "MAL"));
                }
                else Debug.Log($"ALINEACION {t} sin línea viva");
                Capturar(w, $"deshacer/linea-viva-{t}");
                Servir("/messages", DeshacerHilo.Replace("DESHECHO", "true"));
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                var ver = w.conversacion.Raiz.Query<Button>().ToList().LastOrDefault(b => b.Q<Label>()?.text?.EndsWith("cambios") == true);
                if (ver != null && w.conversacion.Raiz.Q(className: "historial") == null) { using (var e = NavigationSubmitEvent.GetPooled()) { e.target = ver; ver.SendEvent(e); } }
                yield return 0.8f;
                var filas = w.conversacion.Raiz.Query(className: "linea-viva").ToList().Concat(w.conversacion.Raiz.Query(className: "paso-historial").ToList().Select(x => x.Q(className: "fila"))).ToList();
                foreach (var f in filas)
                {
                    var ic = f.Q(className: "icono"); var tx = f.Q<Label>();
                    float d = Mathf.Abs(ic.worldBound.center.y - tx.worldBound.center.y);
                    Debug.Log($"ALINEACION deshecho {t} icono={ic.worldBound.width:0.#}px «{tx.text}» diferencia={d:0.##} " + (d <= 1f ? "OK" : "MAL"));
                }
                Capturar(w, $"deshacer/deshecho-{t}");
            }
            w.Close();
        }

        // ---------------- reglas: el bloque que propone guardar una corrección y la sección «Reglas» de Equipo ----------------
        const string ReglasHilo = @"[
 {""id"":""m6"",""text"":""Más pequeño el texto de abajo"",""createdAt"":""{D9}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],""actividad"":[],
  ""replies"":[{""text"":""Hecho: el texto del pie baja a 12 px."",""at"":""{D8}"",""bloques"":[]}]},
 {""id"":""m7"",""text"":""Otra vez: el texto de abajo, más pequeño"",""createdAt"":""{D3}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],""actividad"":[],
  ""replies"":[{""text"":""Esto me lo has corregido dos veces. ¿Lo guardo como regla del proyecto?"",""at"":""{D2}"",""bloques"":[
   {""tipo"":""regla"",""id"":""regla-r1"",""reglaId"":""r1"",""texto"":""Los textos del pie, más pequeños que el cuerpo"",""estado"":""ESTADO"",""cita"":""Otra vez: el texto de abajo, más pequeño""}]}]}]";

        const string ReglasActivas = @"{""activas"":[
 {""id"":""r1"",""texto"":""Los textos del pie, más pequeños que el cuerpo"",""veces"":2,""cita"":""Otra vez: el texto de abajo, más pequeño""},
 {""id"":""r2"",""texto"":""Los enemigos nunca usan el rojo del jugador"",""veces"":2,""cita"":""ese rojo es del jugador""}],""propuestas"":[]}";

        /// <summary>`-reglas`: el bloque `regla` en sus tres estados y la sección «Reglas» de Equipo, a 480×720.</summary>
        static IEnumerator GuionReglas()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            Servir("/vivo/agentes", Vivo2Agentes);
            Servir("/tasks", Vivo2Tareas);
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            NomosVivo.LeerAgentes(Fechas(Vivo2Agentes));
            Directory.CreateDirectory(Path.Combine(carpeta, "reglas"));
            var w = NomosVentana.Abrir();
            w.position = new Rect(80, 80, 480, 720);
            w.Mostrar(0);
            foreach (var estado in new[] { "propuesta", "activa", "rechazada" })
            {
                Servir("/messages", ReglasHilo.Replace("ESTADO", estado));
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                w.conversacion.Raiz.Q<ScrollView>().scrollOffset = new Vector2(0, float.MaxValue);
                yield return 0.8f;
                Capturar(w, $"reglas/bloque-{estado}-480x720");
                var bloque = w.conversacion.Raiz.Q(className: "bloque-regla");
                if (bloque != null)
                {
                    var ic = bloque.Q(className: "col-control").Q(className: "icono");
                    var et = bloque.Q(className: "col-texto").Q<Label>(className: "t-etiqueta");
                    // primera línea: el centro del icono contra el centro de la primera línea de 20 px de la etiqueta
                    float d = Mathf.Abs(ic.worldBound.center.y - (et.worldBound.y + 10));
                    var botones = bloque.Query<Button>().ToList();
                    string b = botones.Count == 2 ? $" botones={Mathf.Abs(botones[0].worldBound.center.y - botones[1].worldBound.center.y):0.##} alto={botones[0].worldBound.height:0.#}/{botones[1].worldBound.height:0.#}" : "";
                    var cont = bloque.Q(className: "contestada");
                    string c = cont != null ? $" contestada icono/texto={Mathf.Abs(cont.Q(className: "icono") is VisualElement ci ? ci.worldBound.center.y - cont.Q<Label>().worldBound.center.y : 0):0.##}" : "";
                    Debug.Log($"ALINEACION regla {estado} icono/primera-línea={d:0.##}{b}{c}");
                }
            }
            w.Close();
            Servir("/team", Equipo);
            Servir("/reglas", ReglasActivas);
            NomosEquipo.Abrir();
            var eq = EditorWindow.GetWindow<NomosEquipo>();
            eq.position = new Rect(80, 80, 480, 720);
            yield return 17f;   // Equipo refresca cada 15 s
            Capturar(eq, "reglas/equipo-480x720");
            foreach (var fila in eq.rootVisualElement.Query(className: "regla").ToList())
            {
                var ic = fila.Q(className: "icono");
                var tx = fila.Q<Label>();
                Debug.Log(ic == null || tx == null ? $"ALINEACION equipo {fila.name} sin icono o texto"
                    : $"ALINEACION equipo {fila.name} icono/texto={Mathf.Abs(ic.worldBound.center.y - (tx.worldBound.y + 10)):0.##} (centro de la primera línea)");
            }
            eq.Close();
        }

        // ---------------- ajuste: valores que la persona mueve en vivo ----------------
        const string AjusteHilo = @"[
 {""id"":""m8"",""text"":""Abre un poco la cámara y dale un tono cálido a la luz"",""createdAt"":""{D3}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],""actividad"":[],
  ""replies"":[{""text"":""Hecho. Muévelo hasta que te guste:"",""at"":""{D2}"",""bloques"":[
   {""tipo"":""ajuste"",""id"":""fov"",""rutaObjeto"":""/Main Camera"",""parametro"":""camara.campo"",""etiqueta"":""Campo de visión"",""min"":30,""max"":90,""paso"":1,""unidad"":""°""},
   {""tipo"":""ajuste"",""id"":""luz"",""rutaObjeto"":""/Directional Light"",""parametro"":""luz.intensidad"",""etiqueta"":""Intensidad de la luz"",""min"":0,""max"":3,""paso"":0.1},
   {""tipo"":""ajuste"",""id"":""color"",""rutaObjeto"":""/Directional Light"",""parametro"":""luz.color"",""etiqueta"":""Color de la luz""},
   {""tipo"":""ajuste"",""id"":""vel"",""rutaObjeto"":""/Jugador"",""parametro"":""prop:Jugador.velocidad"",""etiqueta"":""Velocidad"",""min"":1,""max"":10}]}]}]";

        /// <summary>`-ajuste`: el bloque con número, color y uno apagado (objeto que no está), antes y después de mover.</summary>
        static IEnumerator GuionAjuste()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            Servir("/vivo/agentes", Vivo2Agentes);
            Servir("/tasks", Vivo2Tareas);
            Servir("/messages", AjusteHilo);
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            NomosVivo.LeerAgentes(Fechas(Vivo2Agentes));
            Directory.CreateDirectory(Path.Combine(carpeta, "ajuste"));
            var w = NomosVentana.Abrir();
            w.Mostrar(0);
            foreach (var tam in Tamanos())
            {
                w.position = new Rect(80, 80, tam.x, tam.y);
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                w.conversacion.Raiz.Q<ScrollView>().scrollOffset = new Vector2(0, float.MaxValue);
                yield return 0.8f;
                Capturar(w, $"ajuste/antes-{tam.x}x{tam.y}");
                foreach (var tarjeta in w.conversacion.Raiz.Query(className: "bloque-ajuste").ToList())
                {
                    var cabeza = tarjeta.Q(className: "cabeza-ajuste");
                    var etiqueta = cabeza?.Q<Label>(className: "t-etiqueta");
                    var cifra = cabeza?.Q<Label>(className: "cifra-ajuste");
                    var control = tarjeta.Q(className: "control-ajuste");
                    string linea = etiqueta != null && cifra != null ? $"etiqueta/cifra={Mathf.Abs(etiqueta.worldBound.center.y - cifra.worldBound.center.y):0.##}" : "sin cifra";
                    float hueco = control == null ? float.NaN : (tarjeta.worldBound.width - tarjeta.resolvedStyle.paddingLeft - tarjeta.resolvedStyle.paddingRight - tarjeta.resolvedStyle.borderLeftWidth - tarjeta.resolvedStyle.borderRightWidth) - control.worldBound.width;
                    Debug.Log($"ALINEACION ajuste {tam.x}x{tam.y} «{etiqueta?.text}» {linea} control={control?.worldBound.width:0.#}px falta={hueco:0.#}px " + (Mathf.Abs(hueco) <= 1 ? "TODO EL ANCHO" : "NO LLENA"));
                }
                var fov = w.conversacion.Raiz.Query<Slider>().ToList().FirstOrDefault();
                if (fov != null) fov.value = 52;
                yield return 0.06f;
                Capturar(w, $"ajuste/realce-{tam.x}x{tam.y}");
                yield return 0.5f;
                Capturar(w, $"ajuste/despues-{tam.x}x{tam.y}");
                Undo.PerformUndo();
            }
            w.Close();
        }

        // ---------------- asset: lo que Nomos propone de la Asset Store, en sus tres estados ----------------
        const string AssetHilo = @"[
 {""id"":""m9"",""text"":""Que el golpe se sienta más"",""createdAt"":""{D3}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],""actividad"":[],
  ""replies"":[{""text"":""Esto lo resuelve un asset sin programarlo:"",""at"":""{D2}"",""bloques"":[
   {""tipo"":""asset"",""id"":""a1"",""nombre"":""Feel"",""autor"":""More Mountains"",""url"":""https://assetstore.unity.com/packages/tools/particles-effects/feel-183370"",
    ""motivo"":""Temblor de cámara, rebote y congelar un instante al golpear, en un solo componente"",ESTADO}]}]}]";

        /// <summary>`-asset`: el bloque `asset` sin descargar, descargado y ya importado, a 480×720 y 960×1080.</summary>
        static IEnumerator GuionAsset()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            Servir("/vivo/agentes", Vivo2Agentes);
            Servir("/tasks", Vivo2Tareas);
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            NomosVivo.LeerAgentes(Fechas(Vivo2Agentes));
            Directory.CreateDirectory(Path.Combine(carpeta, "asset"));
            var w = NomosVentana.Abrir();
            w.Mostrar(0);
            var estados = new[] {
                ("tienda", @"""descargado"":false,""importado"":false"),
                ("importar", @"""descargado"":true,""importado"":false,""ruta"":""C:/cache/Feel.unitypackage"""),
                ("ya-esta", @"""descargado"":true,""importado"":true,""ruta"":""C:/cache/Feel.unitypackage""") };
            foreach (var tam in Tamanos())
                foreach (var (nombre, estado) in estados)
                {
                    w.position = new Rect(80, 80, tam.x, tam.y);
                    Servir("/messages", AssetHilo.Replace("ESTADO", estado));
                    w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                    w.conversacion.Raiz.Q<ScrollView>().scrollOffset = new Vector2(0, float.MaxValue);
                    yield return 0.8f;
                    Capturar(w, $"asset/{nombre}-{tam.x}x{tam.y}");
                    var bloque = w.conversacion.Raiz.Q(className: "bloque-asset");
                    if (bloque != null)
                    {
                        var ic = bloque.Q(className: "col-control").Q(className: "icono");
                        var et = bloque.Q(className: "cabeza-opcion").Q<Label>();
                        var autor = bloque.Q(className: "cabeza-opcion").Query<Label>().ToList().ElementAtOrDefault(1);
                        var hecha = bloque.Q(className: "contestada");
                        string extra = autor != null ? $" etiqueta/autor={Mathf.Abs(et.worldBound.center.y - autor.worldBound.center.y):0.##}" : "";
                        if (hecha != null) extra += $" contestada icono/texto={Mathf.Abs(hecha.Q(className: "icono").worldBound.center.y - hecha.Q<Label>().worldBound.center.y):0.##}";
                        var boton = bloque.Q<Button>();
                        if (boton != null && boton.Q(className: "icono") is VisualElement bi) extra += $" botón icono/texto={Mathf.Abs(bi.worldBound.center.y - boton.Q<Label>().worldBound.center.y):0.##}";
                        Debug.Log($"ALINEACION asset {nombre} {tam.x}x{tam.y} icono/primera-línea={Mathf.Abs(ic.worldBound.center.y - (et.worldBound.y + 10)):0.##}{extra}");
                    }
                }
            w.Close();
        }

        /// <summary>`-sonido`: la cabecera con el botón de los avisos en sus dos estados; mide su centro y su alto contra «Pausar».</summary>
        static IEnumerator GuionSonido()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            Servir("/vivo/agentes", Vivo2Agentes);
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            Directory.CreateDirectory(Path.Combine(carpeta, "sonido"));
            bool antes = NomosSonidos.Activos;
            var w = NomosVentana.Abrir();
            w.Mostrar(0);
            foreach (var tam in Tamanos())
                foreach (var activos in new[] { true, false })
                {
                    NomosSonidos.Activos = activos;
                    w.Close();
                    w = NomosVentana.Abrir();   // la cabecera se pinta con la preferencia guardada
                    w.position = new Rect(80, 80, tam.x, tam.y);
                    w.Mostrar(0); w.Refrescar(); yield return 1.5f;
                    var sonido = w.rootVisualElement.Q<Button>("sonido");
                    var pausa = w.rootVisualElement.Q(className: "cabecera-fila").Query<Button>().ToList().FirstOrDefault(b => b.Q<Label>()?.text == "Pausar a Nomos");
                    if (sonido != null && pausa != null)
                        Debug.Log($"ALINEACION sonido {tam.x}x{tam.y} {(activos ? "activos" : "silenciados")} centro={Mathf.Abs(sonido.worldBound.center.y - pausa.worldBound.center.y):0.##} alto={sonido.worldBound.height:0.#}/{pausa.worldBound.height:0.#} tooltip=«{sonido.tooltip}»");
                    else Debug.Log($"ALINEACION sonido {tam.x}x{tam.y} sin botón (sonido={sonido != null}, pausa={pausa != null})");
                    Capturar(w, $"sonido/cabecera-{(activos ? "activos" : "silenciados")}-{tam.x}x{tam.y}");
                }
            NomosSonidos.Activos = antes;
            w.Close();
        }

        static IEnumerable<Vector2Int> Tamanos() => new[] { new Vector2Int(480, 720), new Vector2Int(960, 1080) };

        // ---------------- comparacion: antes y después con dos renders de verdad de una escena de prueba ----------------
        const string ComparacionHilo = @"[
 {""id"":""m1"",""text"":""Pon un cubo rojo delante de la cámara"",""createdAt"":""{D9}"",""state"":""respondido"",""from"":null,""links"":[],""avisos"":[],
  ""replies"":[{""text"":""Hecho: el cubo rojo está delante de la cámara."",""at"":""{D7}"",""bloques"":[
   {""tipo"":""comparacion"",""id"":""c1"",""titulo"":""El cubo, delante de la cámara"",""antes"":{""ruta"":""Library/NomosVivo/capturas/muestra-antes.png""},""despues"":{""ruta"":""Library/NomosVivo/capturas/muestra-despues.png"",""pie"":""Más cerca y más grande""}}]}],
  ""actividad"":[{""at"":""{D8}"",""tipo"":""paso"",""id"":""p1"",""deshecho"":false,""texto"":""Pongo el cubo delante de la cámara"",""estado"":""hecho"",""ms"":2100,
   ""cambios"":{""creados"":[],""modificados"":[""Cubo rojo""],""borrados"":[]},""capturas"":{""antes"":""Library/NomosVivo/capturas/muestra-antes.png"",""despues"":""Library/NomosVivo/capturas/muestra-despues.png""}},
   {""at"":""{D7}"",""tipo"":""paso"",""id"":""p2"",""deshecho"":false,""texto"":""Le pongo el material rojo"",""estado"":""hecho"",""ms"":800,""cambios"":{""creados"":[],""modificados"":[""Cubo rojo""],""borrados"":[]}}]}]";

        /// <summary>
        /// Una escena de prueba renderizada dos veces con NomosCapturaPaso (el cubo lejos y luego cerca): son las muestras de
        /// Tests/Editor/Datos (salen también en «comparacion/»). Mide la caja (16:9) y el botón del historial («COMPARACION …»).
        /// </summary>
        static IEnumerator GuionComparacion()
        {
            var raiz = Path.Combine(Path.GetTempPath(), "nomos-capturas-raiz");
            if (Directory.Exists(raiz)) Directory.Delete(raiz, true);
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            Directory.CreateDirectory(Path.Combine(carpeta, "comparacion"));

            // la escena de muestra: suelo, luz, cámara y un cubo rojo que se acerca
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var camara = new GameObject("Main Camera", typeof(Camera)) { tag = "MainCamera" }.GetComponent<Camera>();
            camara.clearFlags = CameraClearFlags.SolidColor;
            camara.backgroundColor = new Color(0.07f, 0.08f, 0.1f);
            camara.transform.position = new Vector3(0, 2.2f, -6);
            camara.transform.rotation = Quaternion.Euler(16, 0, 0);
            var luz = new GameObject("Luz", typeof(Light)).GetComponent<Light>();
            luz.type = LightType.Directional;
            luz.intensity = 1.3f;
            luz.transform.rotation = Quaternion.Euler(45, -35, 0);
            var suelo = GameObject.CreatePrimitive(PrimitiveType.Plane);
            suelo.transform.localScale = new Vector3(3, 1, 3);
            suelo.GetComponent<Renderer>().sharedMaterial = new Material(Shader.Find("Standard")) { color = new Color(0.1f, 0.11f, 0.13f) };
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = new Color(0.18f, 0.19f, 0.24f);
            var poste = GameObject.CreatePrimitive(PrimitiveType.Cylinder);   // una referencia que no se mueve
            poste.transform.position = new Vector3(-2.2f, 1, 1.5f);
            poste.GetComponent<Renderer>().sharedMaterial = new Material(Shader.Find("Standard")) { color = new Color(0.55f, 0.57f, 0.62f) };
            var cubo = GameObject.CreatePrimitive(PrimitiveType.Cube);
            cubo.name = "Cubo rojo";
            cubo.GetComponent<Renderer>().sharedMaterial = new Material(Shader.Find("Standard")) { color = new Color(0.85f, 0.16f, 0.14f) };
            cubo.transform.position = new Vector3(-0.8f, 0.5f, 4);
            cubo.transform.rotation = Quaternion.Euler(0, 25, 0);
            yield return 0.5f;
            string antes = NomosCapturaPaso.Tomar("muestra", "antes");
            cubo.transform.position = new Vector3(1.3f, 0.75f, -1f);
            cubo.transform.localScale = Vector3.one * 1.5f;
            yield return 0.5f;
            string despues = NomosCapturaPaso.Tomar("muestra", "despues");
            string proyecto = Path.GetDirectoryName(Application.dataPath);
            Directory.CreateDirectory(Path.Combine(raiz, "Library", "NomosVivo", "capturas"));
            foreach (var (ruta, nombre) in new[] { (antes, "muestra-antes.png"), (despues, "muestra-despues.png") })
            {
                File.Copy(Path.Combine(proyecto, ruta), Path.Combine(raiz, "Library", "NomosVivo", "capturas", nombre), true);
                File.Copy(Path.Combine(proyecto, ruta), Path.Combine(carpeta, "comparacion", nombre), true);
            }

            falso = new ServicioFalso();
            falso.Retrasos["/vivo/toques"] = 20000;
            Normal();
            Servir("/status", "{\"paused\":false,\"teEsperan\":{\"total\":0,\"decisiones\":0,\"aprobaciones\":0,\"preguntas\":0}}");
            Servir("/vivo/agentes", Vivo2Agentes);
            Servir("/tasks", "[]");
            Servir("/messages", ComparacionHilo);
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{falso.Puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
            NomosServicio.RaizPruebas = raiz;
            NomosServicio.FijarParaCapturas(NomosEstado.Listo);
            var w = NomosVentana.Abrir();
            w.Mostrar(0);
            foreach (var tam in Tamanos())
            {
                string t = $"{tam.x}x{tam.y}";
                w.position = new Rect(80, 80, tam.x, tam.y);
                w.Refrescar(); yield return 1f; w.Refrescar(); yield return 1.5f;
                var caja = w.conversacion.Raiz.Q(className: "comparacion-caja");
                if (caja != null) Debug.Log($"COMPARACION {t} caja={caja.worldBound.width:0.#}x{caja.worldBound.height:0.#} proporcion={caja.worldBound.height / Mathf.Max(1, caja.worldBound.width):0.###} (16:9 = 0,5625)");
                else Debug.Log($"COMPARACION {t} sin caja");
                Capturar(w, $"comparacion/bloque-{t}");
                var ver = w.conversacion.Raiz.Query<Button>().ToList().LastOrDefault(b => b.Q<Label>()?.text?.EndsWith("cambios") == true);
                if (ver != null) { using (var e = NavigationSubmitEvent.GetPooled()) { e.target = ver; ver.SendEvent(e); } }
                yield return 0.8f;
                var imagenes = w.conversacion.Raiz.Q<Button>(className: "boton-capturas");
                if (imagenes != null)
                {
                    float d = Mathf.Abs(imagenes.worldBound.center.y - imagenes.parent.Q<Label>().worldBound.center.y);
                    Debug.Log($"ALINEACION historial {t} images/texto diferencia={d:0.##} " + (d <= 1f ? "OK" : "MAL"));
                    using (var e = NavigationSubmitEvent.GetPooled()) { e.target = imagenes; imagenes.SendEvent(e); }
                }
                else Debug.Log($"ALINEACION historial {t} sin botón images");
                yield return 0.8f;
                w.conversacion.Raiz.Q<ScrollView>().scrollOffset = new Vector2(0, float.MaxValue);
                yield return 0.8f;
                Capturar(w, $"comparacion/historial-{t}");
                ver = w.conversacion.Raiz.Query<Button>().ToList().LastOrDefault(b => b.Q<Label>()?.text?.EndsWith("cambios") == true);
                if (ver != null) { using (var e = NavigationSubmitEvent.GetPooled()) { e.target = ver; ver.SendEvent(e); } }
                yield return 0.5f;
            }
            w.Close();
        }


        // ---------------- leer los píxeles de una ventana ----------------
        internal static void Capturar(EditorWindow w, string nombre)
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
