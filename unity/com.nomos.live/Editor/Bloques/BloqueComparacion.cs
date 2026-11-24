using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// `comparacion`: antes y después en una caja de 16:9. «Después» debajo; «antes» encima, recortada hasta el divisor
    /// (línea de 2 px con un tirador `chevrons-left-right`). Arrastrar mueve el divisor; un clic sin arrastrar abre grande
    /// la imagen de ese lado. Si falta una imagen, la tarjeta lo dice.
    /// </summary>
    public class BloqueComparacion : IBloque
    {
        public const string SinCaptura = "No encuentro la captura";
        const float Arrastre = 3;

        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var tarjeta = NomosUI.Caja("tarjeta", "tarjeta-chat", "comparacion");
            string titulo = Json.Str(b, "titulo");
            if (titulo.Length > 0) tarjeta.Add(NomosUI.Texto(titulo, "t-etiqueta"));
            var antes = Json.De(b, "antes");
            var despues = Json.De(b, "despues");
            var caja = Caja(Json.Str(antes, "ruta"), Json.Str(despues, "ruta"));
            if (titulo.Length > 0) caja.AddToClassList("abajo-8");
            tarjeta.Add(caja);
            foreach (var (lado, nombre) in new[] { (antes, "Antes"), (despues, "Después") })
                if (Json.Str(lado, "pie").Length > 0) tarjeta.Add(NomosUI.Texto($"{nombre}: {Json.Str(lado, "pie")}", "t-detalle", "abajo-4"));
            return tarjeta;
        }

        /// <summary>La caja con las dos imágenes y el divisor; solo el texto de aviso si falta alguna.</summary>
        public static VisualElement Caja(string rutaAntes, string rutaDespues)
        {
            Texture2D a = Cargar(rutaAntes), d = Cargar(rutaDespues);
            if (a == null || d == null) return NomosUI.Texto(SinCaptura, "faint");

            var caja = NomosUI.Caja("comparacion-caja");
            var abajo = new Image { image = d, scaleMode = ScaleMode.ScaleAndCrop };
            abajo.AddToClassList("comparacion-despues");
            caja.Add(abajo);
            var recorte = NomosUI.Caja("comparacion-recorte");
            var arriba = new Image { image = a, scaleMode = ScaleMode.ScaleAndCrop };
            arriba.AddToClassList("comparacion-antes");
            recorte.Add(arriba);
            caja.Add(recorte);
            caja.Add(NomosUI.Texto("Antes", "comparacion-rotulo", "rotulo-antes"));
            caja.Add(NomosUI.Texto("Después", "comparacion-rotulo", "rotulo-despues"));
            var divisor = NomosUI.Caja("comparacion-divisor");
            var tirador = NomosUI.Caja("comparacion-tirador", NomosUI.Pulsable);
            tirador.Add(NomosUI.Icono("chevrons-left-right"));
            divisor.Add(tirador);
            caja.Add(divisor);
            caja.AddToClassList(NomosUI.Pulsable);
            caja.tooltip = "Arrastra para comparar; un clic abre la imagen grande";

            // la posición del divisor y el ancho de la imagen recortada son datos del arrastre, no estilo
            float parte = 0.5f;
            void Colocar()
            {
                float ancho = caja.layout.width;
                if (float.IsNaN(ancho) || ancho <= 0) return;
                recorte.style.width = ancho * parte;
                arriba.style.width = ancho;
                divisor.style.left = ancho * parte;
            }
            caja.RegisterCallback<GeometryChangedEvent>(_ => Colocar());

            Vector2 inicio = default;
            bool pulsado = false, arrastrando = false;
            caja.RegisterCallback<PointerDownEvent>(e => { pulsado = true; arrastrando = false; inicio = e.localPosition; caja.CapturePointer(e.pointerId); });
            caja.RegisterCallback<PointerMoveEvent>(e =>
            {
                if (!pulsado) return;
                if (!arrastrando && Mathf.Abs(e.localPosition.x - inicio.x) < Arrastre) return;
                arrastrando = true;
                parte = Mathf.Clamp01(e.localPosition.x / Mathf.Max(1, caja.layout.width));
                Colocar();
            });
            caja.RegisterCallback<PointerUpEvent>(e =>
            {
                if (!pulsado) return;
                pulsado = false;
                caja.ReleasePointer(e.pointerId);
                if (arrastrando) return;
                bool esAntes = e.localPosition.x < caja.layout.width * parte;
                NomosImagenVentana.Abrir(esAntes ? a : d, esAntes ? "Antes" : "Después");
            });
            return caja;
        }

        /// <summary>Una imagen de dentro del proyecto; nunca de fuera de él.</summary>
        static Texture2D Cargar(string ruta)
        {
            if (string.IsNullOrEmpty(ruta) || ruta.Contains("..") || Path.IsPathRooted(ruta)) return null;
            string archivo = Path.Combine(NomosServicio.Raiz, ruta);
            if (!File.Exists(archivo)) return null;
            var tex = new Texture2D(2, 2);
            return tex.LoadImage(File.ReadAllBytes(archivo)) ? tex : null;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
