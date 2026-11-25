using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using NUnit.Framework;
using UnityEditor;
using UnityEngine.TestTools;
using UnityEngine.UIElements;

namespace Nomos.Live.Tests
{
    /// <summary>Un servicio de mentira: responde JSON fijo por ruta (sin cuerpo de petición) en 127.0.0.1.</summary>
    public sealed class ServicioFalso : IDisposable
    {
        readonly TcpListener oyente = new TcpListener(IPAddress.Loopback, 0);
        public readonly Dictionary<string, string> Respuestas = new Dictionary<string, string>();
        public readonly List<string> Pedidas = new List<string>();
        /// <summary>Milisegundos de espera antes de responder a una ruta (para las peticiones largas).</summary>
        public readonly Dictionary<string, int> Retrasos = new Dictionary<string, int>();
        public int Puerto => ((IPEndPoint)oyente.LocalEndpoint).Port;

        public ServicioFalso()
        {
            oyente.Start();
            new Thread(Atender) { IsBackground = true }.Start();
        }

        void Atender()
        {
            while (true)
            {
                TcpClient c;
                try { c = oyente.AcceptTcpClient(); } catch { return; }
                ThreadPool.QueueUserWorkItem(_ => Responder(c));
            }
        }

        void Responder(TcpClient c)
        {
            try
            {
                using (c)
                using (var s = c.GetStream())
                {
                    var buf = new byte[65536];
                    int n = s.Read(buf, 0, buf.Length);
                    var cabecera = Encoding.UTF8.GetString(buf, 0, n).Split('\n')[0].Split(' ');
                    string ruta = cabecera.Length > 1 ? cabecera[1] : "/";
                    lock (Pedidas) Pedidas.Add(cabecera[0] + " " + ruta);
                    string cuerpo;
                    int retraso;
                    lock (Respuestas)
                    {
                        cuerpo = Respuestas.TryGetValue(ruta.Split('?')[0], out var r) ? r : "{}";
                        retraso = Retrasos.TryGetValue(ruta.Split('?')[0], out var ms) ? ms : 0;
                    }
                    if (retraso > 0) Thread.Sleep(retraso);
                    var bytes = Encoding.UTF8.GetBytes(cuerpo);
                    var resp = Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {bytes.Length}\r\nConnection: close\r\n\r\n");
                    s.Write(resp, 0, resp.Length);
                    s.Write(bytes, 0, bytes.Length);
                }
            }
            catch (Exception) { }   // el cliente cortó (fin de una prueba): nada que hacer
        }

        public void Dispose() => oyente.Stop();
    }

    public class VentanaTests
    {
        string raiz;

        [SetUp]
        public void Preparar()
        {
            raiz = Path.Combine(Path.GetTempPath(), "nomos-vivo-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(raiz);
            NomosServicio.RaizPruebas = raiz;
            NomosServicio.Reiniciar();
        }

        [TearDown]
        public void Limpiar()
        {
            NomosServicio.RaizPruebas = null;
            NomosServicio.Reiniciar();
            try { Directory.Delete(raiz, true); } catch (IOException) { }
        }

        static IEnumerator Esperar(Func<bool> hecho, double segundos)
        {
            double fin = EditorApplication.timeSinceStartup + segundos;
            while (!hecho() && EditorApplication.timeSinceStartup < fin) yield return null;
        }

        internal static void EscribirServicio(string raiz, int puerto)
        {
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            Directory.CreateDirectory(Path.Combine(raiz, ".nomos"));
            File.WriteAllText(Path.Combine(raiz, ".nomos", "service.json"), $"{{\"pid\":1,\"port\":{puerto},\"token\":\"t\",\"startedAt\":\"x\"}}");
        }

        [Test]
        public void Servicio_SinToolsNomos_EsSinNomos()
        {
            NomosEstado? estado = null;
            NomosServicio.Comprobar(e => estado = e);
            Assert.AreEqual(NomosEstado.SinNomos, estado);
        }

        [Test]
        public void Servicio_SinServiceJson_EsParado()
        {
            Directory.CreateDirectory(Path.Combine(raiz, "Tools", "Nomos"));
            NomosEstado? estado = null;
            NomosServicio.Comprobar(e => estado = e);
            Assert.AreEqual(NomosEstado.Parado, estado);
        }

        [UnityTest]
        public IEnumerator Servicio_PuertoCerrado_EsParadoEnMenosDe3s()
        {
            var l = new TcpListener(IPAddress.Loopback, 0);
            l.Start();
            int puerto = ((IPEndPoint)l.LocalEndpoint).Port;
            l.Stop();
            EscribirServicio(raiz, puerto);
            NomosEstado? estado = null;
            double t0 = EditorApplication.timeSinceStartup;
            NomosServicio.Comprobar(e => estado = e);
            yield return Esperar(() => estado.HasValue, 5);
            Assert.AreEqual(NomosEstado.Parado, estado);
            Assert.Less(EditorApplication.timeSinceStartup - t0, 3.0);
        }

        [UnityTest]
        public IEnumerator Servicio_ConHealth_EsListoYLlamaConToken()
        {
            using (var falso = new ServicioFalso())
            {
                falso.Respuestas["/health"] = "{\"ok\":true}";
                falso.Respuestas["/tasks"] = "[]";
                EscribirServicio(raiz, falso.Puerto);
                NomosEstado? estado = null;
                NomosServicio.Comprobar(e => estado = e);
                yield return Esperar(() => estado.HasValue, 5);
                Assert.AreEqual(NomosEstado.Listo, estado);
                string respuesta = null;
                NomosServicio.Get("/tasks", (ok, texto) => respuesta = ok ? texto : "fallo");
                yield return Esperar(() => respuesta != null, 5);
                Assert.AreEqual("[]", respuesta);
            }
        }

        [UnityTest]
        public IEnumerator Servicio_UnaLecturaQueCaducaSeRepiteSolaYNomosSigueListo()
        {
            using (var falso = new ServicioFalso())
            {
                falso.Respuestas["/health"] = "{\"ok\":true}";
                falso.Respuestas["/tasks"] = "[1]";
                EscribirServicio(raiz, falso.Puerto);
                NomosEstado? estado = null;
                NomosServicio.Comprobar(e => estado = e);
                yield return Esperar(() => estado.HasValue, 5);
                // el editor estuvo parado: la primera petición caduca (tarda 3 s con un plazo de 1); la repetida ya no tarda
                lock (falso.Respuestas) falso.Retrasos["/tasks"] = 3000;
                int antes = NomosServicio.Recuperadas;
                string respuesta = null;
                NomosServicio.Get("/tasks", (ok, texto) => respuesta = ok ? texto : "fallo", 1);
                yield return Esperar(() => { lock (falso.Pedidas) return falso.Pedidas.Contains("GET /tasks"); }, 5);
                lock (falso.Respuestas) falso.Retrasos.Remove("/tasks");
                yield return Esperar(() => respuesta != null, 8);
                Assert.AreEqual("[1]", respuesta, "quien pidió recibe los datos, no un error");
                Assert.AreEqual(antes + 1, NomosServicio.Recuperadas);
                Assert.AreEqual(NomosEstado.Listo, NomosServicio.Estado, "un fallo suelto no da a Nomos por caído");
            }
        }

        [UnityTest]
        public IEnumerator Servicio_LaMismaLecturaEnVueloNoSeRepite()
        {
            using (var falso = new ServicioFalso())
            {
                falso.Respuestas["/health"] = "{\"ok\":true}";
                falso.Respuestas["/tasks"] = "[2]";
                lock (falso.Respuestas) falso.Retrasos["/tasks"] = 400;
                EscribirServicio(raiz, falso.Puerto);
                NomosEstado? estado = null;
                NomosServicio.Comprobar(e => estado = e);
                yield return Esperar(() => estado.HasValue, 5);
                var respuestas = new List<string>();
                for (int i = 0; i < 3; i++) NomosServicio.Get("/tasks", (ok, texto) => respuestas.Add(ok ? texto : "fallo"));
                yield return Esperar(() => respuestas.Count == 3, 5);
                CollectionAssert.AreEqual(new[] { "[2]", "[2]", "[2]" }, respuestas, "los tres reciben la respuesta");
                lock (falso.Pedidas) Assert.AreEqual(1, falso.Pedidas.Count(p => p == "GET /tasks"), "pero al servicio solo llegó una");
            }
        }

        [Test]
        public void Hilo_real_una_tarjeta_por_tarea_que_carga_y_la_que_no_esta_lo_dice()
        {
            // GET /tasks y GET /messages tal cual del recorrido real (ciclo/6): salían dos «Cargando la tarea…»
            const string datos = "Packages/com.nomos.live/Tests/Editor/Datos/";
            new NomosTareas().Pintar(File.ReadAllText(datos + "tareas-recorrido.json"));
            var tarea = NomosTareas.Buscar("f5623ce5-a3a5-4da6-a7ea-10c8c490e8a2");
            Assert.IsNotNull(tarea, "la tarea del recorrido está en la lista de Tareas");
            var c = new NomosConversacion(null);
            c.Pintar(File.ReadAllText(datos + "mensajes-recorrido.json"));
            var tarjetas = c.Raiz.Query(className: "tarjeta-tarea").ToList();
            Assert.AreEqual(1, tarjetas.Count, "una tarjeta por tarea y mensaje");
            Assert.AreEqual("Cubo que gira con espacio", tarjetas[0].Q<Label>(className: "titulo").text);
            var falta = NomosBloques.Dibujar(new ContextoBloque { MessageId = "m" }, Json.Parse(@"{""tipo"":""tarea"",""id"":""b"",""taskId"":""no-existe""}"));
            Assert.AreEqual(BloqueTarea.NoEncuentro, falta.Q<Label>(className: "titulo").text);
        }

        [Test]
        public void Hilo_real_la_tarjeta_se_pone_al_dia_si_la_tarea_llega_despues()
        {
            // la ventana pinta el mensaje antes de que /tasks traiga la tarea recién creada; el siguiente refresco la completa
            const string datos = "Packages/com.nomos.live/Tests/Editor/Datos/";
            new NomosTareas().Pintar("[]");
            var c = new NomosConversacion(null);
            string mensajes = File.ReadAllText(datos + "mensajes-recorrido.json");
            c.Pintar(mensajes);
            Assert.AreEqual(BloqueTarea.NoEncuentro, c.Raiz.Q(className: "tarjeta-tarea").Q<Label>(className: "titulo").text);
            new NomosTareas().Pintar(File.ReadAllText(datos + "tareas-recorrido.json"));
            c.Pintar(mensajes);   // el mismo JSON: el sondeo de 3 s
            Assert.AreEqual("Cubo que gira con espacio", c.Raiz.Q(className: "tarjeta-tarea").Q<Label>(className: "titulo").text);
        }

        [Test]
        public void Datos_TareasAbiertasAntesQueHechas()
        {
            var tareas = (List<object>)Json.Parse(@"[
                {""id"":""a"",""title"":""Hecha"",""state"":""done"",""priority"":9,""createdAt"":""1""},
                {""id"":""b"",""title"":""Baja"",""state"":""pendiente"",""priority"":0,""createdAt"":""2""},
                {""id"":""c"",""title"":""Alta"",""state"":""implementando"",""priority"":5,""createdAt"":""3""}]");
            CollectionAssert.AreEqual(new[] { "c", "b", "a" }, NomosTareas.Ordenar(tareas).Select(t => Json.Str(t, "id")).ToArray());
        }

        [Test]
        public void Datos_DecisionConTresOpciones_TresBotonesYLaRecomendadaResaltada()
        {
            var d = Json.Parse(@"{""id"":""d1"",""reason"":""¿Qué hacemos?"",""options"":[
                {""id"":""x"",""label"":""Uno"",""description"":""a""},
                {""id"":""y"",""label"":""Dos"",""description"":""b"",""recommended"":true},
                {""id"":""z"",""label"":""Tres"",""description"":""c""}]}");
            var botones = new NomosTeEsperan().Decision(d).Query<Button>().ToList();
            Assert.AreEqual(3, botones.Count);
            CollectionAssert.AreEqual(new[] { "Dos" }, botones.Where(b => b.ClassListContains(NomosTeEsperan.ClaseRecomendada)).Select(b => b.text).ToArray());
        }

        [Test]
        public void Datos_JsonMalFormado_DiceNoPudeLeerNomos()
        {
            var tareas = new NomosTareas();
            tareas.Pintar("{esto no es json");
            Assert.IsTrue(tareas.Raiz.Query<Label>().ToList().Any(l => l.text.StartsWith("No pude leer Nomos")));
            Assert.IsTrue(tareas.Carga.HayError);
            var espera = new NomosTeEsperan();
            espera.PintarDecisiones(null);
            Assert.IsTrue(espera.Carga.HayError);
        }

        // Las respuestas reales de un Nomos sin nada (comprobadas contra el servicio del dueño), tal cual: vacío, no error.
        static NomosServicio.Respuesta R(string texto, long codigo = 200) => new NomosServicio.Respuesta { Codigo = codigo, Texto = texto };
        static bool Dice(VisualElement e, string inicio) => e.Query<Label>().ToList().Any(l => l.text.StartsWith(inicio) && l.style.display != DisplayStyle.None);

        [Test]
        public void Estados_TareasVacias_EsVacioNoError()
        {
            var t = new NomosTareas();
            t.Recibir(R("[]"));
            Assert.IsFalse(t.Carga.HayError);
            Assert.IsTrue(Dice(t.Raiz, "No hay tareas todavía"));
        }

        [Test]
        public void Estados_TeEsperanVacio_EsVacioNoError()
        {
            var e = new NomosTeEsperan();
            e.RecibirDecisiones(R("[]"));
            e.RecibirAprobaciones(R("{\"pending\":0,\"items\":[],\"general\":[]}"));
            Assert.IsFalse(e.Carga.HayError);
            Assert.IsTrue(Dice(e.Raiz, "Nada te espera"));
            Assert.AreEqual(0, e.Cuenta);
        }

        [Test]
        public void Estados_ConversacionVacia_EsVacioNoError()
        {
            var c = new NomosConversacion(null);
            c.Recibir(R("[]"));
            Assert.IsFalse(c.Carga.HayError);
            Assert.IsTrue(Dice(c.Raiz, "Todavía no le has pedido nada a Nomos"));
        }

        [Test]
        public void Estados_AgentesVacios_SinAgentesNiError()
        {
            NomosVivo.Vaciar();
            Assert.DoesNotThrow(() => NomosVivo.LeerAgentes("[]"));
            Assert.AreEqual(0, NomosVivo.Agentes.Count);
        }

        [Test]
        public void Estados_EquipoApagado_NoEsError()
        {
            var cabecera = new VisualElement();
            var lista = new VisualElement();
            NomosEquipo.Pintar(cabecera, lista, "{\"github\":false,\"me\":null,\"peers\":[]}", "[]", DateTime.UtcNow);
            Assert.IsTrue(Dice(lista, NomosEquipo.Apagado));
            Assert.IsFalse(Dice(cabecera, "No pude leer Nomos"));
        }

        [Test]
        public void Estados_SinServicioNoPintaError_Un500OJsonRotoSi()
        {
            var t = new NomosTareas();
            t.Recibir(new NomosServicio.Respuesta { SinServicio = true });
            Assert.IsFalse(t.Carga.HayError, "sin servicio lo dice la fila de estado, no la sección");
            Assert.IsTrue(t.Raiz.Query(className: "fantasma").ToList().Count > 0, "sigue cargando");
            t.Recibir(R("{\"error\":\"boom\"}", 500));
            Assert.IsTrue(t.Carga.HayError);
            var c = new NomosConversacion(null);
            c.Recibir(R("<html>502</html>"));
            Assert.IsTrue(c.Carga.HayError);
            t.Recibir(R("[]"));
            Assert.IsFalse(t.Carga.HayError, "vuelve a la normalidad");
        }

        /// <summary>Todo lo que responde a un clic lleva la mano del ratón: botones y filas con foco, en las secciones y en Equipo.</summary>
        [Test]
        public void Raton_TodoLoPulsableLlevaLaMano()
        {
            var t = new NomosTareas();
            t.Pintar("[{\"id\":\"a\",\"title\":\"Uno\",\"state\":\"implementando\"},{\"id\":\"b\",\"title\":\"Dos\",\"state\":\"done\"}]");
            t.AbrirDetalle("a");
            var e = new NomosTeEsperan();
            e.RecibirDecisiones(R("[{\"id\":\"d\",\"taskId\":\"a\",\"reason\":\"¿?\",\"options\":[{\"id\":\"x\",\"label\":\"X\",\"recommended\":true},{\"id\":\"y\",\"label\":\"Y\"}]}]"));
            e.RecibirAprobaciones(R("{\"pending\":1,\"items\":[{\"id\":\"p\",\"state\":\"pending\",\"type\":\"task\",\"title\":\"T\"}]}"));
            var c = new NomosConversacion(null);
            c.Pintar("[{\"id\":\"m\",\"text\":\"hola\",\"state\":\"respondido\",\"from\":null,\"replies\":[{\"text\":\"**sí**\"}],\"links\":[{\"kind\":\"task\",\"taskId\":\"a\"}],\"avisos\":[]}]");
            var cab = new VisualElement(); var eq = new VisualElement();
            NomosEquipo.Pintar(cab, eq, EquipoTests.Equipo, "[]", DateTime.UtcNow);
            var faltan = new List<string>();
            foreach (var raiz in new[] { t.Raiz, e.Raiz, c.Raiz, eq })
                raiz.Query<VisualElement>().ForEach(x =>
                {
                    // las piezas internas de un control (el input de un Toggle, las barras de un ScrollView, el texto de un campo) no cuentan
                    bool dentroDeCampo = x is TextField || x.GetFirstAncestorOfType<TextField>() != null
                        || x.GetFirstAncestorOfType<BaseBoolField>() != null || x.GetFirstAncestorOfType<Scroller>() != null || x is Scroller;
                    bool pulsable = x is Button || x is BaseBoolField || (x.focusable && x.tabIndex >= 0 && x.GetType() == typeof(VisualElement));
                    if (pulsable && !dentroDeCampo && !x.ClassListContains(NomosUI.Pulsable)) faltan.Add(x.GetType().Name + " " + string.Join(".", x.GetClasses()));
                });
            CollectionAssert.IsEmpty(faltan, "sin la mano: " + string.Join(", ", faltan));
            StringAssert.Contains("cursor: link", System.IO.File.ReadAllText("Packages/com.nomos.live/Editor/Nomos.uss"));
        }

        [Test]
        public void Tokens_con_k_a_partir_de_mil()
        {
            Assert.AreEqual("12,4 k", NomosUI.Tokens(12400));
            Assert.AreEqual("830", NomosUI.Tokens(830));
            Assert.AreEqual("210 k", NomosUI.Tokens(210000));
        }

        [Test]
        public void Coste_en_dos_lineas_y_nada_sin_medicion()
        {
            var c = Json.Parse(@"{""ms"":48200,""entrada"":9100,""salida"":3300,""cache"":210000,""turnos"":3}");
            Assert.AreEqual("Nomos tardó 48 s en 3 turnos\n12,4 k tokens (9,1 k de entrada, 3,3 k de salida) · 210 k de caché", NomosConversacion.TextoCoste(c));
            Assert.IsNull(NomosConversacion.TextoCoste(null));
        }
    }
}
