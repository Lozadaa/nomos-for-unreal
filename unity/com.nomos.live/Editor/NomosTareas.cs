using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// Tareas: tarjetas de una fila (título, estado con su punto, agente que la lleva) agrupadas en Te esperan, En marcha,
    /// En cola y Hechas (plegada). El detalle entra desde la derecha; Esc o «Volver» lo cierran.
    /// </summary>
    public class NomosTareas
    {
        public readonly VisualElement Raiz = new VisualElement();
        readonly ScrollView lista = new ScrollView();
        readonly VisualElement detalle;
        public readonly NomosCarga Carga;
        static List<Dictionary<string, object>> ultimas = new List<Dictionary<string, object>>();
        /// <summary>Cambia cada vez que llega otra lista (la conversación repinta sus chips con los títulos).</summary>
        public static int Version;
        string ultimo, abierta;
        bool hechasAbiertas;

        public NomosTareas()
        {
            Raiz.style.flexGrow = 1;
            Carga = new NomosCarga(Refrescar);
            Raiz.Add(Carga.LineaError);
            lista.AddToClassList("lista");
            Raiz.Add(lista);
            NomosUI.Fantasmas(lista.contentContainer, 5);
            detalle = NomosUI.Caja("detalle");
            Raiz.Add(detalle);
        }

        public void Refrescar() => NomosServicio.Get("/tasks", Recibir);

        /// <summary>Sin servicio no es un error (la fila de estado ya lo dice); 2xx se pinta (lista vacía = vacío); lo demás, error.</summary>
        public void Recibir(NomosServicio.Respuesta r)
        {
            if (r.SinServicio) return;
            if (r.Ok) Pintar(r.Texto); else Error();
        }

        /// <summary>El título de una tarea ya vista (para los chips de la conversación); null si no se conoce.</summary>
        /// <summary>Todas las tareas ya vistas.</summary>
        public static IReadOnlyList<Dictionary<string, object>> Todas() => ultimas;

        /// <summary>Se puede marcar como hecha desde la ventana: no está hecha y no tiene una run en marcha (Unity: todas directas).</summary>
        public static bool SePuedeMarcar(object t) => t != null && Json.Str(t, "state") != "done"
            && !NomosVivo.Agentes.Values.Any(a => a.taskId == Json.Str(t, "id") && a.rol != "director");

        /// <summary>
        /// «Marcar como hecha» (POST /tasks/&lt;id&gt;/hecha con por: persona), tras su confirmación. `alTerminar` recibe null si
        /// fue bien o el motivo en llano si no (409: ya hecha o con una run viva).
        /// </summary>
        public static void MarcarHecha(VisualElement donde, string id, string titulo, Action<string> alTerminar)
        {
            if (string.IsNullOrEmpty(id)) { alTerminar?.Invoke("No encuentro esa tarea en la lista: recarga y vuelve a probar."); return; }
            NomosConfirmar.Pedir(NomosTeEsperan.Contenedor(donde), $"«{titulo}» pasa a hecha y Nomos deja de llevarla.", "Marcar como hecha", () =>
                NomosServicio.Post($"/tasks/{Uri.EscapeDataString(id)}/hecha", new Dictionary<string, object> { { "por", "persona" } }, r =>
                {
                    if (r.Ok) { alTerminar?.Invoke(null); return; }
                    alTerminar?.Invoke(r.Codigo == 409 ? "No se pudo: ya está hecha o alguien la está haciendo ahora."
                        : "No se pudo marcar: Nomos no responde. Vuelve a probar en un momento.");
                }));
        }

        /// <summary>Una tarea ya vista, o null (los bloques `tarea` del chat la pintan con esto).</summary>
        public static Dictionary<string, object> Buscar(string taskId) => ultimas.FirstOrDefault(t => Json.Str(t, "id") == taskId);

        public static string TituloDe(string taskId) => ultimas.FirstOrDefault(t => Json.Str(t, "id") == taskId) is var t && t != null ? Json.Str(t, "title") : null;

        /// <summary>Abiertas antes que hechas; dentro, mayor prioridad primero y luego la más antigua.</summary>
        public static List<Dictionary<string, object>> Ordenar(List<object> tareas) =>
            tareas.OfType<Dictionary<string, object>>()
                .OrderBy(t => Json.Str(t, "state") == "done" ? 1 : 0)
                .ThenByDescending(t => Json.Num(t, "priority"))
                .ThenBy(t => Json.Str(t, "createdAt"), StringComparer.Ordinal)
                .ToList();

        void Error()
        {
            Carga.Error();
            if (ultimo == null) lista.Clear();
            lista.Query<Label>(className: "vacio").ForEach(l => l.RemoveFromHierarchy());   // un vacío viejo mentiría
        }

        public void Pintar(string json)
        {
            if (json != null && json == ultimo) return;
            List<object> tareas;
            try { tareas = Json.Parse(json) as List<object> ?? throw new FormatException(); }
            catch (FormatException) { Error(); return; }
            ultimo = json;
            Carga.Bien();
            ultimas = Ordenar(tareas);
            Version++;
            lista.Clear();
            if (ultimas.Count == 0)
            {
                lista.Add(NomosUI.Vacio("No hay tareas todavía.\nPídele algo a Nomos en Conversación y las verás aquí."));
                return;
            }
            // «Te esperan» con el mismo criterio que el contador (teEspera del servicio)
            var grupos = ultimas.GroupBy(t => Json.Bool(t, "teEspera") ? "Te esperan" : Grupo(NomosUI.EstadoDeTarea(t).clase)).ToDictionary(g => g.Key, g => g.ToList());
            foreach (var nombre in new[] { "Te esperan", "En marcha", "En cola" })
            {
                if (!grupos.TryGetValue(nombre, out var filas)) continue;
                lista.Add(NomosUI.Texto(nombre, "rotulo"));
                foreach (var t in filas) lista.Add(Fila(t));
            }
            if (grupos.TryGetValue("Hechas", out var hechas))
            {
                var plegable = new Foldout { text = $"Hechas ({hechas.Count})", value = hechasAbiertas };
                plegable.Q<Toggle>()?.AddToClassList(NomosUI.Pulsable);
                plegable.RegisterValueChangedCallback(e => { if (e.target == plegable) hechasAbiertas = e.newValue; });
                foreach (var t in hechas) plegable.Add(Fila(t));
                lista.Add(plegable);
            }
            if (abierta != null) PintarDetalle();
        }

        /// <summary>La sección «Qué» de la spec; si no la tiene, su primer párrafo (como el panel web).</summary>
        public static string QueSePidio(string spec)
        {
            var que = System.Text.RegularExpressions.Regex.Match(spec ?? "", @"^## Qué\s*\n([\s\S]*?)(?=^## |\z)", System.Text.RegularExpressions.RegexOptions.Multiline);
            if (que.Success && que.Groups[1].Value.Trim().Length > 0) return que.Groups[1].Value.Trim();
            return (spec ?? "").Trim().Split(new[] { "\n\n" }, StringSplitOptions.None)[0].Trim();
        }

        static string Grupo(string clase) => clase == "e-toca" ? "Te esperan" : clase == "e-ok" ? "Hechas" : clase == "e-cola" ? "En cola" : "En marcha";

        VisualElement Fila(Dictionary<string, object> t)
        {
            string id = Json.Str(t, "id"), titulo = Json.Str(t, "title");
            var (clase, palabra) = NomosUI.EstadoDeTarea(t);
            var fila = NomosUI.Caja("tarjeta", "fila-tarea");
            var nombre = NomosUI.Texto(titulo, "corta", "titulo-tarea");
            fila.Add(nombre);
            var lado = NomosUI.Fila("lado-tarea");   // estado y agente: bajan juntos a otra línea si el título no cabe
            var estado = NomosUI.Fila();
            estado.Add(NomosUI.Punto(clase));
            estado.Add(NomosUI.Texto(palabra, "estado-palabra"));
            lado.Add(estado);
            var agente = NomosVivo.Agentes.Values.FirstOrDefault(a => a.taskId == id);
            if (agente != null) lado.Add(NomosUI.ChipAgente(agente));
            fila.Add(lado);
            // el título manda: si con el estado y el agente al lado no cabe entero, estos bajan a una segunda línea
            fila.RegisterCallback<GeometryChangedEvent>(_ =>
            {
                float titulo = nombre.MeasureTextSize(nombre.text, 0, VisualElement.MeasureMode.Undefined, 0, VisualElement.MeasureMode.Undefined).x;
                fila.EnableInClassList("dos-lineas", titulo + lado.layout.width + 8 > fila.contentRect.width);
            });
            string ahora = Json.Str(t, "ahora"), motivo = Json.Str(t, "motivo", null);
            fila.tooltip = string.Join("\n", new[] { titulo, ahora, motivo, "Clic o Enter: ver el detalle." }.Where(s => !string.IsNullOrEmpty(s)));
            NomosUI.Navegable(fila, () => AbrirDetalle(id));
            NomosUI.Menu(fila, m =>
            {
                m.AddItem(new GUIContent("Ver el detalle"), false, () => AbrirDetalle(id));
                if (SePuedeMarcar(t)) m.AddItem(new GUIContent("Marcar como hecha"), false, () => MarcarHecha(Raiz, id, titulo, motivo =>
                {
                    if (motivo == null) Refrescar(); else { Carga.Error(); Carga.LineaError.Q<Label>(className: "aviso").text = motivo; }
                }));
                else m.AddDisabledItem(new GUIContent("Marcar como hecha"));
                m.AddItem(new GUIContent("Copiar su identificador"), false, () => EditorGUIUtility.systemCopyBuffer = id);
            });
            return fila;
        }

        public void AbrirDetalle(string taskId)
        {
            abierta = taskId;
            if (!ultimas.Any(t => Json.Str(t, "id") == taskId)) Refrescar();
            PintarDetalle();
            detalle.schedule.Execute(() => detalle.AddToClassList("abierto"));   // un fotograma después, para que se vea entrar
        }

        /// <summary>Cierra el detalle; false si no había ninguno abierto.</summary>
        public bool Volver()
        {
            if (abierta == null) return false;
            abierta = null;
            detalle.RemoveFromClassList("abierto");
            return true;
        }

        void PintarDetalle()
        {
            detalle.Clear();
            var volver = NomosUI.BotonIcono("chevron-left", "Volver", () => Volver(), "texto");
            volver.tooltip = "Volver a la lista (Esc)";
            volver.style.alignSelf = Align.FlexStart;
            detalle.Add(volver);
            var t = ultimas.FirstOrDefault(x => Json.Str(x, "id") == abierta);
            var cuerpo = new ScrollView();
            cuerpo.AddToClassList("detalle-cuerpo");
            detalle.Add(cuerpo);
            if (t == null) { NomosUI.Fantasmas(cuerpo.contentContainer, 3); return; }
            var (clase, palabra) = NomosUI.EstadoDeTarea(t);
            cuerpo.Add(NomosUI.Texto(Json.Str(t, "title"), "titulo-seccion"));
            var estado = NomosUI.Fila("abajo-8");
            estado.Add(NomosUI.Punto(clase));
            estado.Add(NomosUI.Texto(palabra, "dim"));
            cuerpo.Add(estado);
            string ahora = Json.Str(t, "ahora");
            if (ahora.Length > 0) cuerpo.Add(NomosUI.Texto(ahora, "abajo-4"));
            var agente = NomosVivo.Agentes.Values.FirstOrDefault(a => a.taskId == abierta);
            if (agente != null) { var chip = NomosUI.ChipAgente(agente); chip.AddToClassList("abajo-8"); chip.style.alignSelf = Align.FlexStart; cuerpo.Add(chip); }
            cuerpo.Add(NomosUI.Texto("Lo que pide", "rotulo"));
            cuerpo.Add(NomosUI.Texto(QueSePidio(Json.Str(t, "spec"))));
            var criterios = Json.Lista(Json.De(t, "acceptance"));
            if (criterios.Count > 0)
            {
                cuerpo.Add(NomosUI.Texto("Cuándo está hecha", "rotulo"));
                foreach (var c in criterios) cuerpo.Add(NomosUI.Texto("· " + c, "abajo-4"));
            }
            cuerpo.tooltip = "Identificador: " + abierta;
        }
    }
}
