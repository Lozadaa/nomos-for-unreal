using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEditor;
using UnityEditor.UIElements;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// `ajuste`: un valor de tanteo que la persona mueve en vivo. Etiqueta y cifra (mono, con su unidad) en una fila; debajo
    /// el deslizador a todo el ancho (o un ColorField) y el chip del objeto. Cada cambio se escribe en el objeto con Undo (un
    /// arrastre es un solo Ctrl+Z); a los 600 ms del último, POST …/bloques/&lt;id&gt;/ajuste, que no despierta al director.
    /// El valor inicial es el del objeto. Clic derecho: «Volver al valor inicial». Si no se puede, control apagado y el motivo.
    /// </summary>
    public class BloqueAjuste : IBloque
    {
        public const string NoEncuentro = "No encuentro ";

        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            string ruta = Json.Str(b, "rutaObjeto"), etiqueta = Json.Str(b, "etiqueta"), unidad = Json.Str(b, "unidad");
            float min = (float)Json.Num(b, "min", 0), max = (float)Json.Num(b, "max", 1), paso = (float)Json.Num(b, "paso", 0);
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat");
            var cabeza = NomosUI.Fila("cabeza-ajuste");
            cabeza.Add(NomosUI.Texto(etiqueta, "t-etiqueta", "crece"));
            var cifra = NomosUI.Texto("", "cifra-ajuste");
            cabeza.Add(cifra);
            caja.Add(cabeza);

            var go = NomosVivo.Buscar(ruta);
            string motivo = null;
            Parametro p = null;
            var partes = ruta.Trim('/').Split('/');
            if (go == null) motivo = NoEncuentro + partes[partes.Length - 1];
            else NomosParametros.Resolver(go, Json.Str(b, "parametro"), out p, out motivo);

            string nombreUndo = "Nomos · ajuste de " + etiqueta;
            bool arrastrando = false;
            int grupo = -1;
            IVisualElementScheduledItem envio = null;
            void Avisar(object valor)
            {
                envio?.Pause();
                envio = caja.schedule.Execute(() => NomosServicio.Post(
                    $"/messages/{Uri.EscapeDataString(ctx?.MessageId ?? "")}/bloques/{Uri.EscapeDataString(Json.Str(b, "id"))}/ajuste",
                    new Dictionary<string, object> { { "valor", valor } }));
                envio.StartingIn(600);
            }
            void Realzar()
            {
                cifra.AddToClassList("realce");
                cifra.schedule.Execute(() => cifra.RemoveFromClassList("realce")).StartingIn(120);
            }
            // fuera de un arrastre, cada cambio (teclado, menú) es su propio Ctrl+Z
            void Registrar()
            {
                if (!arrastrando) Undo.IncrementCurrentGroup();
                Undo.SetCurrentGroupName(nombreUndo);
                Undo.RecordObject(p.Destino, nombreUndo);
            }

            VisualElement control;
            Action volver = null;
            if (p != null && p.EsColor)
            {
                var campo = new ColorField { value = p.LeerColor(), showEyeDropper = false };
                Color inicial = campo.value;
                cifra.text = "#" + ColorUtility.ToHtmlStringRGB(inicial);
                campo.RegisterValueChangedCallback(e =>
                {
                    Registrar();
                    p.EscribirColor(e.newValue);
                    cifra.text = "#" + ColorUtility.ToHtmlStringRGB(e.newValue);
                    Realzar();
                    Avisar(cifra.text);
                });
                volver = () => campo.value = inicial;
                control = campo;
            }
            else
            {
                var slider = new Slider(min, max);
                float inicial = p != null ? p.Leer() : min;
                slider.SetValueWithoutNotify(inicial);
                cifra.text = Cifra(inicial, paso, unidad);
                slider.RegisterValueChangedCallback(e =>
                {
                    if (p == null) return;
                    float v = paso > 0 ? Mathf.Clamp(min + Mathf.Round((e.newValue - min) / paso) * paso, min, max) : e.newValue;
                    if (!Mathf.Approximately(v, e.newValue)) slider.SetValueWithoutNotify(v);
                    Registrar();
                    p.Escribir(v);
                    cifra.text = Cifra(v, paso, unidad);
                    Realzar();
                    Avisar((double)v);
                });
                // un arrastre entero, un solo grupo de Undo
                slider.RegisterCallback<PointerDownEvent>(_ => { arrastrando = true; Undo.IncrementCurrentGroup(); grupo = Undo.GetCurrentGroup(); }, TrickleDown.TrickleDown);
                EventCallback<EventBase> soltar = _ =>
                {
                    if (!arrastrando) return;
                    arrastrando = false;
                    Undo.CollapseUndoOperations(grupo);
                };
                slider.RegisterCallback<PointerUpEvent>(e => soltar(e), TrickleDown.TrickleDown);
                slider.RegisterCallback<PointerCaptureOutEvent>(e => soltar(e));
                volver = () => slider.value = inicial;
                control = slider;
            }
            control.AddToClassList("control-ajuste");
            control.AddToClassList(NomosUI.Pulsable);
            caja.Add(control);

            if (motivo != null)
            {
                control.SetEnabled(false);
                cifra.text = "";
                caja.Add(NomosUI.Texto(motivo, "t-detalle", "motivo-ajuste"));
            }
            else
            {
                caja.Add(new BloqueObjeto().Crear(ctx, new Dictionary<string, object> { { "ruta", ruta }, { "etiqueta", go.name } }));
                control.tooltip = "Mueve el valor en la escena; Ctrl+Z lo deshace. Clic derecho: volver al valor inicial.";
            }
            NomosUI.Menu(caja, m =>
            {
                if (motivo == null) m.AddItem(new GUIContent("Volver al valor inicial"), false, () => volver());
                else m.AddDisabledItem(new GUIContent("Volver al valor inicial"));
            });
            return caja;
        }

        /// <summary>«52°», «1,25 m»: cifra con coma y con los decimales que pide el paso.</summary>
        public static string Cifra(float v, float paso, string unidad)
        {
            string formato = paso >= 1 ? "0" : paso >= 0.1f ? "0.0" : "0.##";
            string n = v.ToString(formato, CultureInfo.InvariantCulture).Replace('.', ',');
            return n + (string.IsNullOrEmpty(unidad) ? "" : unidad == "°" || unidad == "%" ? unidad : " " + unidad);
        }

        /// <summary>Mientras se arrastra no se recrea: el valor bueno es el del objeto, no el que trae el JSON.</summary>
        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => true;
    }
}
