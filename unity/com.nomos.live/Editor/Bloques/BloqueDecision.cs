using System.Collections.Generic;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`decision`: una Decisión de Nomos, contestable ahí mismo (el mismo dibujo que en «Te esperan»).</summary>
    public class BloqueDecision : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            if (NomosTeEsperan.Decisiones.TryGetValue(Json.Str(b, "decisionId"), out var d) && NomosTeEsperan.Actual != null)
            {
                var e = NomosTeEsperan.Actual.Decision(d);
                e.AddToClassList("tarjeta-chat");
                return e;
            }
            var hecha = NomosUI.Fila("tarjeta", "tarjeta-chat");
            hecha.Add(NomosUI.Icono("circle-check", "i-ok"));
            hecha.Add(NomosUI.Texto("Esta decisión ya está tomada.", "dim", "sep-8"));
            return hecha;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
