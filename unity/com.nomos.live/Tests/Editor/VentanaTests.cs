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
            var espera = new NomosTeEsperan();
            espera.PintarDecisiones(null);
            Assert.IsTrue(espera.Raiz.Query<Label>().ToList().Any(l => l.text.StartsWith("No pude leer Nomos")));
        }
    }
}
