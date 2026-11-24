using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Nomos.Live
{
    /// <summary>
    /// `Library/NomosVivo/escena.json` (docs/vivo-protocolo.md, «nomos existe»): qué hay en la escena abierta, para que el
    /// director no cree dos veces lo mismo. Se escribe al abrir o cambiar de escena, al cambiar la jerarquía (con 1 s de
    /// espera, para no escribir en cada tecla) y tras cada paso. Como mucho 2000 objetos. Solo en el editor de la persona.
    /// </summary>
    [InitializeOnLoad]
    public static class NomosEscena
    {
        public const int MaxObjetos = 2000;
        const double Espera = 1;
        static double pendienteDesde = -1;

        static NomosEscena()
        {
            EditorSceneManager.activeSceneChangedInEditMode += (_, __) => Escribir();
            EditorSceneManager.sceneOpened += (_, __) => Escribir();
            EditorApplication.hierarchyChanged += () => pendienteDesde = EditorApplication.timeSinceStartup;
            EditorApplication.update += Tick;
            EditorApplication.delayCall += Escribir;
        }

        static void Tick()
        {
            if (pendienteDesde < 0 || EditorApplication.timeSinceStartup - pendienteDesde < Espera) return;
            pendienteDesde = -1;
            Escribir();
        }

        /// <summary>Lo que hay ahora: {escena, objetos: [{ruta, componentes}], en}. Rutas con «/», sin Transform.</summary>
        public static Dictionary<string, object> Foto()
        {
            var escena = SceneManager.GetActiveScene();
            var objetos = new List<object>();
            if (escena.IsValid())
                foreach (var raiz in escena.GetRootGameObjects())
                {
                    foreach (var t in raiz.GetComponentsInChildren<Transform>(true))
                    {
                        if (objetos.Count >= MaxObjetos) break;
                        var componentes = t.GetComponents<Component>().Where(c => c != null && !(c is Transform))
                            .Select(c => (object)c.GetType().Name).ToList();
                        objetos.Add(new Dictionary<string, object> { { "ruta", NomosPaso.Ruta(t.gameObject).TrimStart('/') }, { "componentes", componentes } });
                    }
                    if (objetos.Count >= MaxObjetos) break;
                }
            return new Dictionary<string, object>
            {
                { "escena", string.IsNullOrEmpty(escena.path) ? escena.name : escena.path },
                { "objetos", objetos },
                { "en", (DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds },
            };
        }

        /// <summary>Escribe escena.json de forma atómica; en modo batch o en Play no hace nada (salvo pruebas).</summary>
        public static void Escribir()
        {
            if (!NomosColaVivo.Activa || EditorApplication.isPlayingOrWillChangePlaymode) return;
            try
            {
                Directory.CreateDirectory(NomosColaVivo.Dir);
                string ruta = Path.Combine(NomosColaVivo.Dir, "escena.json"), tmp = ruta + ".tmp";
                File.WriteAllText(tmp, Json.Write(Foto()), new System.Text.UTF8Encoding(false));
                if (File.Exists(ruta)) File.Replace(tmp, ruta, null); else File.Move(tmp, ruta);
            }
            catch (IOException) { }   // bloqueado un instante (antivirus, lector): la siguiente vez
            catch (UnauthorizedAccessException) { }
        }
    }
}
