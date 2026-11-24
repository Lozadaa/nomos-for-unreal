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

        public static void Begin(string runId, string texto)
        {
            if (abierto) Undo.CollapseUndoOperations(grupo);
            if (abierto || cerrando > 0) { abierto = false; Soltar(); }
            run = runId;
            NomosPaso.texto = Recortar(texto, MaxTexto);
            Undo.IncrementCurrentGroup();
            grupo = Undo.GetCurrentGroup();
            Undo.SetCurrentGroupName("Nomos · " + NomosPaso.texto);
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
                        stream.GetChangeGameObjectOrComponentPropertiesEvent(i, out var a); Anotar(a.entityId); break;
                    case ObjectChangeKind.CreateGameObjectHierarchy:
                        stream.GetCreateGameObjectHierarchyEvent(i, out var b); Anotar(b.entityId); break;
                    case ObjectChangeKind.ChangeGameObjectStructureHierarchy:
                        stream.GetChangeGameObjectStructureHierarchyEvent(i, out var c); Anotar(c.entityId); break;
                    case ObjectChangeKind.ChangeGameObjectStructure:
                        stream.GetChangeGameObjectStructureEvent(i, out var d); Anotar(d.entityId); break;
                    case ObjectChangeKind.ChangeGameObjectParent:
                        stream.GetChangeGameObjectParentEvent(i, out var e); Anotar(e.entityId); break;
                    case ObjectChangeKind.ChangeAssetObjectProperties:
                        stream.GetChangeAssetObjectPropertiesEvent(i, out var f); Anotar(f.entityId); break;
                    case ObjectChangeKind.CreateAssetObject:
                        stream.GetCreateAssetObjectEvent(i, out var g); Anotar(g.entityId); break;
                }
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
