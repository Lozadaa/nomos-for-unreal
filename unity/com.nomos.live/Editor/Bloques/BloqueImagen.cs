using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`imagen`: miniatura con pie; un clic la abre grande en una ventana propia.</summary>
    public class BloqueImagen : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat");
            string ruta = Json.Str(b, "ruta"), pie = Json.Str(b, "pie");
            var tex = Cargar(ruta);
            if (tex != null)
            {
                var img = new Image { image = tex, scaleMode = ScaleMode.ScaleToFit };
                img.AddToClassList("miniatura");
                NomosUI.AlPulsar(img, () => NomosImagenVentana.Abrir(tex, pie.Length > 0 ? pie : Path.GetFileName(ruta)));
                img.tooltip = "Verla grande";
                caja.Add(img);
            }
            else caja.Add(NomosUI.Texto(ruta.Length > 0 ? "No encuentro la imagen " + ruta : "La imagen está en el panel de Nomos", "faint"));
            if (pie.Length > 0) caja.Add(NomosUI.Texto(pie, "t-detalle", "abajo-4"));
            return caja;
        }

        /// <summary>Una imagen de dentro del proyecto; nunca de fuera de él.</summary>
        static Texture2D Cargar(string ruta)
        {
            if (string.IsNullOrEmpty(ruta) || ruta.Contains("..")) return null;
            string archivo = Path.Combine(NomosServicio.Raiz, ruta);
            if (!File.Exists(archivo)) return null;
            var tex = new Texture2D(2, 2);
            return tex.LoadImage(File.ReadAllBytes(archivo)) ? tex : null;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }

    /// <summary>La imagen grande de un bloque `imagen`, en su ventana.</summary>
    public class NomosImagenVentana : EditorWindow
    {
        Texture2D tex;

        public static void Abrir(Texture2D tex, string titulo)
        {
            var w = CreateInstance<NomosImagenVentana>();
            w.tex = tex;
            w.titleContent = new GUIContent(titulo);
            float escala = Mathf.Min(1, 1200f / Mathf.Max(1, tex.width), 800f / Mathf.Max(1, tex.height));
            w.position = new Rect(120, 120, tex.width * escala, tex.height * escala);
            w.Show();
        }

        void CreateGUI()
        {
            var raiz = NomosUI.Aplicar(rootVisualElement);
            var img = new Image { image = tex, scaleMode = ScaleMode.ScaleToFit };
            img.AddToClassList("crece");
            raiz.Add(img);
        }
    }
}
