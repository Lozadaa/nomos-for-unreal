using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// Te esperan: las Decisiones abiertas (un botón por opción, la recomendada resaltada) y lo pendiente de aprobar
    /// (acciones en el clic derecho). Su cuenta va en el segmento.
    /// </summary>
    public class NomosTeEsperan
    {
        public const string ClaseRecomendada = "nomos-recomendada";
        public readonly VisualElement Raiz = new ScrollView();
        readonly VisualElement decisiones = new VisualElement(), aprobaciones = new VisualElement();
        int nDecisiones, nAprobaciones;
        public event Action<int> CuentaCambio;

        public NomosTeEsperan()
        {
            Raiz.style.flexGrow = 1;
            Raiz.Add(decisiones);
            Raiz.Add(aprobaciones);
        }

        public int Cuenta => nDecisiones + nAprobaciones;

        public void Refrescar()
        {
            NomosServicio.Get("/decisions?state=open", (ok, texto) => PintarDecisiones(ok ? texto : null));
            NomosServicio.Get("/approvals", (ok, texto) => PintarAprobaciones(ok ? texto : null));
        }

        public void PintarDecisiones(string json)
        {
            List<object> lista;
            try { lista = Json.Parse(json) as List<object> ?? throw new FormatException(); }
            catch (FormatException) { NomosConversacion.NoPude(decisiones); return; }
            decisiones.Clear();
            nDecisiones = lista.Count;
            foreach (var d in lista) decisiones.Add(Decision(d));
            Contar();
        }

        /// <summary>Una Decisión: su motivo y un botón por opción; pulsar resuelve con POST /decisions/&lt;id&gt;/resolve.</summary>
        public VisualElement Decision(object d)
        {
            var caja = Caja();
            caja.Add(NomosUI.Texto("Decisión", tenue: true));
            caja.Add(NomosUI.Texto(Json.Str(d, "reason"), negrita: true));
            var opciones = NomosUI.Fila();
            opciones.style.flexWrap = Wrap.Wrap;
            string id = Json.Str(d, "id");
            foreach (var o in Json.Lista(Json.De(d, "options")))
            {
                string optionId = Json.Str(o, "id");
                var b = new Button(() => Resolver(id, optionId)) { text = Json.Str(o, "label"), tooltip = Json.Str(o, "description") };
                if (Json.Bool(o, "recommended"))
                {
                    b.AddToClassList(ClaseRecomendada);
                    b.style.unityFontStyleAndWeight = FontStyle.Bold;
                    var acento = EditorGUIUtility.isProSkin ? new Color(0.24f, 0.49f, 0.9f) : new Color(0.16f, 0.4f, 0.85f);
                    b.style.borderTopColor = b.style.borderBottomColor = b.style.borderLeftColor = b.style.borderRightColor = acento;
                    b.style.borderTopWidth = b.style.borderBottomWidth = b.style.borderLeftWidth = b.style.borderRightWidth = 2;
                    b.tooltip = "Recomendada. " + b.tooltip;
                }
                opciones.Add(b);
            }
            caja.Add(opciones);
            return caja;
        }

        void Resolver(string id, string optionId) =>
            NomosServicio.Post($"/decisions/{Uri.EscapeDataString(id)}/resolve", new Dictionary<string, object> { { "optionId", optionId }, { "by", "director" } },
                (ok, _) => { if (ok) Refrescar(); });

        public void PintarAprobaciones(string json)
        {
            object datos;
            try { datos = Json.Parse(json); if (Json.Obj(datos) == null) throw new FormatException(); }
            catch (FormatException) { NomosConversacion.NoPude(aprobaciones); return; }
            aprobaciones.Clear();
            var pendientes = Json.Lista(Json.De(datos, "items")).Where(a => Json.Str(a, "state") == "pending").ToList();
            nAprobaciones = pendientes.Count;
            foreach (var a in pendientes) aprobaciones.Add(Aprobacion(a));
            if (nDecisiones + nAprobaciones == 0 && decisiones.childCount == 0) aprobaciones.Add(NomosConversacion.Vacio("Nada te espera."));
            Contar();
        }

        VisualElement Aprobacion(object a)
        {
            var caja = Caja();
            string id = Json.Str(a, "id"), tipo = Json.Str(a, "type");
            caja.Add(NomosUI.Texto(tipo == "baseline" ? "Línea base por aprobar" : tipo == "conflict" ? "Conflicto por resolver" : "Por aprobar", tenue: true));
            caja.Add(NomosUI.Texto(Json.Str(a, "title"), negrita: true));
            var cambios = new VisualElement();
            caja.Add(cambios);
            var foco = Json.Lista(Json.De(a, "focus")).Select(f => "· " + f);
            string acciones = tipo == "conflict" ? "Quedarme con la mía o con la suya" : tipo == "baseline" ? "Aprobar o Rechazar" : "Aprobar o Pedir cambios";
            caja.tooltip = string.Join("\n", new[] { Json.Str(a, "summary") }.Concat(foco).Append("Clic derecho: " + acciones + ".").Where(s => s.Length > 0));
            string ruta = $"/approvals/{Uri.EscapeDataString(id)}/";
            Action<string, object> hacer = (accion, cuerpo) => NomosServicio.Post(ruta + accion, cuerpo ?? new Dictionary<string, object>(), (ok, _) => { if (ok) Refrescar(); });
            NomosUI.Menu(caja, m =>
            {
                if (tipo == "conflict")
                {
                    m.AddItem(new GUIContent("Quedarme con la mía"), false, () => hacer("keep", new Dictionary<string, object> { { "side", "mine" } }));
                    m.AddItem(new GUIContent("Quedarme con la suya"), false, () => hacer("keep", new Dictionary<string, object> { { "side", "theirs" } }));
                    return;
                }
                m.AddItem(new GUIContent("Aprobar"), false, () => hacer("approve", null));
                if (tipo == "baseline") m.AddItem(new GUIContent("Rechazar"), false, () => hacer("reject", null));
                else m.AddItem(new GUIContent("Pedir cambios"), false, () =>
                {
                    cambios.Clear();
                    TextField campo = null;
                    campo = NomosUI.Caja("Qué hay que cambiar", t => hacer("changes", new Dictionary<string, object> { { "text", t } }), () => cambios.Clear());
                    cambios.Add(campo);
                    campo.schedule.Execute(() => campo.Focus());
                });
            });
            return caja;
        }

        void Contar() => CuentaCambio?.Invoke(Cuenta);

        static VisualElement Caja()
        {
            var c = new VisualElement();
            c.style.marginLeft = c.style.marginRight = 6;
            c.style.marginTop = 6;
            c.style.paddingBottom = 6;
            c.style.borderBottomWidth = 1;
            c.style.borderBottomColor = new Color(0.5f, 0.5f, 0.5f, 0.3f);
            return c;
        }
    }
}
