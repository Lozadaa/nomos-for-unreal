using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// `tarea`: tarjeta viva de una tarea (punto con su palabra, título, lo que hace ahora y el agente que la lleva).
    /// Un clic lleva a ella. La misma tarjeta sale por los `links` de un mensaje.
    /// </summary>
    public class BloqueTarea : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            string id = Json.Str(b, "taskId");
            var tarjeta = NomosUI.Caja("tarjeta", "tarjeta-chat", "con-flecha");
            Pintar(tarjeta, id);
            NomosUI.Navegable(tarjeta, () => ctx.AbrirTarea?.Invoke(id));
            return tarjeta;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) { Pintar(e, Json.Str(b, "taskId")); return true; }

        /// <summary>Repinta su contenido con lo último que se sabe de la tarea (el sondeo de 3 s de Tareas); sin cambios, nada se mueve.</summary>
        public static void Pintar(VisualElement tarjeta, string taskId)
        {
            var t = NomosTareas.Buscar(taskId);
            var agente = NomosVivo.Agentes.Values.FirstOrDefault(a => a.taskId == taskId);
            string clave = (t == null ? "?" : Json.Write(t)) + "|" + agente?.runId + "|" + agente?.ahora;
            if (tarjeta.userData as string == clave) return;
            string antes = tarjeta.Q(className: "punto")?.GetClasses().FirstOrDefault(c => c.StartsWith("e-"));
            tarjeta.Clear();
            if (t == null)
            {
                tarjeta.Add(NomosUI.Texto("Una tarea", "contexto"));
                tarjeta.Add(NomosUI.Caja("fantasma", "fantasma-linea"));
            }
            else
            {
                var (clase, palabra) = NomosUI.EstadoDeTarea(t);
                var arriba = NomosUI.Fila();
                var punto = NomosUI.Punto(clase);
                arriba.Add(punto);
                arriba.Add(NomosUI.Texto(palabra, "estado-palabra"));
                arriba.Add(NomosUI.Caja("hueco"));
                arriba.Add(NomosUI.Icono("chevron-right", "flecha-ir"));
                tarjeta.Add(arriba);
                // un cambio de estado late: el punto crece y vuelve en 180 ms
                if (antes != null && antes != clase) { punto.AddToClassList("late"); punto.schedule.Execute(() => punto.RemoveFromClassList("late")).StartingIn(180); }
                tarjeta.Add(NomosUI.Texto(Json.Str(t, "title"), "semi", "abajo-4"));
                string ahora = Json.Str(t, "ahora");
                if (ahora.Length > 0) tarjeta.Add(NomosUI.Texto(ahora, "dim", "apoyo", "abajo-4"));
                if (agente != null) { var chip = NomosUI.ChipAgente(agente); chip.AddToClassList("abajo-8"); chip.style.alignSelf = Align.FlexStart; tarjeta.Add(chip); }
                tarjeta.tooltip = "Abrir la tarea";
            }
            tarjeta.userData = clave;
        }
    }
}
