using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using UnityEditor;

namespace Nomos.Live
{
    /// <summary>
    /// «Deshacer» un pedido entero (docs/vivo-protocolo.md, «Deshacer un pedido»). El Undo de Unity es una pila: solo se
    /// deshace si arriba están los grupos de esos pasos, del último al primero; si la persona hizo algo después, no se toca
    /// nada. Los archivos que creó un paso (Undo no los cubre) van a la papelera del sistema. Rehacer queda en Ctrl+Y.
    /// </summary>
    public static class NomosDeshacer
    {
        public struct PasoHecho { public string Id; public string Texto; public List<string> ArchivosCreados; }

        public struct Resultado
        {
            public bool Ok;
            /// <summary>"cambios_despues", "nada_que_deshacer" o null.</summary>
            public string Motivo;
            public List<string> Deshechos, ALaPapelera;
        }

        public static Resultado Deshacer(IReadOnlyList<PasoHecho> pasos)
        {
            var r = new Resultado { Deshechos = new List<string>(), ALaPapelera = new List<string>() };
            var pila = Pila();
            // un paso tiene grupo si su nombre está en la pila; uno que solo creó archivos no deja grupo
            bool ConGrupo(PasoHecho p) => pila != null ? pila.Contains(NomosPaso.NombreGrupo(p.Texto)) : (p.ArchivosCreados?.Count ?? 0) == 0;
            var alReves = (pasos ?? new PasoHecho[0]).Reverse().ToList();
            var primero = alReves.Where(ConGrupo).Select(p => (string)NomosPaso.NombreGrupo(p.Texto)).FirstOrDefault();
            if (primero != null && Arriba(pila) != primero) { r.Motivo = "cambios_despues"; return r; }

            foreach (var p in alReves)
            {
                if (ConGrupo(p))
                {
                    if (Arriba(Pila()) != NomosPaso.NombreGrupo(p.Texto)) break;   // dejó de coincidir a medias: hasta aquí
                    Undo.PerformUndo();
                }
                bool tenia = (p.ArchivosCreados?.Count ?? 0) > 0, alguno = false;
                // lo más hondo primero: el archivo antes que la carpeta nueva que lo contiene
                foreach (var ruta in (p.ArchivosCreados ?? new List<string>()).OrderByDescending(x => x.Length))
                    if (AssetDatabase.MoveAssetToTrash(ruta)) { r.ALaPapelera.Add(ruta); alguno = true; }
                if (ConGrupo(p) || !tenia || alguno) r.Deshechos.Add(p.Id);
            }
            r.Ok = r.Deshechos.Count > 0;
            if (!r.Ok) r.Motivo = "nada_que_deshacer";
            else NomosEscena.Escribir();   // escena.json al día: `nomos existe` no debe ver lo deshecho
            return r;
        }

        /// <summary>El grupo de arriba de la pila: el actual si tiene algo; si no (el clic de la persona abre uno vacío), el último.</summary>
        static string Arriba(List<string> pila)
        {
            var actual = Undo.GetCurrentGroupName();
            return !string.IsNullOrEmpty(actual) ? actual : pila?.LastOrDefault();
        }

        // ponytail: Unity no publica la pila de Undo; se lee con Undo.GetRecords (interno, 6000.6). Si desaparece, solo queda GetCurrentGroupName
        static readonly MethodInfo getRecords = typeof(Undo).GetMethod("GetRecords", BindingFlags.Static | BindingFlags.NonPublic | BindingFlags.Public,
            null, new[] { typeof(List<string>), typeof(List<string>) }, null);

        /// <summary>Los nombres de los grupos que se pueden deshacer, del más viejo al más nuevo; null si no se puede leer.</summary>
        internal static List<string> Pila()
        {
            if (getRecords == null) return null;
            var deshacer = new List<string>();
            try { getRecords.Invoke(null, new object[] { deshacer, new List<string>() }); }
            catch (TargetInvocationException) { return null; }
            return deshacer;
        }
    }
}
