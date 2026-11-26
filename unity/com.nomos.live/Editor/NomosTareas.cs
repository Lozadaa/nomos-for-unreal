using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// Tareas: tarjetas de una fila (título, estado con su punto, agente que la lleva y Empezar o Parar) agrupadas en Te esperan,
    /// En marcha, En cola y Hechas (plegada). Abrir una tarea es abrir su chat (docs/plan-tarea-chat.md): arriba qué pide y
    /// cuándo está hecha, plegado; debajo su conversación con lo que hace su agente. Esc o «Volver» lo cierran.
    /// </summary>
    public class NomosTareas
    {
        public readonly VisualElement Raiz = new VisualElement();
        readonly ScrollView lista = new ScrollView();
        readonly VisualElement detalle, cabeza;
        readonly Foldout pide;
        public readonly NomosCarga Carga;
        static List<Dictionary<string, object>> ultimas = new List<Dictionary<string, object>>();
        /// <summary>Cambia cada vez que llega otra lista (la conversación repinta sus chips con los títulos).</summary>
        public static int Version;
        string ultimo, abierta;
        bool hechasAbiertas;
        /// <summary>El chat de la tarea abierta (la misma conversación que la general, con otra fuente).</summary>
        internal NomosConversacion Chat { get; private set; }
        // lo que se pulsó y aún no confirmó el servicio: la fila lo enseña ya (respuesta inmediata)
        readonly Dictionary<string, string> pedido = new Dictionary<string, string>();

        public NomosTareas()
        {
            Raiz.AddToClassList("crece");
            Carga = new NomosCarga(Refrescar);
            Raiz.Add(Carga.LineaError);
            lista.AddToClassList("lista");
            Raiz.Add(lista);
            NomosUI.Fantasmas(lista.contentContainer, 5);
            detalle = NomosUI.Caja("detalle", "detalle-chat");
            var arriba = NomosUI.Fila("detalle-arriba");
            var volver = NomosUI.BotonIcono("chevron-left", "Volver", () => Volver(), "texto");
            volver.tooltip = "Volver a la lista (Esc)";
            arriba.Add(volver);
            arriba.Add(NomosUI.Caja("hueco"));
            detalle.Add(arriba);
            cabeza = NomosUI.Caja("cabeza-tarea");
            detalle.Add(cabeza);
            pide = new Foldout { text = "Qué pide y cuándo está hecha", value = false };
            pide.AddToClassList("pide");
            pide.Q<Toggle>()?.AddToClassList(NomosUI.Pulsable);
            detalle.Add(pide);
            Raiz.Add(detalle);
        }

        public void Refrescar()
        {
            NomosServicio.Get("/tasks", Recibir);
            Chat?.Refrescar();   // la línea viva y lo nuevo del chat abierto, al ritmo de la ventana (3 s)
        }

        /// <summary>Sin servicio no es un error (la fila de estado ya lo dice); 2xx se pinta (lista vacía = vacío); lo demás, error.</summary>
        public void Recibir(NomosServicio.Respuesta r)
        {
            if (r.SinServicio) return;
            if (r.Ok) Pintar(r.Texto); else Error();
        }

        /// <summary>Todas las tareas ya vistas.</summary>
        public static IReadOnlyList<Dictionary<string, object>> Todas() => ultimas;

        /// <summary>Se puede marcar como hecha desde la ventana: no está hecha y no tiene una run en marcha (Unity: todas directas).</summary>
        public static bool SePuedeMarcar(object t) => t != null && Json.Str(t, "state") != "done" && Json.Str(t, "turno", null) != "trabajando"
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
                    alTerminar?.Invoke(r.Codigo == 409 ? "No se pudo: ya está hecha o su agente está trabajando (párala antes)."
                        : "No se pudo marcar: Nomos no responde. Vuelve a probar en un momento.");
                }));
        }

        // ---------------- Empezar y Parar ----------------

        /// <summary>Qué se puede hacer con su agente: «empezar» (en cola), «parar» (trabaja, arranca o espera su turno) o null (hecha).</summary>
        public static string AccionDe(object t)
        {
            if (t == null || Json.Str(t, "state") == "done") return null;
            return string.IsNullOrEmpty(Json.Str(t, "turno", null)) ? "empezar" : "parar";
        }

        static string TextoAccion(object t) => AccionDe(t) == "empezar" ? "Empezar" : Json.Str(t, "turno") == "siguiente" ? "Quitar de la cola" : "Parar";

        static string AyudaAccion(object t) => AccionDe(t) == "empezar"
            ? "Arranca un agente para esta tarea. Si otra está en marcha, empieza al terminar esa."
            : Json.Str(t, "turno") == "siguiente" ? "Deja de esperar su turno; sigue en cola."
            : "Su agente se detiene y la tarea vuelve a la cola con una línea de por dónde iba.";

        /// <summary>POST /tasks/&lt;id&gt;/empezar o /parar; la fila cambia ya y se corrige con la respuesta.</summary>
        void Accion(Dictionary<string, object> t)
        {
            string id = Json.Str(t, "id"), que = AccionDe(t);
            if (que == null) return;
            pedido[id] = que == "empezar" ? "arrancando" : "parando";
            Repintar();
            NomosServicio.Post($"/tasks/{Uri.EscapeDataString(id)}/{que}", new Dictionary<string, object> { { "por", "persona" } }, r =>
            {
                if (!r.Ok)
                {
                    pedido.Remove(id);
                    Carga.Error();
                    Carga.LineaError.Q<Label>(className: "aviso").text = r.Codigo == 409 ? "No se pudo: esa tarea ya está hecha." : "No se pudo: Nomos no responde. Vuelve a probar en un momento.";
                    Repintar();
                    return;
                }
                Refrescar();
            });
        }

        /// <summary>El botón de Empezar o Parar (icono solo en la fila; con su palabra en el detalle).</summary>
        Button BotonAccion(Dictionary<string, object> t, bool conTexto)
        {
            string id = Json.Str(t, "id"), que = AccionDe(t);
            bool enCurso = pedido.ContainsKey(id);
            var b = NomosUI.BotonIcono(que == "empezar" ? "play" : "square", conTexto ? (enCurso ? (pedido[id] == "parando" ? "Parando…" : "Arrancando…") : TextoAccion(t)) : null,
                () => Accion(t), conTexto ? new[] { "accion-tarea" } : new[] { "solo-icono", "texto", "accion-fila" });
            if (conTexto && que == "empezar") b.AddToClassList("principal");
            b.name = "accion-" + que;
            b.tooltip = AyudaAccion(t);
            b.SetEnabled(!enCurso);
            // el clic en el botón no abre además la tarea
            b.RegisterCallback<ClickEvent>(e => e.StopPropagation());
            return b;
        }

        /// <summary>Con lo pulsado aún sin confirmar, la tarea ya se ve como quedará.</summary>
        Dictionary<string, object> ConPedido(Dictionary<string, object> t)
        {
            string id = Json.Str(t, "id");
            if (!pedido.TryGetValue(id, out var p)) return t;
            string turno = Json.Str(t, "turno", null);
            // el servicio ya lo refleja: lo pedido deja de mandar
            if (p == "arrancando" && !string.IsNullOrEmpty(turno) || p == "parando" && string.IsNullOrEmpty(turno)) { pedido.Remove(id); return t; }
            return new Dictionary<string, object>(t) { ["turno"] = p == "arrancando" ? "arrancando" : turno };
        }

        // ---------------- la lista ----------------

        /// <summary>Una tarea ya vista, o null (los bloques `tarea` del chat la pintan con esto).</summary>
        public static Dictionary<string, object> Buscar(string taskId) => ultimas.FirstOrDefault(t => Json.Str(t, "id") == taskId);

        public static string TituloDe(string taskId) => ultimas.FirstOrDefault(t => Json.Str(t, "id") == taskId) is var t && t != null ? Json.Str(t, "title") : null;

        /// <summary>Abiertas antes que hechas; la que trabaja primero, luego la siguiente; dentro, mayor prioridad y la más antigua.</summary>
        public static List<Dictionary<string, object>> Ordenar(List<object> tareas) =>
            tareas.OfType<Dictionary<string, object>>()
                .OrderBy(t => Json.Str(t, "state") == "done" ? 1 : 0)
                .ThenBy(t => Json.Str(t, "turno") == "trabajando" || Json.Str(t, "turno") == "arrancando" ? 0 : Json.Str(t, "turno") == "siguiente" ? 1 : 2)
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
            if (json != null && json == ultimo && pedido.Count == 0) { Carga.Bien(); return; }
            List<object> tareas;
            try { tareas = Json.Parse(json) as List<object> ?? throw new FormatException(); }
            catch (FormatException) { Error(); return; }
            ultimo = json;
            Carga.Bien();
            ultimas = Ordenar(tareas);
            Version++;
            Repintar();
        }

        void Repintar()
        {
            lista.Clear();
            if (ultimas.Count == 0)
            {
                lista.Add(NomosUI.Vacio("No hay tareas todavía.\nPídele algo a Nomos en Conversación y las verás aquí."));
                return;
            }
            var vistas = ultimas.Select(ConPedido).ToList();
            // «Te esperan» con el mismo criterio que el contador (teEspera del servicio)
            var grupos = vistas.GroupBy(t => Json.Bool(t, "teEspera") ? "Te esperan" : Grupo(NomosUI.EstadoDeTarea(t).clase)).ToDictionary(g => g.Key, g => g.ToList());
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
            fila.name = "tarea-" + id;
            var nombre = NomosUI.Texto(titulo, "corta", "titulo-tarea");
            fila.Add(nombre);
            var lado = NomosUI.Fila("lado-tarea");   // estado, agente y Empezar/Parar: siempre a la derecha; el título se recorta con «…»
            var estado = NomosUI.Fila();
            estado.Add(NomosUI.Punto(clase));
            estado.Add(NomosUI.Texto(palabra, "estado-palabra"));
            lado.Add(estado);
            // su agente solo mientras tiene turno (la ficha de /vivo/agentes va unos segundos por detrás al parar)
            var agente = string.IsNullOrEmpty(Json.Str(t, "turno", null)) ? null : NomosVivo.Agentes.Values.FirstOrDefault(a => a.taskId == id);
            if (agente != null) lado.Add(NomosUI.ChipAgente(agente));
            if (AccionDe(t) != null) lado.Add(BotonAccion(t, false));
            fila.Add(lado);
            string ahora = Json.Str(t, "ahora"), motivo = Json.Str(t, "motivo", null);
            fila.tooltip = string.Join("\n", new[] { titulo, ahora, motivo, "Clic o Enter: abrir su chat." }.Where(s => !string.IsNullOrEmpty(s)));
            NomosUI.Navegable(fila, () => AbrirDetalle(id));
            NomosUI.Menu(fila, m => Menu(m, t));
            return fila;
        }

        /// <summary>El clic derecho de una tarea (fila y detalle): lo que se puede hacer, y lo que no, apagado.</summary>
        void Menu(GenericMenu m, Dictionary<string, object> t)
        {
            string id = Json.Str(t, "id"), titulo = Json.Str(t, "title");
            if (abierta != id) m.AddItem(new GUIContent("Abrir su chat"), false, () => AbrirDetalle(id));
            if (AccionDe(t) == "empezar") m.AddItem(new GUIContent("Empezar"), false, () => Accion(t)); else m.AddDisabledItem(new GUIContent("Empezar"));
            if (AccionDe(t) == "parar") m.AddItem(new GUIContent(TextoAccion(t)), false, () => Accion(t)); else m.AddDisabledItem(new GUIContent("Parar"));
            m.AddSeparator("");
            if (SePuedeMarcar(t)) m.AddItem(new GUIContent("Marcar como hecha"), false, () => MarcarHecha(Raiz, id, titulo, motivo =>
            {
                if (motivo == null) Refrescar(); else { Carga.Error(); Carga.LineaError.Q<Label>(className: "aviso").text = motivo; }
            }));
            else m.AddDisabledItem(new GUIContent("Marcar como hecha"));
            m.AddItem(new GUIContent("Copiar su identificador"), false, () => EditorGUIUtility.systemCopyBuffer = id);
        }

        // ---------------- el chat de una tarea ----------------

        // el chat abierto sobrevive a la recarga de scripts que sigue a cada paso de un agente (si no, se cerraba solo)
        const string KAbierta = "nomos.tareas.abierta";

        /// <summary>Tras una recarga: vuelve a abrir el chat que estaba abierto.</summary>
        public void Restaurar()
        {
            string id = SessionState.GetString(KAbierta, "");
            if (id.Length > 0) AbrirDetalle(id);
        }

        public void AbrirDetalle(string taskId)
        {
            SessionState.SetString(KAbierta, taskId ?? "");
            if (abierta != taskId || Chat == null)
            {
                Chat?.Raiz.RemoveFromHierarchy();
                Chat = new NomosConversacion(NomosVentana.AbrirTarea, taskId);
                Chat.Raiz.AddToClassList("chat-tarea");
                detalle.Add(Chat.Raiz);
                Chat.Refrescar();
            }
            abierta = taskId;
            if (!ultimas.Any(t => Json.Str(t, "id") == taskId)) NomosServicio.Get("/tasks", Recibir);
            PintarDetalle();
            detalle.schedule.Execute(() => detalle.AddToClassList("abierto"));   // un fotograma después, para que se vea entrar
        }

        /// <summary>Cierra el detalle; false si no había ninguno abierto.</summary>
        public bool Volver()
        {
            if (abierta == null) return false;
            abierta = null;
            SessionState.EraseString(KAbierta);
            detalle.RemoveFromClassList("abierto");
            Chat?.Raiz.RemoveFromHierarchy();
            Chat = null;
            return true;
        }

        /// <summary>La cabecera del chat (título, estado, agente y Empezar/Parar) y lo que pide; el chat no se toca (no pierde lo que escribes).</summary>
        void PintarDetalle()
        {
            cabeza.Clear();
            pide.Clear();
            var t = ultimas.FirstOrDefault(x => Json.Str(x, "id") == abierta);
            if (t == null) { NomosUI.Fantasmas(cabeza, 1); return; }
            t = ConPedido(t);
            var (clase, palabra) = NomosUI.EstadoDeTarea(t);
            var linea = NomosUI.Fila("cabeza-fila");
            var titulo = NomosUI.Texto(Json.Str(t, "title"), "titulo-seccion", "corta");
            titulo.AddToClassList("crece");
            titulo.tooltip = Json.Str(t, "title") + "\nIdentificador: " + abierta;
            linea.Add(titulo);
            if (AccionDe(t) != null) linea.Add(BotonAccion(t, true));
            cabeza.Add(linea);
            var estado = NomosUI.Fila("abajo-8");
            estado.Add(NomosUI.Punto(clase));
            estado.Add(NomosUI.Texto(palabra, "dim", "sep-8"));
            var agente = string.IsNullOrEmpty(Json.Str(t, "turno", null)) ? null : NomosVivo.Agentes.Values.FirstOrDefault(a => a.taskId == abierta);
            if (agente != null) { var chip = NomosUI.ChipAgente(agente); chip.AddToClassList("sep-8"); estado.Add(chip); }
            cabeza.Add(estado);
            // por qué está en cola (parada, se le acabó el tiempo, te pregunta): una línea, entera al pasar el ratón
            string motivo = Json.Str(t, "turno", null) == null && Json.Str(t, "state") != "done" ? Json.Str(t, "ahora") : "";
            if (motivo.Length > 0) { var m = NomosUI.Texto(motivo, "t-detalle", "corta", "abajo-4"); m.tooltip = motivo; cabeza.Add(m); }
            NomosUI.Menu(cabeza, menu => Menu(menu, t));
            pide.Add(NomosUI.Texto(QueSePidio(Json.Str(t, "spec")), "t-detalle"));
            var criterios = Json.Lista(Json.De(t, "acceptance"));
            if (criterios.Count > 0)
            {
                pide.Add(NomosUI.Texto("Cuándo está hecha", "rotulo"));
                foreach (var c in criterios) pide.Add(NomosUI.Texto("· " + c, "t-detalle", "abajo-4"));
            }
        }
    }
}
