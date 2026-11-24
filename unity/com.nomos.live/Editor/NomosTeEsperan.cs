using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// Te esperan: una tarjeta por cosa. Las Decisiones llevan sus opciones a la vista (la recomendada es el botón principal);
    /// lo que hay que aprobar lleva sus acciones en el clic derecho. Su cuenta va en el segmento y en la fila de estado.
    /// </summary>
    public class NomosTeEsperan
    {
        public const string ClaseRecomendada = "nomos-recomendada";
        public readonly VisualElement Raiz = new VisualElement();
        public readonly NomosCarga Carga;
        readonly ScrollView lista = new ScrollView();
        readonly VisualElement decisiones = new VisualElement(), aprobaciones = new VisualElement(), vacio;
        bool errorD, errorA, leidasD, leidasA;
        string ultimoD, ultimoA;
        int version = -1;
        int nDecisiones, nAprobaciones;
        public event Action<int> CuentaCambio;
        /// <summary>La de la ventana abierta: los bloques `decision` y `aprobacion` del chat se dibujan con ella.</summary>
        public static NomosTeEsperan Actual;
        public static readonly Dictionary<string, object> Decisiones = new Dictionary<string, object>(), Aprobaciones = new Dictionary<string, object>();

        public NomosTeEsperan()
        {
            Actual = this;
            Raiz.style.flexGrow = 1;
            Carga = new NomosCarga(Refrescar);
            Raiz.Add(Carga.Cabecera);
            Raiz.Add(Carga.LineaError);
            lista.AddToClassList("lista");
            Raiz.Add(lista);
            lista.Add(decisiones);
            lista.Add(aprobaciones);
            vacio = NomosUI.Vacio("Nada te espera.\nCuando Nomos necesite que decidas o apruebes algo, aparecerá aquí.");
            vacio.style.display = DisplayStyle.None;
            lista.Add(vacio);
            NomosUI.Fantasmas(decisiones, 3);
        }

        public int Cuenta => nDecisiones + nAprobaciones;

        public void Refrescar()
        {
            NomosServicio.Get("/decisions?state=open", RecibirDecisiones);
            NomosServicio.Get("/approvals", RecibirAprobaciones);
        }

        /// <summary>Sin servicio no es un error; 2xx se pinta (lista vacía = vacío); lo demás, error.</summary>
        public void RecibirDecisiones(NomosServicio.Respuesta r)
        {
            if (r.SinServicio) return;
            if (r.Ok) PintarDecisiones(r.Texto); else { errorD = true; Contar(); }
        }

        public void RecibirAprobaciones(NomosServicio.Respuesta r)
        {
            if (r.SinServicio) return;
            if (r.Ok) PintarAprobaciones(r.Texto); else { errorA = true; Contar(); }
        }

        public void PintarDecisiones(string json)
        {
            if (json != null && json == ultimoD && version == NomosTareas.Version) return;
            List<object> lista;
            try { lista = Json.Parse(json) as List<object> ?? throw new FormatException(); }
            catch (FormatException) { errorD = true; Contar(); return; }
            ultimoD = json;
            version = NomosTareas.Version;
            errorD = false;
            decisiones.Clear();
            nDecisiones = lista.Count;
            Decisiones.Clear();
            foreach (var d in lista) { decisiones.Add(Decision(d)); Decisiones[Json.Str(d, "id")] = d; }
            leidasD = true;
            Contar();
        }

        /// <summary>Una Decisión: de qué tarea viene, la pregunta y un botón por opción; pulsar resuelve al momento.</summary>
        public VisualElement Decision(object d)
        {
            var caja = NomosUI.Caja("tarjeta");
            string titulo = NomosTareas.TituloDe(Json.Str(d, "taskId"));
            caja.Add(NomosUI.Texto(titulo != null ? $"Sobre «{titulo}»" : "Nomos te pregunta", "contexto", "corta"));
            caja.Add(NomosUI.Texto(Json.Str(d, "reason"), "pregunta"));
            var opciones = NomosUI.Caja("opciones");
            var aviso = NomosUI.Texto("", "aviso");
            aviso.style.display = DisplayStyle.None;
            string id = Json.Str(d, "id");
            var lasOpciones = Json.Lista(Json.De(d, "options"));
            string laRecomendada = lasOpciones.Where(o => Json.Bool(o, "recommended")).Select(o => Json.Str(o, "label")).FirstOrDefault();
            foreach (var o in lasOpciones)
            {
                string optionId = Json.Str(o, "id");
                bool recomendada = Json.Bool(o, "recommended");
                var opcion = NomosUI.Caja("opcion");
                Button b = null;
                string etiqueta = Json.Str(o, "label");
                b = NomosUI.Boton(etiqueta, () =>
                {
                    // elegir otra que la recomendada no tiene vuelta atrás: se confirma
                    if (recomendada || laRecomendada == null) Resolver(id, optionId, opciones, opcion, aviso);
                    else NomosConfirmar.Pedir(Contenedor(caja), $"Vas a elegir «{etiqueta}» en vez de la recomendada («{laRecomendada}»). Nomos seguirá por ahí.",
                        "Elegir " + etiqueta, () => Resolver(id, optionId, opciones, opcion, aviso));
                }, principal: recomendada);
                b.tooltip = Json.Str(o, "description");
                opcion.Add(b);
                if (recomendada)
                {
                    b.AddToClassList(ClaseRecomendada);
                    opcion.Add(NomosUI.Texto("Recomendada", "recomendada-nota"));
                }
                opciones.Add(opcion);
            }
            caja.Add(opciones);
            caja.Add(aviso);
            return caja;
        }

        /// <summary>Respuesta inmediata: la opción queda marcada y las demás apagadas; si el servicio falla, se deshace con aviso.</summary>
        void Resolver(string id, string optionId, VisualElement opciones, VisualElement elegida, Label aviso)
        {
            elegida.AddToClassList("elegida");
            opciones.SetEnabled(false);
            aviso.style.display = DisplayStyle.None;
            NomosServicio.Post($"/decisions/{Uri.EscapeDataString(id)}/resolve", new Dictionary<string, object> { { "optionId", optionId }, { "by", "director" } },
                (ok, _) =>
                {
                    if (ok) { Refrescar(); return; }
                    elegida.RemoveFromClassList("elegida");
                    opciones.SetEnabled(true);
                    aviso.text = "No se guardó tu elección: Nomos no responde. Vuelve a pulsarla en un momento.";
                    aviso.style.display = DisplayStyle.Flex;
                });
        }

        public void PintarAprobaciones(string json)
        {
            if (json != null && json == ultimoA) return;
            object datos;
            try { datos = Json.Parse(json); if (Json.Obj(datos) == null) throw new FormatException(); }
            catch (FormatException) { errorA = true; Contar(); return; }
            ultimoA = json;
            errorA = false;
            aprobaciones.Clear();
            var pendientes = Json.Lista(Json.De(datos, "items")).Where(a => Json.Str(a, "state") == "pending").ToList();
            nAprobaciones = pendientes.Count;
            Aprobaciones.Clear();
            foreach (var a in pendientes) { aprobaciones.Add(Aprobacion(a)); Aprobaciones[Json.Str(a, "id")] = a; }
            leidasA = true;
            Contar();
        }

        public VisualElement Aprobacion(object a)
        {
            var caja = NomosUI.Caja("tarjeta");
            string id = Json.Str(a, "id"), tipo = Json.Str(a, "type");
            caja.Add(NomosUI.Texto(tipo == "baseline" ? "Una captura nueva para comparar" : tipo == "conflict" ? "Dos versiones del mismo archivo" : "Lista para que la apruebes", "contexto"));
            caja.Add(NomosUI.Texto(Json.Str(a, "title"), "pregunta"));
            string resumen = Json.Str(a, "summary");
            if (resumen.Length > 0) caja.Add(NomosUI.Texto(resumen, "dim", "abajo-4"));
            var foco = Json.Lista(Json.De(a, "focus")).Select(f => "· " + f).ToList();
            if (foco.Count > 0)
            {
                caja.Add(NomosUI.Texto("En qué fijarte", "rotulo"));
                foreach (var f in foco) caja.Add(NomosUI.Texto(f, "abajo-4"));
            }
            var cambios = new VisualElement();
            string acciones = tipo == "conflict" ? "quedarte con tu versión o con la suya" : tipo == "baseline" ? "aprobarla o rechazarla" : "aprobarla o pedir cambios";
            caja.tooltip = $"Clic derecho: {acciones}.";
            string ruta = $"/approvals/{Uri.EscapeDataString(id)}/";
            Action<string, object> hacer = (accion, cuerpo) =>
            {
                caja.SetEnabled(false);   // respuesta inmediata
                NomosServicio.Post(ruta + accion, cuerpo ?? new Dictionary<string, object>(), (ok, _) =>
                {
                    if (ok) { Refrescar(); return; }
                    caja.SetEnabled(true);
                    cambios.Clear();
                    cambios.Add(NomosUI.Texto("No se guardó: Nomos no responde. Inténtalo otra vez en un momento.", "aviso"));
                });
            };
            Action pedirCambios = () =>
            {
                cambios.Clear();
                TextField campo = null;
                campo = NomosUI.Campo("Qué hay que cambiar (Enter envía, Esc cancela)", t => NomosConfirmar.Pedir(Contenedor(caja),
                    "La tarea vuelve a quien la hizo con tus cambios y deja de estar lista para aprobar.", "Pedir cambios",
                    () => hacer("changes", new Dictionary<string, object> { { "text", t } })), () => cambios.Clear(), varias: true);
                cambios.Add(campo);
                campo.schedule.Execute(() => campo.Focus());
            };
            if (tipo == "task")   // aquí las acciones son el contenido, como las opciones de una Decisión
            {
                var botones = NomosUI.Caja("opciones");
                var aprobar = NomosUI.Boton("Aprobar", () => hacer("approve", null), principal: true);
                aprobar.AddToClassList("sep-derecha");
                botones.Add(aprobar);
                botones.Add(NomosUI.Boton("Pedir cambios", pedirCambios));
                caja.Add(botones);
                caja.tooltip = "";
            }
            caja.Add(cambios);
            NomosUI.Menu(caja, m =>
            {
                if (tipo == "conflict")
                {
                    m.AddItem(new GUIContent("Quedarme con mi versión"), false, () => hacer("keep", new Dictionary<string, object> { { "side", "mine" } }));
                    m.AddItem(new GUIContent("Quedarme con la suya"), false, () => hacer("keep", new Dictionary<string, object> { { "side", "theirs" } }));
                    return;
                }
                m.AddItem(new GUIContent("Aprobar"), false, () => hacer("approve", null));
                if (tipo == "baseline") m.AddItem(new GUIContent("Rechazar"), false, () => hacer("reject", null));
                else m.AddItem(new GUIContent("Pedir cambios…"), false, () => pedirCambios());
            });
            return caja;
        }

        /// <summary>Donde se abre una confirmación: la ventana entera si ya está en un panel.</summary>
        internal static VisualElement Contenedor(VisualElement e) => e.panel?.visualTree ?? e;

        void Contar()
        {
            bool error = errorD || errorA;
            if (error) Carga.Error(); else if (leidasD && leidasA) Carga.Bien();
            if (error && !(leidasD || leidasA)) decisiones.Clear();
            vacio.style.display = leidasD && leidasA && !error && Cuenta == 0 ? DisplayStyle.Flex : DisplayStyle.None;
            CuentaCambio?.Invoke(Cuenta);
        }
    }
}
