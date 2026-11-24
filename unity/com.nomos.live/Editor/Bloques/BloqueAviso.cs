using System.Collections.Generic;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`aviso`: algo que la persona tiene que saber o hacer, con su acción (iniciar, seguir, recargar, reintentar).</summary>
    public class BloqueAviso : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            string nivel = Json.Str(b, "nivel");
            var caja = NomosUI.Fila("tarjeta", "tarjeta-chat", "aviso-" + nivel);
            caja.Add(NomosUI.Icono(nivel == "error" ? "circle-x" : nivel == "atencion" ? "bell" : "circle-dot",
                nivel == "error" ? "i-bad" : nivel == "atencion" ? "i-attn" : "i-run"));
            var texto = NomosUI.Texto(Json.Str(b, "texto"), "sep-8");
            texto.style.flexGrow = 1;
            texto.style.flexShrink = 1;
            caja.Add(texto);
            var accion = Json.De(b, "accion");
            if (accion != null)
            {
                string orden = Json.Str(accion, "orden");
                caja.Add(NomosUI.Boton(Json.Str(accion, "etiqueta"), () =>
                {
                    if (orden == "iniciar") NomosServicio.Iniciar();
                    else if (orden == "seguir") NomosServicio.Post("/director/resume", new Dictionary<string, object>(), r => ctx.Refrescar?.Invoke());
                    else ctx.Refrescar?.Invoke();
                }, principal: true));
            }
            return caja;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
