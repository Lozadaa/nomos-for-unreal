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

        void CreateGUI()
        {
            cabecera = new VisualElement();
            cabecera.style.paddingLeft = cabecera.style.paddingRight = 6;
            cabecera.style.paddingTop = cabecera.style.paddingBottom = 4;
            rootVisualElement.Add(cabecera);
            lista = new ScrollView();
            lista.style.flexGrow = 1;
            rootVisualElement.Add(lista);
            cabecera.Add(NomosUI.Texto(NomosServicio.Frase, tenue: true));
        }

        void Tick()
        {
            if (!visible || lista == null || EditorApplication.timeSinceStartup < proximo) return;
            proximo = EditorApplication.timeSinceStartup + Refresco;
            if (NomosServicio.Estado != NomosEstado.Listo)
            {
                cabecera.Clear();
                cabecera.Add(NomosUI.Texto(NomosServicio.Frase, tenue: true));
                lista.Clear();
                proximo = EditorApplication.timeSinceStartup + 2;
                return;
            }
            NomosServicio.Get("/team", (ok, equipo) =>
            {
                if (!ok) { Pintar(cabecera, lista, null, null, DateTime.UtcNow); return; }
                NomosServicio.Get("/leases", (ok2, reservas) => Pintar(cabecera, lista, equipo, ok2 ? reservas : "[]", DateTime.UtcNow));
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
                yo = yo, nombre = Json.Str(p, "name"), frente = Json.Str(p, "frente"), estado = Json.Str(p, "estado", "ausente"),
                haciendo = Json.Lista(Json.De(p, "haciendo")).Select(h => (Json.Str(h, "titulo"), Json.Str(h, "ahora"))).ToList(),
            };
            var senal = yo ? ahora : NomosUI.Fecha(Json.Str(p, "latido", Json.Str(p, "updatedAt")));
            f.senal = senal.HasValue ? NomosUI.Hace(senal.Value, ahora) : "";
            return f;
        }

        public static Color ColorDe(string estado) =>
            estado == "trabajando" ? new Color(0.3f, 0.8f, 0.35f) : estado == "conectado" ? new Color(0.95f, 0.7f, 0.2f) : new Color(0.55f, 0.55f, 0.55f);

        /// <summary>Pinta la cabecera y las filas; con el equipo apagado, solo el texto de apagado; con JSON ilegible, «No pude leer Nomos».</summary>
        public static void Pintar(VisualElement cabecera, VisualElement lista, string equipoJson, string reservasJson, DateTime ahora)
        {
            cabecera.Clear();
            lista.Clear();
            List<Fila> filas;
            try { filas = Filas(equipoJson, reservasJson, ahora); }
            catch (FormatException) { cabecera.Add(NomosUI.Texto("No pude leer Nomos", tenue: true)); return; }
            if (filas == null) { cabecera.Add(NomosUI.Texto(Apagado)); return; }
            int conectados = filas.Count(f => f.estado != "ausente");
            cabecera.Add(NomosUI.Texto($"{filas.Count} en el equipo · {conectados} {(conectados == 1 ? "conectado" : "conectados")}"));
            cabecera.Add(NomosUI.Texto("Sincronizado a las " + ahora.ToLocalTime().ToString("HH:mm"), tenue: true));
            foreach (var f in filas) lista.Add(Elemento(f));
        }

        static VisualElement Elemento(Fila f)
        {
            var caja = new VisualElement();
            caja.style.paddingLeft = caja.style.paddingRight = 6;
            caja.style.paddingTop = caja.style.paddingBottom = 4;
            caja.style.borderBottomWidth = 1;
            caja.style.borderBottomColor = new Color(0.5f, 0.5f, 0.5f, 0.3f);
            var arriba = NomosUI.Fila();
            var punto = NomosIconos.Imagen(NomosIconos.Punto(), 10, ColorDe(f.estado));
            punto.name = "punto-" + f.estado;
            punto.style.marginRight = 4;
            arriba.Add(punto);
            var nombre = NomosUI.Texto(f.yo ? f.nombre + " (tú)" : f.nombre, negrita: true);
            arriba.Add(nombre);
            if (f.frente.Length > 0) arriba.Add(NomosUI.Texto(" · " + f.frente, tenue: true));
            var hueco = new VisualElement();
            hueco.style.flexGrow = 1;
            arriba.Add(hueco);
            arriba.Add(NomosUI.Texto(f.senal, tenue: true));
            caja.Add(arriba);
            caja.Add(NomosUI.Texto(f.LineaHaciendo));
            if (f.choque != null)
            {
                var choque = NomosUI.Texto(f.choque);
                choque.style.color = new Color(0.95f, 0.6f, 0.2f);
                caja.Add(choque);
            }
            var avisos = new VisualElement();
            caja.Add(avisos);

            var tip = new List<string>();
            tip.AddRange(f.haciendo.Select(h => "· " + h.titulo + (h.ahora.Length > 0 ? " — " + h.ahora : "")));
            if (f.reservas.Count > 0)
                tip.Add("Reserva: " + string.Join(", ", f.reservas.Take(8).Select(Path.GetFileName)) + (f.reservas.Count > 8 ? $" y {f.reservas.Count - 8} más" : ""));
            if (f.build != null) tip.Add(f.build);
            if (!f.yo) tip.Add("Clic derecho: mandarle un recado o pedirle una tarea.");
            caja.tooltip = string.Join("\n", tip);

            if (!f.yo) NomosUI.Menu(caja, m =>
            {
                m.AddItem(new GUIContent("Mandarle un recado"), false, () => Pedir(avisos, "Recado para " + f.nombre, t =>
                    new Dictionary<string, object> { { "para", f.nombre }, { "texto", t } }, "/team/recados"));
                m.AddItem(new GUIContent("Pedirle una tarea"), false, () => Pedir(avisos, "Qué tarea le pides a " + f.nombre, t =>
                    new Dictionary<string, object> { { "para", f.nombre }, { "title", t.Length > 80 ? t.Substring(0, 80) : t }, { "que", t } }, "/team/tareas"));
            });
            return caja;
        }

        static void Pedir(VisualElement donde, string marcador, Func<string, Dictionary<string, object>> cuerpo, string ruta)
        {
            donde.Clear();
            TextField campo = null;
            campo = NomosUI.Caja(marcador, t => NomosServicio.Post(ruta, cuerpo(t), (ok, _) =>
            {
                donde.Clear();
                donde.Add(NomosUI.Texto(ok ? "Enviado." : "No llegó. Mira la conexión con GitHub.", tenue: true));
            }), () => donde.Clear());
            donde.Add(campo);
            campo.schedule.Execute(() => campo.Focus());
        }
    }
}
