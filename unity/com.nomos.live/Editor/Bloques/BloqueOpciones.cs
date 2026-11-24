using System.Collections.Generic;
using System.Linq;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`opciones`: respuestas rápidas en chips; pulsar una la envía y los demás desaparecen.</summary>
    public class BloqueOpciones : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var fila = NomosUI.Caja("chips", "chips-opciones");
            var respuesta = Json.De(b, "respuesta");
            var elegidas = Json.Lista(Json.De(respuesta, "elegidas")).Select(x => x?.ToString()).ToList();
            foreach (var o in Json.Lista(Json.De(b, "opciones")))
            {
                string id = Json.Str(o, "id");
                bool elegida = elegidas.Contains(id);
                if (respuesta != null && !elegida) continue;
                Button chip = null;
                chip = new Button(() =>
                {
                    if (respuesta != null) return;
                    foreach (var otro in fila.Query<Button>().ToList()) if (otro != chip) otro.style.display = DisplayStyle.None;   // al momento
                    chip.SetEnabled(false);
                    NomosBloques.Contestar(ctx, Json.Str(b, "id"), new List<string> { id }, null, ok =>
                    {
                        if (ok) return;
                        foreach (var otro in fila.Query<Button>().ToList()) otro.style.display = DisplayStyle.Flex;
                        chip.SetEnabled(true);
                    });
                }) { text = Json.Str(o, "etiqueta") };
                chip.AddToClassList("chip");
                chip.AddToClassList(NomosUI.Pulsable);
                if (elegida) { chip.AddToClassList("elegido"); chip.SetEnabled(false); }
                fila.Add(chip);
            }
            return fila;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
