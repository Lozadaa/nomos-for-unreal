using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// La ventana «Nomos Equipo», aparte de la de Nomos: una fila por persona (tú primero, luego trabajando, conectado y ausente),
    /// lo que hace ahora, hace cuánto dio señal y el aviso de choque de reservas. Refresca cada 15 s solo mientras se ve.
    /// Va como mucho un minuto por detrás: el equipo se sincroniza por la rama nomos/equipo.
    /// </summary>
    public class NomosEquipo : EditorWindow
    {
        const string KPosicion = "nomos.equipo.posicion";
        const double Refresco = 15;
        public const string Apagado = "El equipo está apagado en este proyecto. Se enciende con `nomos team init`";
        static readonly string[] Orden = { "trabajando", "conectado", "ausente" };

        public class Fila
        {
            public bool yo;
            public string nombre, frente, estado, senal, choque;
            public List<(string titulo, string ahora)> haciendo = new List<(string, string)>();
            public List<string> reservas = new List<string>();
            public string build;

            public string LineaHaciendo => haciendo.Count == 0 ? "Sin nada en marcha"
                : haciendo[0].titulo + (haciendo[0].ahora.Length > 0 ? " · " + haciendo[0].ahora : "") + (haciendo.Count > 1 ? $" y {haciendo.Count - 1} más" : "");
        }

        VisualElement cabecera, lista;
        bool visible;
        double proximo;

        [MenuItem("Window/Nomos Equipo")]
        public static void Abrir()
        {
            if (!NomosServicio.EsEditorDePersona) return;
            if (HasOpenInstances<NomosEquipo>()) { GetWindow<NomosEquipo>().Focus(); return; }
            var w = CreateInstance<NomosEquipo>();
            w.titleContent = new GUIContent("Nomos Equipo");
            w.minSize = new Vector2(280, 240);
            w.position = NomosVentana.Guardada(KPosicion, new Vector2(360, 560));
            w.Show();
        }

        void OnEnable() => EditorApplication.update += Tick;

        void OnDisable()
        {
            EditorApplication.update -= Tick;
            if (!docked) NomosVentana.Guardar(KPosicion, position);
        }

        void OnBecameVisible() { visible = true; proximo = 0; }
        void OnBecameInvisible() => visible = false;

        string ultimo;

        void CreateGUI()
        {
            var raiz = NomosUI.Aplicar(rootVisualElement);
            cabecera = NomosUI.Caja("cabecera");
            raiz.Add(cabecera);
            lista = new ScrollView();
            lista.AddToClassList("lista");
            raiz.Add(lista);
            cabecera.Add(NomosUI.Texto("Tu equipo", "titulo-ventana"));
            NomosUI.Fantasmas(lista.contentContainer, 3);
        }

        void Tick()
        {
            if (!visible || lista == null || EditorApplication.timeSinceStartup < proximo) return;
            proximo = EditorApplication.timeSinceStartup + Refresco;
            if (NomosServicio.Estado != NomosEstado.Listo)
            {
                ultimo = null;
                cabecera.Clear();
                cabecera.Add(NomosUI.Texto(NomosServicio.Frase, "titulo-ventana"));
                cabecera.Add(NomosUI.Texto("Para ver a tu equipo, arranca Nomos desde la ventana Nomos (Window > Nomos).", "dim", "abajo-4"));
                lista.Clear();
                proximo = EditorApplication.timeSinceStartup + 2;
                return;
            }
            NomosServicio.Get("/team", (ok, equipo) =>
            {
                if (!ok) { cabecera.Clear(); cabecera.Add(NomosUI.Texto(NomosConversacion.NoPudeLeer, "aviso")); return; }
                NomosServicio.Get("/leases", (ok2, reservas) => NomosServicio.Get("/reglas", (ok3, reglas) =>
                {
                    var clave = equipo + "\n" + reservas + "\n" + reglas;
                    if (clave == ultimo) return;   // sin cambios: nada se mueve
                    ultimo = clave;
                    Pintar(cabecera, lista, equipo, ok2 ? reservas : "[]", DateTime.UtcNow, ok3 ? reglas : null);
                }));
            });
        }

        /// <summary>Las filas en orden; null si el equipo está apagado. Lanza FormatException si el JSON no se lee.</summary>
        public static List<Fila> Filas(string equipoJson, string reservasJson, DateTime ahora)
        {
            var equipo = Json.Parse(equipoJson);
            if (Json.Obj(equipo) == null) throw new FormatException();
            var me = Json.De(equipo, "me");
            if (me == null) return null;
            var mias = new HashSet<string>(Json.Lista(Json.Parse(reservasJson ?? "[]")).Select(r => Json.Str(r, "path")).Where(p => p.Length > 0));
            var filas = new List<Fila> { Persona(me, true, ahora) };
            filas[0].reservas = mias.ToList();
            foreach (var p in Json.Lista(Json.De(equipo, "peers")))
            {
                var f = Persona(p, false, ahora);
                f.reservas = Json.Lista(Json.De(p, "leases")).Select(l => Json.Str(l, "path")).Where(x => x.Length > 0).ToList();
                var compartidas = f.reservas.Where(mias.Contains).ToList();
                if (compartidas.Count > 0)
                    f.choque = "también reserva " + Path.GetFileName(compartidas[0]) + (compartidas.Count > 1 ? $" y {compartidas.Count - 1} más" : "");
                var build = Json.De(p, "build");
                if (build != null)
                {
                    var cuando = NomosUI.Fecha(Json.Str(build, "at"));
                    string commit = Json.Str(build, "commit");
                    f.build = "Última build: " + (commit.Length > 7 ? commit.Substring(0, 7) : commit) + (cuando.HasValue ? ", " + NomosUI.Hace(cuando.Value, ahora) : "");
                }
                filas.Add(f);
            }
            return filas.Take(1).Concat(filas.Skip(1)
                .OrderBy(f => Array.IndexOf(Orden, f.estado) is var i && i >= 0 ? i : Orden.Length)
                .ThenBy(f => f.nombre, StringComparer.CurrentCultureIgnoreCase)).ToList();
        }

        static Fila Persona(object p, bool yo, DateTime ahora)
        {
            var f = new Fila
            {
                yo = yo, nombre = Json.Str(p, "name"), frente = Json.Str(p, "frente"),
                haciendo = Json.Lista(Json.De(p, "haciendo")).Select(h => (Json.Str(h, "titulo"), Json.Str(h, "ahora"))).ToList(),
            };
            var senal = yo ? ahora : NomosUI.Fecha(Json.Str(p, "latido", Json.Str(p, "updatedAt")));
            // tú: lo que dice tu servicio; los demás: su latido con los umbrales de service/src/presencia.ts (no el campo present)
            f.estado = yo ? Json.Str(p, "estado", "conectado") : Presencia(senal, ahora, f.haciendo.Count > 0);
            f.senal = senal.HasValue ? NomosUI.Hace(senal.Value, ahora) : "";
            return f;
        }

        public const double TrabajandoSeg = 90, ConectadoSeg = 10 * 60;

        /// <summary>Menos de 90 s con algo en marcha: trabajando; menos de 10 min: conectado; más o sin latido: ausente.</summary>
        public static string Presencia(DateTime? latido, DateTime ahora, bool conTareas)
        {
            if (!latido.HasValue) return "ausente";
            double edad = (ahora - latido.Value).TotalSeconds;
            if (!(edad < ConectadoSeg)) return "ausente";
            return conTareas && edad < TrabajandoSeg ? "trabajando" : "conectado";
        }

        public static string ClaseDe(string estado) => estado == "trabajando" ? "e-run" : estado == "conectado" ? "e-ok" : "e-cola";
        public static string PalabraDe(string estado) => estado == "trabajando" ? "Trabajando" : estado == "conectado" ? "Conectado" : "Ausente";

        /// <summary>Pinta la cabecera y las filas; con el equipo apagado, cómo encenderlo; con JSON ilegible, qué pasó.</summary>
        public static void Pintar(VisualElement cabecera, VisualElement lista, string equipoJson, string reservasJson, DateTime ahora, string reglasJson = null)
        {
            cabecera.Clear();
            lista.Clear();
            List<Fila> filas;
            try { filas = Filas(equipoJson, reservasJson, ahora); }
            catch (FormatException) { cabecera.Add(NomosUI.Texto(NomosConversacion.NoPudeLeer, "aviso")); return; }
            if (filas == null)
            {
                cabecera.Add(NomosUI.Texto("Trabajas en solitario", "titulo-ventana"));
                var tarjeta = NomosUI.Caja("tarjeta");
                tarjeta.Add(NomosUI.Texto(Apagado));
                tarjeta.Add(NomosUI.Texto("Cuando lo enciendas, aquí verás quién está conectado y en qué trabaja cada uno.", "dim", "abajo-8"));
                lista.Add(tarjeta);
                Reglas(lista, reglasJson);
                return;
            }
            int conectados = filas.Count(f => f.estado != "ausente");
            cabecera.Add(NomosUI.Texto($"{filas.Count} en el equipo · {NomosUI.Cuenta(conectados, "conectado", "conectados")}", "titulo-ventana"));
            var sinc = NomosUI.Fila("abajo-4");
            sinc.Add(NomosUI.Texto("Sincronizado a las ", "faint"));
            sinc.Add(NomosUI.Texto(ahora.ToLocalTime().ToString("HH:mm"), "faint", "mono"));
            sinc.tooltip = "El equipo se sincroniza cada minuto: lo que ves puede ir hasta un minuto por detrás.";
            cabecera.Add(sinc);
            foreach (var f in filas) lista.Add(Elemento(f));
            Reglas(lista, reglasJson);
        }

        /// <summary>
        /// Al final, las reglas que guardó la persona (GET /reglas, `activas`): bookmark y el texto; la cita en el tooltip;
        /// clic derecho «Quitar regla». Sin reglas (o sin poder leerlas), la sección no se dibuja.
        /// </summary>
        public static void Reglas(VisualElement lista, string reglasJson)
        {
            List<object> activas;
            try { activas = Json.Lista(Json.De(Json.Parse(reglasJson ?? "{}"), "activas")); }
            catch (FormatException) { return; }
            if (activas.Count == 0) return;
            lista.Add(NomosUI.Texto("Reglas", "rotulo"));
            foreach (var r in activas)
            {
                string id = Json.Str(r, "id"), cita = Json.Str(r, "cita");
                var fila = NomosUI.Fila("tarjeta", "fila-opcion", "regla");
                fila.name = "regla-" + id;
                var control = NomosUI.Caja("col-control");
                control.Add(NomosUI.Icono("bookmark"));
                fila.Add(control);
                fila.Add(NomosUI.Texto(Json.Str(r, "texto"), "t-etiqueta", "crece"));
                fila.tooltip = (cita.Length > 0 ? "«" + cita + "»\n" : "") + "Clic derecho: quitar la regla.";
                NomosUI.Menu(fila, m => m.AddItem(new GUIContent("Quitar regla"), false, () =>
                    // quitar = rechazarla: sale de docs/nomos-reglas.md y no se vuelve a proponer
                    NomosServicio.Post("/reglas/" + Uri.EscapeDataString(id), new Dictionary<string, object> { { "estado", "rechazada" } }, (ok, _) =>
                    {
                        if (ok) fila.RemoveFromHierarchy();
                        else fila.Add(NomosUI.Texto("No se quitó: Nomos no responde.", "aviso"));
                    })));
                lista.Add(fila);
            }
        }

        static VisualElement Elemento(Fila f)
        {
            var caja = NomosUI.Caja("tarjeta", "persona");
            var arriba = NomosUI.Fila();
            var punto = NomosUI.Punto(ClaseDe(f.estado));
            punto.name = "punto-" + f.estado;
            arriba.Add(punto);
            arriba.Add(NomosUI.Texto(f.yo ? f.nombre + " (tú)" : f.nombre, "semi"));
            if (f.frente.Length > 0) arriba.Add(NomosUI.Texto(" · " + f.frente, "dim", "corta"));
            arriba.Add(NomosUI.Caja("hueco"));
            arriba.Add(NomosUI.Texto(PalabraDe(f.estado) + " · ", "faint"));
            arriba.Add(NomosUI.Texto(f.senal, "faint"));
            caja.Add(arriba);
            var haciendo = NomosUI.Texto(f.LineaHaciendo, "corta", "abajo-4");
            if (f.haciendo.Count == 0) haciendo.AddToClassList("dim");
            caja.Add(haciendo);
            if (f.choque != null) caja.Add(NomosUI.Texto(f.choque, "choque"));
            var avisos = new VisualElement();
            caja.Add(avisos);

            var tip = new List<string>();
            tip.AddRange(f.haciendo.Select(h => "· " + h.titulo + (h.ahora.Length > 0 ? " — " + h.ahora : "")));
            if (f.reservas.Count > 0)
                tip.Add("Reserva: " + string.Join(", ", f.reservas.Take(8).Select(Path.GetFileName)) + (f.reservas.Count > 8 ? $" y {f.reservas.Count - 8} más" : ""));
            if (f.build != null) tip.Add(f.build);
            if (!f.yo) tip.Add("Clic derecho: mandarle un recado o pedirle una tarea.");
            caja.tooltip = string.Join("\n", tip);
            NomosUI.Navegable(caja, null);

            if (!f.yo) NomosUI.Menu(caja, m =>
            {
                m.AddItem(new GUIContent("Mandarle un recado…"), false, () => Pedir(avisos, $"Qué le dices a {f.nombre} (Enter envía)", t =>
                    new Dictionary<string, object> { { "para", f.nombre }, { "texto", t } }, "/team/recados"));
                m.AddItem(new GUIContent("Pedirle una tarea…"), false, () => Pedir(avisos, $"Qué le pides a {f.nombre} (Enter envía)", t =>
                    new Dictionary<string, object> { { "para", f.nombre }, { "title", t.Length > 80 ? t.Substring(0, 80) : t }, { "que", t } }, "/team/tareas"));
            });
            return caja;
        }

        static void Pedir(VisualElement donde, string marcador, Func<string, Dictionary<string, object>> cuerpo, string ruta)
        {
            donde.Clear();
            TextField campo = null;
            campo = NomosUI.Campo(marcador, t =>
            {
                donde.Clear();
                donde.Add(NomosUI.Texto("Enviando…", "faint", "abajo-4"));   // respuesta inmediata
                NomosServicio.Post(ruta, cuerpo(t), (ok, _) =>
                {
                    donde.Clear();
                    donde.Add(NomosUI.Texto(ok ? "Enviado." : "No llegó. Nomos no pudo hablar con GitHub: revisa la conexión e inténtalo otra vez.", ok ? "faint" : "aviso", "abajo-4"));
                });
            }, () => donde.Clear(), varias: true);
            donde.Add(campo);
            campo.schedule.Execute(() => campo.Focus());
        }
    }
}
