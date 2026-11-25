using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Nomos.Live
{
    public class ActorTocado
    {
        public string ruta, etiqueta;
        public Vector3 centro, extension;
    }

    public class Toque
    {
        public string runId, nivel, texto;
        public List<ActorTocado> actores = new List<ActorTocado>();
        public int mas;
    }

    public class Agente
    {
        public string runId, nombre = "Agente", rol = "", taskId = "", titulo = "", ahora = "";
        public Color color = Color.gray;
        public DateTime? desde;
        public List<string> archivos = new List<string>();
        public Toque ultimo;
        /// <summary>El toque tal como llegó del servicio: se guarda en SessionState para sobrevivir a la recarga de scripts.</summary>
        public object crudo;
        public double toqueEn = double.NegativeInfinity;
        public Vector3? anterior;   // centro del toque anterior, para el viaje del cursor
        public double viajeEn;
    }

    /// <summary>
    /// Los agentes vivos y su último toque. Pide GET /vivo/agentes cada 5 s y encadena la petición larga de toques
    /// (`GET /vivo/toques?desde=&lt;n&gt;&amp;espera=25`). Proceso de C#, sin IA detrás. Tras una recarga sigue desde el `n` de SessionState.
    /// </summary>
    [InitializeOnLoad]
    public static class NomosVivo
    {
        public const double Apagado = 8, CadaAgentes = 5;
        const string KDesde = "nomos.vivo.desde";
        /// <summary>Reloj en segundos (las pruebas lo adelantan).</summary>
        public static Func<double> Reloj = () => EditorApplication.timeSinceStartup;
        public static readonly Dictionary<string, Agente> Agentes = new Dictionary<string, Agente>();
        public static event Action Cambio;
        /// <summary>Cada toque que llega (la conversación lo enseña como línea de actividad mientras está abierta).</summary>
        public static event Action<Agente, Toque> NuevoToque;
        static double proximoAgentes, proximoToques;
        static bool esperando;

        static NomosVivo()
        {
            if (!NomosServicio.EsEditorDePersona) return;
            Restaurar();
            EditorApplication.update += Tick;
        }

        // ---- el último toque sobrevive a la recarga de scripts ----
        // Por qué Richard no veía cursores (PowerAndChaos, 2026-11-25): cada paso de Unity termina borrando su script
        // (Assets/Editor/NomosPasos/Paso_<id>.cs), eso recompila y recarga el dominio, y la recarga vaciaba `Agentes`:
        // el cursor y las cajas desaparecían uno o dos segundos después del toque, a menudo antes de llegar a pintarse.
        const string KUltimos = "nomos.vivo.ultimos";
        /// <summary>Un toque más viejo que esto no se restaura tras una recarga.</summary>
        public const double Recuerdo = 60;

        static void Guardar()
        {
            var lista = Agentes.Values.Where(a => a.crudo != null && Reloj() - a.toqueEn < Recuerdo).Select(a => (object)new Dictionary<string, object>
            {
                { "runId", a.runId }, { "nombre", a.nombre }, { "rol", a.rol }, { "taskId", a.taskId }, { "titulo", a.titulo }, { "ahora", a.ahora },
                { "color", "#" + ColorUtility.ToHtmlStringRGB(a.color) }, { "en", a.toqueEn }, { "toque", a.crudo },
            }).ToList();
            SessionState.SetString(KUltimos, Json.Write(lista));
        }

        /// <summary>Tras una recarga: los agentes con un toque reciente vuelven con él, y sus «unos segundos» empiezan de nuevo
        /// (la recarga tarda varios segundos en los que el editor no pinta).</summary>
        internal static void Restaurar()
        {
            List<object> lista;
            try { lista = Json.Parse(SessionState.GetString(KUltimos, "[]")) as List<object>; }
            catch (FormatException) { return; }
            foreach (var g in lista ?? new List<object>())
            {
                string runId = Json.Str(g, "runId");
                if (runId.Length == 0 || Reloj() - Json.Num(g, "en") > Recuerdo || Agentes.ContainsKey(runId)) continue;
                var ag = new Agente { runId = runId, nombre = Json.Str(g, "nombre", "Agente"), rol = Json.Str(g, "rol"), taskId = Json.Str(g, "taskId"),
                    titulo = Json.Str(g, "titulo"), ahora = Json.Str(g, "ahora") };
                if (ColorUtility.TryParseHtmlString(Json.Str(g, "color"), out var c)) ag.color = c;
                Agentes[runId] = ag;
                Aplicar(ag, Json.De(g, "toque"));
                ag.anterior = null;
            }
        }

        static void Tick()
        {
            if (NomosServicio.Estado != NomosEstado.Listo) return;
            double ahora = EditorApplication.timeSinceStartup;
            if (ahora >= proximoAgentes)
            {
                proximoAgentes = ahora + CadaAgentes;
                NomosServicio.Get("/vivo/agentes", (ok, texto) => { if (ok) LeerAgentes(texto); });
            }
            if (!esperando && ahora >= proximoToques) PedirToques();
        }

        static void PedirToques()
        {
            esperando = true;
            int desde = SessionState.GetInt(KDesde, 0);
            NomosServicio.Get($"/vivo/toques?desde={desde}&espera=25", (ok, texto) =>
            {
                esperando = false;
                if (!ok) { proximoToques = EditorApplication.timeSinceStartup + 5; return; }
                try
                {
                    var datos = Json.Parse(texto);
                    SessionState.SetInt(KDesde, (int)Json.Num(datos, "n", desde));
                    foreach (var t in Json.Lista(Json.De(datos, "toques"))) Recibir(t);
                }
                catch (FormatException) { proximoToques = EditorApplication.timeSinceStartup + 5; }
            }, 35);
        }

        public static void LeerAgentes(string json)
        {
            List<object> lista;
            try { lista = Json.Parse(json) as List<object>; }
            catch (FormatException) { return; }
            if (lista == null) return;
            var vivos = new HashSet<string>();
            foreach (var a in lista)
            {
                string runId = Json.Str(a, "runId");
                if (runId.Length == 0) continue;
                vivos.Add(runId);
                if (!Agentes.TryGetValue(runId, out var ag)) Agentes[runId] = ag = new Agente { runId = runId };
                ag.nombre = Json.Str(a, "nombre", ag.nombre);
                ag.rol = Json.Str(a, "rol");
                ag.taskId = Json.Str(a, "taskId");
                ag.titulo = Json.Str(a, "titulo");
                ag.ahora = Json.Str(a, "ahora");
                ag.desde = NomosUI.Fecha(Json.Str(a, "desde"));
                ag.archivos = Json.Lista(Json.De(a, "archivos")).OfType<string>().ToList();
                if (ColorUtility.TryParseHtmlString(Json.Str(a, "color"), out var c)) ag.color = c;
            }
            foreach (var id in Agentes.Keys.Where(id => !vivos.Contains(id) && !Activo(Agentes[id])).ToList()) Agentes.Remove(id);
            Guardar();
            Cambio?.Invoke();
        }

        /// <summary>Un toque del servicio (ya leído de JSON). Un runId desconocido pide la lista de agentes enseguida.</summary>
        public static void Recibir(object t)
        {
            string runId = Json.Str(t, "runId");
            if (runId.Length == 0) return;
            if (!Agentes.TryGetValue(runId, out var ag))
            {
                Agentes[runId] = ag = new Agente { runId = runId };
                proximoAgentes = 0;
            }
            var toque = Aplicar(ag, t);
            Guardar();
            Cambio?.Invoke();
            NuevoToque?.Invoke(ag, toque);
        }

        static Toque Aplicar(Agente ag, object t)
        {
            var toque = new Toque
            {
                runId = Json.Str(t, "runId"), nivel = Json.Str(t, "nivel"), texto = Json.Str(t, "texto"), mas = (int)Json.Num(t, "mas"),
                actores = Json.Lista(Json.De(t, "actores")).Select(a => new ActorTocado
                {
                    ruta = Json.Str(a, "ruta"), etiqueta = Json.Str(a, "etiqueta"),
                    centro = Vec(Json.De(a, "centro")), extension = Vec(Json.De(a, "extension")),
                }).ToList(),
            };
            ag.anterior = ag.ultimo != null && Activo(ag) ? Centro(ag) : (Vector3?)null;
            ag.ultimo = toque;
            ag.crudo = t;
            ag.toqueEn = ag.viajeEn = Reloj();
            return toque;
        }

        static Vector3 Vec(object o)
        {
            var l = Json.Lista(o);
            return l.Count == 3 ? new Vector3((float)(double)l[0], (float)(double)l[1], (float)(double)l[2]) : Vector3.zero;
        }

        public static bool Activo(Agente a) => a.ultimo != null && Reloj() - a.toqueEn < Apagado;

        /// <summary>El nombre de la escena de su último toque si no es la abierta; null si es la abierta o no hay toque.</summary>
        public static string EnOtraEscena(Agente a) =>
            a.ultimo == null || a.ultimo.nivel == NomosPaso.Nivel() ? null : Path.GetFileNameWithoutExtension(a.ultimo.nivel);

        /// <summary>Los objetos de su último toque que existen en la escena abierta.</summary>
        public static List<GameObject> Objetos(Agente a) =>
            a.ultimo == null || EnOtraEscena(a) != null ? new List<GameObject>() : a.ultimo.actores.Select(x => Buscar(x.ruta)).Where(g => g != null).ToList();

        /// <summary>Las cajas que se dibujan ahora: vacías pasados 8 s del último toque o si el toque es de otra escena.</summary>
        public static List<Bounds> Cajas(Agente a) => Activo(a) ? Objetos(a).Select(NomosPaso.Caja).ToList() : new List<Bounds>();

        /// <summary>Dónde apunta el cursor: el centro del último objeto tocado que existe (o el del toque).</summary>
        public static Vector3 Centro(Agente a)
        {
            var objetos = Objetos(a);
            if (objetos.Count > 0) return NomosPaso.Caja(objetos[objetos.Count - 1]).center;
            return a.ultimo?.actores.LastOrDefault()?.centro ?? Vector3.zero;
        }

        public static GameObject Buscar(string ruta)
        {
            var partes = (ruta ?? "").Trim('/').Split('/');
            if (partes.Length == 0 || partes[0].Length == 0) return null;
            var escena = SceneManager.GetActiveScene();
            if (!escena.IsValid()) return null;
            foreach (var raiz in escena.GetRootGameObjects())
            {
                if (raiz.name != partes[0]) continue;
                var t = raiz.transform;
                for (int i = 1; i < partes.Length && t != null; i++)
                    t = Enumerable.Range(0, t.childCount).Select(t.GetChild).FirstOrDefault(h => h.name == partes[i]);
                if (t != null) return t.gameObject;
            }
            return null;
        }

        /// <summary>El texto de su ficha: «Nombre · rol», y «en &lt;escena&gt;» si su último toque es de otra.</summary>
        public static string TextoFicha(Agente a)
        {
            var texto = a.nombre + RolVisible(a);
            var otra = EnOtraEscena(a);
            return otra != null ? $"{texto} · en {otra}" : texto;
        }

        /// <summary>« · rol», o nada si no hay rol o dice lo mismo que el nombre («Director · director»).</summary>
        public static string RolVisible(Agente a) =>
            a.rol.Length == 0 || string.Equals(a.rol, a.nombre, StringComparison.CurrentCultureIgnoreCase) ? "" : " · " + a.rol.ToLowerInvariant();

        public static string Tooltip(Agente a)
        {
            var lineas = new List<string>();
            lineas.Add(a.titulo.Length > 0 ? a.titulo : a.nombre);
            if (a.ahora.Length > 0) lineas.Add(a.ahora);
            if (a.desde.HasValue) lineas.Add("Lleva " + NomosUI.Duracion(DateTime.UtcNow - a.desde.Value));
            if (a.ultimo != null && a.ultimo.actores.Count > 0)
            {
                int resto = a.ultimo.actores.Count - 5 + a.ultimo.mas;
                lineas.Add("Toca: " + string.Join(", ", a.ultimo.actores.Take(5).Select(x => x.etiqueta)) + (resto > 0 ? $" y {resto} más" : ""));
            }
            if (a.archivos.Count > 0)
            {
                int resto = a.archivos.Count - 5;
                lineas.Add("Reserva: " + string.Join(", ", a.archivos.Take(5).Select(Path.GetFileName)) + (resto > 0 ? $" y {resto} más" : ""));
            }
            lineas.Add("Clic: ir a lo que toca. Clic derecho: más.");
            return string.Join("\n", lineas);
        }

        /// <summary>La vista de escena encuadra la caja de su último toque.</summary>
        public static void Enfocar(Agente a)
        {
            var vista = SceneView.lastActiveSceneView;
            if (vista == null || a.ultimo == null) return;
            var cajas = Objetos(a).Select(NomosPaso.Caja).ToList();
            if (cajas.Count == 0) cajas = a.ultimo.actores.Select(x => new Bounds(x.centro, x.extension * 2)).ToList();
            if (cajas.Count == 0) return;
            var b = cajas[0];
            foreach (var c in cajas.Skip(1)) b.Encapsulate(c);
            vista.Frame(b, false);
        }

        public static void Menu(Agente a, GenericMenu m)
        {
            m.AddItem(new GUIContent("Ir a lo que toca"), false, () => Enfocar(a));
            if (a.taskId.Length > 0 && a.taskId != "director") m.AddItem(new GUIContent("Abrir su tarea"), false, () => NomosVentana.AbrirTarea(a.taskId));
            else m.AddDisabledItem(new GUIContent("Abrir su tarea"));
            m.AddItem(new GUIContent("Parar Nomos"), false, NomosVentana.PararDesdeFuera);
        }

        /// <summary>Solo pruebas.</summary>
        public static void Vaciar()
        {
            Agentes.Clear();
            SessionState.EraseString(KUltimos);
            Reloj = () => EditorApplication.timeSinceStartup;
        }
    }
}
