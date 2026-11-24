using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// `tarea`: tarjeta viva de una tarea. Se construye una vez y cambia en su sitio (nunca se vacía): clase
    /// `tarea-en-marcha` / `tarea-hecha` / `tarea-atascada` con transición de color y borde de 180 ms y fundido del contenido
    /// de 140 ms. Hecha: marca verde y su resumen (es la tarjeta de resultado). Atascada: el motivo en llano y qué hacer.
    /// Directa: «La lleva Nomos». Un clic lleva a la tarea; el clic derecho la marca como hecha. La misma sale por los `links`.
    /// </summary>
    public class BloqueTarea : IBloque
    {
        public const string Cargando = "Cargando la tarea…", NoEncuentro = "No encuentro esta tarea";

        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            string id = Json.Str(b, "taskId");
            var tarjeta = NomosUI.Caja("tarjeta", "tarjeta-chat", "con-flecha", "tarjeta-tarea");
            var arriba = NomosUI.Fila("arriba");
            arriba.Add(NomosUI.Punto("e-cola"));
            arriba.Add(NomosUI.Icono("circle-check", "i-ok", "marca-hecha"));
            arriba.Add(NomosUI.Texto("", "estado-palabra"));
            arriba.Add(NomosUI.Caja("hueco"));
            arriba.Add(NomosUI.Icono("chevron-right", "flecha-ir"));
            tarjeta.Add(arriba);
            var contenido = NomosUI.Caja("contenido");
            contenido.Add(NomosUI.Texto("", "semi", "abajo-4", "titulo"));
            contenido.Add(NomosUI.Texto("", "t-detalle", "abajo-4", "linea"));
            contenido.Add(NomosUI.Caja("agente"));
            contenido.Add(NomosUI.Texto("", "aviso", "error-tarjeta"));
            tarjeta.Add(contenido);
            Pintar(tarjeta, id);
            NomosUI.Navegable(tarjeta, () => ctx.AbrirTarea?.Invoke(id));
            NomosUI.Menu(tarjeta, m =>
            {
                m.AddItem(new GUIContent("Ver tarea"), false, () => ctx.AbrirTarea?.Invoke(id));
                var t = NomosTareas.Buscar(id);
                if (NomosTareas.SePuedeMarcar(t)) m.AddItem(new GUIContent("Marcar como hecha"), false, () => NomosTareas.MarcarHecha(tarjeta, id, Json.Str(t, "title"), motivo =>
                {
                    var error = tarjeta.Q<Label>(className: "error-tarjeta");
                    Poner(error, motivo);
                    if (motivo == null) ctx.Refrescar?.Invoke();
                }));
                else m.AddDisabledItem(new GUIContent("Marcar como hecha"));
            });
            return tarjeta;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) { Pintar(e, Json.Str(b, "taskId")); return true; }

        /// <summary>Pone la tarjeta al día con lo último que se sabe de la tarea (sondeo de Tareas); sin cambios, nada se mueve.</summary>
        public static void Pintar(VisualElement tarjeta, string taskId)
        {
            var t = NomosTareas.Buscar(taskId);
            var agente = NomosVivo.Agentes.Values.FirstOrDefault(a => a.taskId == taskId && a.rol != "director");
            string clave = (t == null ? "?" : Json.Write(t)) + "|" + agente?.runId + "|" + agente?.ahora;
            if (tarjeta.userData as string == clave) return;
            bool primera = tarjeta.userData == null;
            tarjeta.userData = clave;
            var contenido = tarjeta.Q(className: "contenido");
            if (contenido == null) return;
            // fundido del contenido (140 ms) cuando cambia, no la primera vez
            if (!primera) { contenido.AddToClassList("cambia"); contenido.schedule.Execute(() => contenido.RemoveFromClassList("cambia")).StartingIn(140); }

            var (clase, palabra) = t == null ? ("e-cola", "Una tarea") : NomosUI.EstadoDeTarea(t);
            string estado = clase == "e-ok" ? "tarea-hecha" : clase == "e-mal" ? "tarea-atascada" : "tarea-en-marcha";
            foreach (var c in new[] { "tarea-hecha", "tarea-atascada", "tarea-en-marcha" }) tarjeta.EnableInClassList(c, c == estado);
            var punto = tarjeta.Q(className: "punto");
            string antes = punto.GetClasses().FirstOrDefault(c => c.StartsWith("e-"));
            if (antes != clase)
            {
                if (antes != null) punto.RemoveFromClassList(antes);
                punto.AddToClassList(clase);
                if (!primera) { punto.AddToClassList("late"); punto.schedule.Execute(() => punto.RemoveFromClassList("late")).StartingIn(180); }
            }
            tarjeta.Q<Label>(className: "estado-palabra").text = estado == "tarea-hecha" ? "Hecha" : palabra;
            // con la lista de Tareas ya leída, una tarea que no está no se queda «cargando»
            tarjeta.Q<Label>(className: "titulo").text = t != null ? Json.Str(t, "title") : NomosTareas.Version > 0 ? NoEncuentro : Cargando;
            string ahora = Json.Str(t, "ahora"), motivo = Json.Str(t, "motivo", null);
            bool directa = Json.Num(t, "directa") > 0 || Json.Bool(t, "directa");
            string linea = estado == "tarea-atascada" ? (motivo ?? ahora) : estado == "tarea-hecha" ? ahora
                : agente == null && directa ? "La lleva Nomos" + (ahora.Length > 0 && ahora != "La lleva Nomos" ? " · " + ahora : "") : ahora;
            Poner(tarjeta.Q<Label>(className: "linea"), linea == "Hecha" ? "" : linea);
            var hueco = tarjeta.Q(className: "agente");
            hueco.Clear();
            if (agente != null && estado == "tarea-en-marcha") { var chip = NomosUI.ChipAgente(agente); chip.AddToClassList("abajo-8"); chip.AddToClassList("solo-inicio"); hueco.Add(chip); }
            Poner(tarjeta.Q<Label>(className: "error-tarjeta"), null);
            tarjeta.tooltip = estado == "tarea-hecha" ? "Abrir la tarea (hecha)"
                : estado == "tarea-atascada" ? "Abrir la tarea · si ya está terminada, clic derecho → Marcar como hecha; si no, pídele a Nomos que la retome"
                : "Abrir la tarea · clic derecho: Marcar como hecha";
        }

        static void Poner(Label l, string texto)
        {
            if (l == null) return;
            l.text = texto ?? "";
            l.style.display = string.IsNullOrEmpty(texto) ? DisplayStyle.None : DisplayStyle.Flex;
        }
    }
}
