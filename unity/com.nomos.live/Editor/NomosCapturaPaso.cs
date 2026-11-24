using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace Nomos.Live
{
    /// <summary>
    /// Las capturas de antes y después de un paso (docs/vivo-protocolo.md, «Pasos y actividad»): 640×360 desde
    /// Camera.main o, si no hay, la cámara de la vista de escena. Van a Library/NomosVivo/capturas/ y se guardan
    /// las de los últimos 40 pasos.
    /// </summary>
    public static class NomosCapturaPaso
    {
        public const string Carpeta = "Library/NomosVivo/capturas";
        public const int Ancho = 640, Alto = 360, MaxPasos = 40;

        static string Proyecto => Path.GetDirectoryName(Application.dataPath);

        /// <summary>La ruta relativa al proyecto de la captura («antes», «despues» o «prueba»), o null si no hay cámara.</summary>
        public static string Tomar(string pasoId, string cual)
        {
            var camara = Camera.main != null ? Camera.main : SceneView.lastActiveSceneView != null ? SceneView.lastActiveSceneView.camera : null;
            if (camara == null || string.IsNullOrEmpty(pasoId)) return null;
            var rt = RenderTexture.GetTemporary(Ancho, Alto, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var antesRt = camara.targetTexture;
            var activa = RenderTexture.active;
            var tex = new Texture2D(Ancho, Alto, TextureFormat.RGB24, false);
            try
            {
                camara.targetTexture = rt;
                camara.Render();
                RenderTexture.active = rt;
                tex.ReadPixels(new Rect(0, 0, Ancho, Alto), 0, 0);
                tex.Apply();
                string ruta = Carpeta + "/" + pasoId + "-" + cual + ".png";
                Directory.CreateDirectory(Path.Combine(Proyecto, Carpeta));
                File.WriteAllBytes(Path.Combine(Proyecto, ruta), tex.EncodeToPNG());
                Podar();
                return ruta;
            }
            finally
            {
                camara.targetTexture = antesRt;
                RenderTexture.active = activa;
                RenderTexture.ReleaseTemporary(rt);
                Object.DestroyImmediate(tex);
            }
        }

        /// <summary>Borra una captura (la de «antes» de un paso que no cambió nada).</summary>
        public static void Borrar(string ruta)
        {
            if (string.IsNullOrEmpty(ruta)) return;
            var archivo = Path.Combine(Proyecto, ruta);
            if (File.Exists(archivo)) File.Delete(archivo);
        }

        /// <summary>Solo quedan las de los 40 pasos más recientes, por fecha de archivo.</summary>
        static void Podar()
        {
            var dir = new DirectoryInfo(Path.Combine(Proyecto, Carpeta));
            var archivos = dir.GetFiles("*.png").OrderByDescending(f => f.LastWriteTimeUtc).ToList();
            var pasos = archivos.Select(f => Paso(f.Name)).Distinct().Take(MaxPasos).ToList();
            foreach (var f in archivos.Where(f => !pasos.Contains(Paso(f.Name)))) f.Delete();
        }

        static string Paso(string nombre) => nombre.Contains("-") ? nombre.Substring(0, nombre.LastIndexOf('-')) : nombre;
    }
}
