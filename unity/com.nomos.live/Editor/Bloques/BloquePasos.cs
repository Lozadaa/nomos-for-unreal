using System.Collections.Generic;
using System.Linq;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`pasos`: un plan o un avance; circle-check en ok (hecho), loader-circle girando en run (ahora), circle en faint (pendiente).</summary>
    public class BloquePasos : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat");
            Pintar(caja, b);
            return caja;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) { Pintar(e, b); return true; }

        static void Pintar(VisualElement caja, Dictionary<string, object> b)
        {
            caja.Clear();
            string titulo = Json.Str(b, "titulo");
            var pasos = Json.Lista(Json.De(b, "pasos"));
            // con taskId, el servicio pone cada estado al día: «2 de 4»
            bool vivos = pasos.Any(p => Json.Str(p, "taskId").Length > 0);
            if (titulo.Length > 0 || vivos)
            {
                var cabeza = NomosUI.Fila();
                cabeza.Add(NomosUI.Texto(titulo, "contexto"));
                cabeza.Add(NomosUI.Caja("hueco"));
                if (vivos) cabeza.Add(NomosUI.Texto($"{pasos.Count(p => Json.Str(p, "estado") == "hecho")} de {pasos.Count}", "faint", "mono", "contador-pasos"));
                caja.Add(cabeza);
            }
            foreach (var p in pasos)
            {
                string estado = Json.Str(p, "estado");
                var fila = NomosUI.Fila("paso", "paso-" + estado);
                var icono = estado == "hecho" ? NomosUI.Icono("circle-check", "i-ok")
                    : estado == "ahora" ? NomosUI.Icono("loader-circle", "i-run") : NomosUI.Icono("circle", "i-faint");
                if (estado == "ahora")
                {
                    float angulo = 0;
                    icono.schedule.Execute(() => { angulo += 8; icono.style.rotate = new Rotate(new Angle(angulo, AngleUnit.Degree)); }).Every(16);
                }
                fila.Add(icono);
                fila.Add(NomosUI.Texto(Json.Str(p, "texto"), "sep-8", estado == "pendiente" ? "dim" : estado == "ahora" ? "semi" : "hecho"));
                fila.tooltip = estado == "hecho" ? "Hecho" : estado == "ahora" ? "Ahora" : "Pendiente";
                caja.Add(fila);
            }
        }
    }
}
