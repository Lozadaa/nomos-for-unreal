using System.Collections.Generic;
using UnityEditor;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`objeto`: chip con `box` que encuadra y selecciona el objeto en la escena; si ya no está, sale apagado.</summary>
    public class BloqueObjeto : IBloque
    {
        public const string NoEsta = "ya no está en la escena";

        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            string ruta = Json.Str(b, "ruta"), etiqueta = Json.Str(b, "etiqueta");
            var go = NomosVivo.Buscar(ruta);
            var chip = NomosUI.BotonIcono("box", etiqueta, () =>
            {
                var ahora = NomosVivo.Buscar(ruta);
                if (ahora == null) return;
                Selection.activeGameObject = ahora;
                SceneView.lastActiveSceneView?.FrameSelected();
            }, "chip-objeto");
            chip.tooltip = go != null ? "Encuadrar y seleccionar " + ruta : etiqueta + " " + NoEsta;
            var caja = NomosUI.Fila();
            caja.Add(chip);
            if (go == null)
            {
                chip.SetEnabled(false);
                caja.Add(NomosUI.Texto(NoEsta, "faint", "sep-8"));
            }
            return caja;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
