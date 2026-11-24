using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;
using Object = UnityEngine.Object;

namespace Nomos.Live
{
    /// <summary>
    /// Un paso de un agente: un grupo de Undo «Nomos · &lt;texto&gt;» (un Ctrl+Z lo deshace entero) y los objetos que toca,
    /// recogidos de ObjectChangeEvents y publicados cada 250 ms con POST /vivo/toque (50 por toque y la cuenta del resto).
    /// Las unidades viajan como las da Unity (metros): solo dibuja el toque un editor del mismo proyecto.
    /// </summary>
    public static class NomosPaso
    {
        public const int MaxActores = 50, MaxTexto = 120;
        const double Cada = 0.25;
        /// <summary>Solo pruebas: recibe cada cuerpo antes de enviarlo.</summary>
        public static Action<Dictionary<string, object>> AlPublicar;

        static string run, texto;
        static int grupo, cerrando;
        static bool abierto;
        static double proximo;
        static readonly List<EntityId> tocados = new List<EntityId>();
        static readonly HashSet<EntityId> vistos = new HashSet<EntityId>();

        public static bool Abierto => abierto;
        /// <summary>Hasta que el editor publica los cambios del último fotograma del paso (dos actualizaciones tras End).</summary>
        public static bool Cerrando => cerrando > 0;

        // lo que el paso creó, modificó o borró (rutas de jerarquía con «/», sin la barra inicial): va en el resultado
        static readonly HashSet<EntityId> creados = new HashSet<EntityId>(), modificados = new HashSet<EntityId>();
        static readonly List<string> borrados = new List<string>();
        static readonly Dictionary<EntityId, string> rutasAlEmpezar = new Dictionary<EntityId, string>();
        const int MaxRutas = 2000;

        // archivos de Assets/ que el paso importó por primera vez o borró (Undo no los cubre): rutas «Assets/…»
        static readonly HashSet<string> archivosAlEmpezar = new HashSet<string>();
        static readonly List<string> archivosCreados = new List<string>(), archivosBorrados = new List<string>();
        const string KCambios = "Nomos.UltimosCambios";
        static Dictionary<string, object> ultimos;

        /// <summary>Los cambios del último paso: {creados, modificados, borrados} con rutas de jerarquía y
        /// archivos: {creados, borrados} con rutas «Assets/…». Sobreviven a la recarga de scripts que provoca un paso que crea un .cs.</summary>
        public static Dictionary<string, object> UltimosCambios
        {
            get => ultimos ?? (ultimos = Json.Obj(Json.Parse(SessionState.GetString(KCambios, "null"))) ?? Vacios());
            private set { ultimos = value; SessionState.SetString(KCambios, Json.Write(value)); }
        }

        public static Dictionary<string, object> Vacios() => new Dictionary<string, object>
        {
            { "creados", new List<object>() }, { "modificados", new List<object>() }, { "borrados", new List<object>() },
            { "archivos", new Dictionary<string, object> { { "creados", new List<object>() }, { "borrados", new List<object>() } } },
        };

        // las capturas del paso (NomosCapturaPaso): «antes» al abrir, «despues» al soltar si cambió la escena
        static string pasoId, capturaAntes;
        const string KCapturas = "Nomos.UltimasCapturas";
        static Dictionary<string, object> capturas;
        static bool capturasLeidas;

        /// <summary>{antes, despues} con rutas relativas al proyecto, o null si el último paso no cambió la escena o no había cámara.</summary>
        public static Dictionary<string, object> UltimasCapturas
        {
            get
            {
                if (!capturasLeidas) { capturas = Json.Obj(Json.Parse(SessionState.GetString(KCapturas, "null"))); capturasLeidas = true; }
                return capturas;
            }
            private set { capturas = value; capturasLeidas = true; SessionState.SetString(KCapturas, value == null ? "null" : Json.Write(value)); }
        }

        /// <summary>El nombre del grupo de Undo de un paso: lo busca NomosDeshacer en la pila.</summary>
        public static string NombreGrupo(string texto) => "Nomos · " + Recortar(texto, MaxTexto);

        static string RutaSinBarra(GameObject go) => Ruta(go).TrimStart('/');

        public static void Begin(string runId, string texto, string pasoId = null)
        {
            if (abierto) Undo.CollapseUndoOperations(grupo);
            if (abierto || cerrando > 0) { abierto = false; Soltar(); }
            run = runId;
            NomosPaso.texto = Recortar(texto, MaxTexto);
            Undo.IncrementCurrentGroup();
            grupo = Undo.GetCurrentGroup();
            Undo.SetCurrentGroupName(NombreGrupo(texto));
            creados.Clear(); modificados.Clear(); borrados.Clear(); rutasAlEmpezar.Clear();
            archivosCreados.Clear(); archivosBorrados.Clear(); archivosAlEmpezar.Clear();
            archivosAlEmpezar.UnionWith(AssetDatabase.GetAllAssetPaths().Where(EsDelJuego));
            NomosPaso.pasoId = pasoId;
            capturaAntes = pasoId != null ? NomosCapturaPaso.Tomar(pasoId, "antes") : null;
            // las rutas de antes: un objeto borrado ya no se puede preguntar dónde estaba
            foreach (var raiz in SceneManager.GetActiveScene().GetRootGameObjects())
                foreach (var t in raiz.GetComponentsInChildren<Transform>(true))
                {
                    if (rutasAlEmpezar.Count >= MaxRutas) break;
                    rutasAlEmpezar[t.gameObject.GetEntityId()] = RutaSinBarra(t.gameObject);
                }
            ObjectChangeEvents.changesPublished += Cambios;
            EditorApplication.update += Tick;
            abierto = true;
            proximo = EditorApplication.timeSinceStartup + Cada;
        }

        /// <summary>Cierra el grupo de Undo. El último lote sale dos actualizaciones después: el editor publica los cambios al final del fotograma.</summary>
        public static void End()
        {
            if (!abierto) return;
            Undo.CollapseUndoOperations(grupo);
            Undo.SetCurrentGroupName(NombreGrupo(texto));   // el grupo se llama como el paso aunque el script nombre sus operaciones
            abierto = false;
            cerrando = 2;
        }

        static void Tick()
        {
            if (cerrando > 0)
            {
                if (--cerrando == 0) Soltar();
                return;
            }
            if (EditorApplication.timeSinceStartup < proximo) return;
            proximo = EditorApplication.timeSinceStartup + Cada;
            Enviar();
        }

        static void Soltar()
        {
            Enviar();
            UltimosCambios = Resumen();
            bool cambioLaEscena = new[] { "creados", "modificados", "borrados" }.Any(k => Json.Lista(Json.De(UltimosCambios, k)).Count > 0);
            string despues = capturaAntes != null && cambioLaEscena ? NomosCapturaPaso.Tomar(pasoId, "despues") : null;
            if (despues == null) NomosCapturaPaso.Borrar(capturaAntes);
            UltimasCapturas = despues == null ? null : new Dictionary<string, object> { { "antes", capturaAntes }, { "despues", despues } };
            capturaAntes = null;
            cerrando = 0;
            ObjectChangeEvents.changesPublished -= Cambios;
            EditorApplication.update -= Tick;
        }

        static void Cambios(ref ObjectChangeEventStream stream)
        {
            for (int i = 0; i < stream.length; i++)
            {
                switch (stream.GetEventType(i))
                {
                    case ObjectChangeKind.ChangeGameObjectOrComponentProperties:
                        stream.GetChangeGameObjectOrComponentPropertiesEvent(i, out var a); Anotar(a.entityId); modificados.Add(a.entityId); break;
                    case ObjectChangeKind.CreateGameObjectHierarchy:
                        stream.GetCreateGameObjectHierarchyEvent(i, out var b); Anotar(b.entityId); creados.Add(b.entityId); break;
                    case ObjectChangeKind.DestroyGameObjectHierarchy:
                        stream.GetDestroyGameObjectHierarchyEvent(i, out var h);
                        if (rutasAlEmpezar.TryGetValue(h.entityId, out var ruta)) borrados.Add(ruta);
                        creados.Remove(h.entityId); modificados.Remove(h.entityId);
                        break;
                    case ObjectChangeKind.ChangeGameObjectStructureHierarchy:
                        stream.GetChangeGameObjectStructureHierarchyEvent(i, out var c); Anotar(c.entityId); modificados.Add(c.entityId); break;
                    case ObjectChangeKind.ChangeGameObjectStructure:
                        stream.GetChangeGameObjectStructureEvent(i, out var d); Anotar(d.entityId); modificados.Add(d.entityId); break;
                    case ObjectChangeKind.ChangeGameObjectParent:
                        stream.GetChangeGameObjectParentEvent(i, out var e); Anotar(e.entityId); modificados.Add(e.entityId); break;
                    case ObjectChangeKind.ChangeAssetObjectProperties:
                        stream.GetChangeAssetObjectPropertiesEvent(i, out var f); Anotar(f.entityId); break;
                    case ObjectChangeKind.CreateAssetObject:
                        stream.GetCreateAssetObjectEvent(i, out var g); Anotar(g.entityId); break;
                }
            }
        }

        /// <summary>Rutas actuales de lo creado y modificado (un componente cuenta como su objeto); lo creado no sale como modificado.</summary>
        static Dictionary<string, object> Resumen()
        {
            List<object> Rutas(IEnumerable<EntityId> ids, ISet<string> fuera) => ids
                .Select(id => EditorUtility.EntityIdToObject(id)).Select(o => o is Component c ? c.gameObject : o as GameObject)
                .Where(g => g != null && !EditorUtility.IsPersistent(g)).Select(RutaSinBarra).Where(r => !fuera.Contains(r)).Distinct().Take(MaxActores).Cast<object>().ToList();
            var c = Rutas(creados, new HashSet<string>());
            var m = Rutas(modificados, new HashSet<string>(c.Cast<string>()));
            return new Dictionary<string, object>
            {
                { "creados", c }, { "modificados", m }, { "borrados", borrados.Distinct().Take(MaxActores).Cast<object>().ToList() },
                { "archivos", new Dictionary<string, object>
                    { { "creados", archivosCreados.Take(MaxActores).Cast<object>().ToList() }, { "borrados", archivosBorrados.Take(MaxActores).Cast<object>().ToList() } } },
            };
        }

        internal static bool EsDelJuego(string ruta) => ruta.StartsWith("Assets/") && !ruta.StartsWith(NomosColaVivo.CarpetaPasos);

        /// <summary>Lo que se importa o se borra mientras el paso está abierto (o soltándose): los archivos del paso.</summary>
        class Archivos : AssetPostprocessor
        {
            static void OnPostprocessAllAssets(string[] importados, string[] borradosAhora, string[] movidos, string[] movidosDesde)
            {
                if (!abierto && cerrando == 0) return;
                foreach (var r in importados.Where(EsDelJuego))
                    if (!archivosAlEmpezar.Contains(r) && !archivosCreados.Contains(r)) archivosCreados.Add(r);
                foreach (var r in borradosAhora.Where(EsDelJuego))
                    if (!archivosCreados.Remove(r) && archivosAlEmpezar.Contains(r) && !archivosBorrados.Contains(r)) archivosBorrados.Add(r);
            }
        }

        static void Anotar(EntityId id)
        {
            if (vistos.Add(id)) tocados.Add(id);
        }

        static void Enviar()
        {
            if (tocados.Count == 0) return;
            var actores = new List<object>();
            var hechos = new HashSet<Object>();
            foreach (var id in tocados)
            {
                var o = EditorUtility.EntityIdToObject(id);
                if (o is Component comp) o = comp.gameObject;
                if (o == null || !hechos.Add(o)) continue;
                actores.Add(Actor(o));
            }
            tocados.Clear();
            vistos.Clear();
            if (actores.Count == 0) return;
            var cuerpo = new Dictionary<string, object>
            {
                { "runId", run }, { "nivel", Nivel() }, { "texto", texto },
                { "actores", actores.Take(MaxActores).ToList() }, { "mas", Math.Max(0, actores.Count - MaxActores) },
            };
            AlPublicar?.Invoke(cuerpo);
            NomosServicio.Post("/vivo/toque", cuerpo);
        }

        static Dictionary<string, object> Actor(Object o)
        {
            if (o is GameObject go && !EditorUtility.IsPersistent(go))
            {
                var caja = Caja(go);
                return new Dictionary<string, object>
                {
                    { "ruta", Ruta(go) }, { "etiqueta", go.name },
                    { "centro", Vector(caja.center) }, { "extension", Vector(caja.extents) },
                };
            }
            return new Dictionary<string, object>
            {
                { "ruta", AssetDatabase.GetAssetPath(o) }, { "etiqueta", o.name },
                { "centro", Vector(Vector3.zero) }, { "extension", Vector(Vector3.zero) },
            };
        }

        static List<object> Vector(Vector3 v) => new List<object> { (double)v.x, (double)v.y, (double)v.z };

        /// <summary>La escena abierta, como la ve un toque («nivel»).</summary>
        public static string Nivel()
        {
            var s = SceneManager.GetActiveScene();
            return !string.IsNullOrEmpty(s.path) ? s.path : !string.IsNullOrEmpty(s.name) ? s.name : "Untitled";
        }

        /// <summary>Ruta en la jerarquía: /Padre/Hijo.</summary>
        public static string Ruta(GameObject go)
        {
            var partes = new List<string>();
            for (var t = go.transform; t != null; t = t.parent) partes.Add(t.name);
            partes.Reverse();
            return "/" + string.Join("/", partes);
        }

        /// <summary>La unión de sus Renderer; sin ninguno, un cubo de 0,5 m en su posición.</summary>
        public static Bounds Caja(GameObject go)
        {
            var renderers = go.GetComponentsInChildren<Renderer>();
            if (renderers.Length == 0) return new Bounds(go.transform.position, Vector3.one * 0.5f);
            var b = renderers[0].bounds;
            for (int i = 1; i < renderers.Length; i++) b.Encapsulate(renderers[i].bounds);
            return b;
        }

        static string Recortar(string s, int max) => string.IsNullOrEmpty(s) ? "" : s.Length <= max ? s : s.Substring(0, max);
    }
}
