using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// `regla`: Nomos propone guardar como regla lo que la persona corrigió dos veces. bookmark-plus en la columna del
    /// control, la regla como etiqueta y la cita más reciente debajo; «Guardar regla» (principal) y «No». Contestada, se
    /// pliega a una línea como las preguntas: «Regla guardada» con circle-check, o «No se guarda» en faint. No despierta al
    /// director (POST /reglas/&lt;id&gt;).
    /// </summary>
    public class BloqueRegla : IBloque
    {
        public const string Guardada = "Regla guardada", NoSeGuarda = "No se guarda";
        static readonly ConditionalWeakTable<VisualElement, ContextoBloque> contextos = new ConditionalWeakTable<VisualElement, ContextoBloque>();

        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat");
            if (ctx != null) contextos.Add(caja, ctx);
            Pintar(caja, b, false);
            return caja;
        }

        /// <summary>El servicio trae `texto` y `estado` al día: se repinta en su sitio.</summary>
        public bool Actualizar(VisualElement e, Dictionary<string, object> b) { Pintar(e, b, false); return true; }

        static void Pintar(VisualElement caja, Dictionary<string, object> b, bool recien)
        {
            caja.Clear();
            string estado = Json.Str(b, "estado"), cita = Json.Str(b, "cita");
            bool contestada = estado == "activa" || estado == "rechazada";
            var fila = NomosUI.Fila("fila-opcion");
            var control = NomosUI.Caja("col-control");
            control.Add(NomosUI.Icono("bookmark-plus"));
            var textos = NomosUI.Caja("col-texto");
            textos.Add(NomosUI.Texto(Json.Str(b, "texto"), "t-etiqueta"));
            if (!contestada && cita.Length > 0) textos.Add(NomosUI.Texto("«" + cita + "»", "t-detalle", "detalle-opcion"));
            fila.Add(control);
            fila.Add(textos);
            caja.Add(fila);
            if (contestada)
            {
                var hecha = Contestada(estado == "activa");
                caja.Add(hecha);
                if (recien) { hecha.AddToClassList("plegando"); hecha.schedule.Execute(() => hecha.RemoveFromClassList("plegando")).StartingIn(16); }
                return;
            }

            var pie = NomosUI.Fila("abajo-12");
            var aviso = NomosUI.Texto("", "aviso");
            aviso.style.display = DisplayStyle.None;
            Button no = null, si = null;
            void Contestar(string nuevo)
            {
                si.SetEnabled(false); no.SetEnabled(false);
                NomosServicio.Post("/reglas/" + Uri.EscapeDataString(Json.Str(b, "reglaId")), new Dictionary<string, object> { { "estado", nuevo } }, r =>
                {
                    if (r.Ok)
                    {
                        Pintar(caja, new Dictionary<string, object>(b) { ["estado"] = nuevo }, true);
                        if (contextos.TryGetValue(caja, out var ctx)) ctx.Refrescar?.Invoke();
                        return;
                    }
                    si.SetEnabled(true); no.SetEnabled(true);
                    aviso.text = "No se guardó tu respuesta: Nomos no responde. Vuelve a pulsar en un momento.";
                    aviso.style.display = DisplayStyle.Flex;
                });
            }
            no = NomosUI.Boton("No", () => Contestar("rechazada"));
            no.AddToClassList("sep-derecha");
            si = NomosUI.Boton("Guardar regla", () => Contestar("activa"), principal: true);
            si.tooltip = "Nomos la seguirá en este proyecto; la quitas desde Equipo";
            pie.Add(NomosUI.Caja("hueco"));
            pie.Add(no);
            pie.Add(si);
            caja.Add(pie);
            caja.Add(aviso);
        }

        static VisualElement Contestada(bool guardada)
        {
            var fila = NomosUI.Fila("abajo-8", "contestada");
            if (guardada)
            {
                fila.Add(NomosUI.Icono("circle-check", "i-ok"));
                fila.Add(NomosUI.Texto(Guardada, "sep-8"));
            }
            else fila.Add(NomosUI.Texto(NoSeGuarda, "faint"));
            return fila;
        }
    }
}
