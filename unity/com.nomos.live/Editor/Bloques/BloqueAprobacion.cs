using System.Collections.Generic;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`aprobacion`: algo listo para aprobar, con Aprobar y Pedir cambios (el mismo dibujo que en «Te esperan»).</summary>
    public class BloqueAprobacion : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            if (NomosTeEsperan.Aprobaciones.TryGetValue(Json.Str(b, "approvalId"), out var a) && NomosTeEsperan.Actual != null)
            {
                var e = NomosTeEsperan.Actual.Aprobacion(a);
                e.AddToClassList("tarjeta-chat");
                return e;
            }
            var hecha = NomosUI.Fila("tarjeta", "tarjeta-chat");
            hecha.Add(NomosUI.Icono("circle-check", "i-ok"));
            hecha.Add(NomosUI.Texto("Esto ya no espera tu aprobación.", "dim", "sep-8"));
            return hecha;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
