using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// `pregunta`: botones de radio (casillas con `varias`), la recomendada con «Recomendada» en faint, «Otra cosa» con
    /// `libre`, y Enviar, que se enciende al elegir. Contestada, se pliega a lo elegido con su marca y no se cambia.
    /// Flechas entre opciones, Enter envía.
    /// </summary>
    public class BloquePregunta : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat");
            caja.Add(NomosUI.Texto(Json.Str(b, "pregunta"), "pregunta"));
            var respuesta = Json.De(b, "respuesta");
            if (respuesta != null) { caja.Add(Contestada(respuesta)); return caja; }

            bool varias = Json.Bool(b, "varias");
            var elegidas = new List<string>();
            var opciones = NomosUI.Caja("lista-opciones", "abajo-8");
            var enviar = NomosUI.Boton("Enviar", null, principal: true);
            enviar.SetEnabled(false);
            TextField otra = null;
            var campos = new List<BaseBoolField>();
            var aviso = NomosUI.Texto("", "aviso");
            aviso.style.display = DisplayStyle.None;

            void Actualizar() => enviar.SetEnabled(elegidas.Count > 0 || !string.IsNullOrWhiteSpace(otra?.value));
            void Enviar()
            {
                if (!enviar.enabledSelf) return;
                caja.SetEnabled(false);   // respuesta inmediata; se deshace si falla
                NomosBloques.Contestar(ctx, Json.Str(b, "id"), elegidas.ToList(), otra?.value, ok =>
                {
                    if (ok) return;
                    caja.SetEnabled(true);
                    aviso.text = "No se envió tu respuesta: Nomos no responde. Vuelve a pulsar Enviar en un momento.";
                    aviso.style.display = DisplayStyle.Flex;
                });
            }

            foreach (var o in Json.Lista(Json.De(b, "opciones")))
            {
                string id = Json.Str(o, "id");
                var fila = NomosUI.Caja("opcion-pregunta");
                BaseBoolField campo = varias ? new Toggle() : (BaseBoolField)new RadioButton();
                campo.text = Json.Str(o, "etiqueta");
                campo.AddToClassList(NomosUI.Pulsable);
                campo.name = "opcion-" + id;
                campo.RegisterValueChangedCallback(e =>
                {
                    if (e.newValue && !elegidas.Contains(id))
                    {
                        if (!varias) { elegidas.Clear(); foreach (var r in campos) if (r != campo) r.SetValueWithoutNotify(false); }
                        elegidas.Add(id);
                    }
                    if (!e.newValue) elegidas.Remove(id);
                    Actualizar();
                });
                // flechas entre opciones (Tab también llega)
                campo.RegisterCallback<KeyDownEvent>(e =>
                {
                    int i = campos.IndexOf(campo) + (e.keyCode == KeyCode.DownArrow ? 1 : e.keyCode == KeyCode.UpArrow ? -1 : 0);
                    if (i != campos.IndexOf(campo) && i >= 0 && i < campos.Count) { campos[i].Focus(); e.StopPropagation(); }
                });
                campos.Add(campo);
                fila.Add(campo);
                string detalle = Json.Str(o, "detalle");
                if (detalle.Length > 0) fila.Add(NomosUI.Texto(detalle, "dim", "apoyo", "detalle-opcion"));
                if (Json.Bool(o, "recomendada")) fila.Add(NomosUI.Texto("Recomendada", "recomendada-nota", "detalle-opcion"));
                opciones.Add(fila);
            }
            caja.Add(opciones);
            if (Json.Bool(b, "libre"))
            {
                otra = NomosUI.Campo("Otra cosa", _ => Enviar());
                otra.RegisterValueChangedCallback(_ => Actualizar());
                caja.Add(otra);
            }
            enviar.clicked += Enviar;
            caja.RegisterCallback<KeyDownEvent>(e => { if (e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter) Enviar(); });
            var pie = NomosUI.Fila("abajo-12");
            pie.Add(NomosUI.Caja("hueco"));
            pie.Add(enviar);
            caja.Add(pie);
            caja.Add(aviso);
            return caja;
        }

        /// <summary>Lo elegido, con su marca; ya no se puede cambiar.</summary>
        static VisualElement Contestada(object respuesta)
        {
            var fila = NomosUI.Fila("abajo-8", "contestada");
            fila.Add(NomosUI.Icono("circle-check", "i-ok"));
            fila.Add(NomosUI.Texto("Elegiste " + Json.Str(respuesta, "texto"), "sep-8"));
            return fila;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
