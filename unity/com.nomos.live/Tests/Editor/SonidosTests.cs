using System.Collections.Generic;
using NUnit.Framework;

namespace Nomos.Live.Tests
{
    /// <summary>Avisos sonoros (docs/vivo-ui.md, «Sonidos»): qué evento suena, que no repita y que silenciado no suene.</summary>
    public class SonidosTests
    {
        bool antes;
        readonly List<(Timbre t, float tono)> sonados = new List<(Timbre, float)>();

        [SetUp]
        public void Preparar()
        {
            antes = NomosSonidos.Activos;
            NomosSonidos.Mudo = true;
            sonados.Clear();
            NomosSonidos.AlSonar = (t, tono) => sonados.Add((t, tono));
        }

        [TearDown]
        public void Limpiar()
        {
            NomosSonidos.Activos = antes;
            NomosSonidos.Mudo = false;
            NomosSonidos.AlSonar = null;
        }

        static List<object> Hilo(string json) => (List<object>)Json.Parse(json);

        const string Abierto = @"[{""id"":""m1"",""replies"":[{""text"":""hola""}],""actividad"":[]}]";

        [Test]
        public void Lo_que_habia_al_abrir_no_suena_y_lo_nuevo_si_una_vez()
        {
            var a = new AvisadorSonoro();
            Assert.AreEqual(Timbre.Ninguno, a.Refresco(AvisadorSonoro.DeMensajes(Hilo(Abierto))), "al abrir");
            var conRespuesta = Hilo(@"[{""id"":""m1"",""replies"":[{""text"":""hola""},{""text"":""listo""}],""actividad"":[]}]");
            Assert.AreEqual(Timbre.Respuesta, a.Refresco(AvisadorSonoro.DeMensajes(conRespuesta)));
            Assert.AreEqual(Timbre.Ninguno, a.Refresco(AvisadorSonoro.DeMensajes(conRespuesta)), "el mismo evento no suena dos veces");
        }

        [Test]
        public void En_un_refresco_gana_el_mas_urgente()
        {
            var a = new AvisadorSonoro();
            a.Refresco(AvisadorSonoro.DeMensajes(Hilo(Abierto)));
            var pregunta = Hilo(@"[{""id"":""m1"",""replies"":[{""text"":""hola""}],""actividad"":[]},
              {""id"":""m2"",""replies"":[{""text"":""¿Cuál?"",""bloques"":[{""tipo"":""pregunta"",""id"":""b1""}]}],""actividad"":[]}]");
            Assert.AreEqual(Timbre.Espera, a.Refresco(AvisadorSonoro.DeMensajes(pregunta)), "respuesta y pregunta: te espera");
            var conError = Hilo(@"[{""id"":""m3"",""replies"":[{""text"":""ya""}],""actividad"":[
              {""tipo"":""paso"",""id"":""t1"",""prueba"":true,""estado"":""hecho"",""ok"":false,""errores"":[""x""]}]}]");
            Assert.AreEqual(Timbre.Error, a.Refresco(AvisadorSonoro.DeMensajes(conError)), "respuesta y prueba con errores: error");
            var pasoMal = Hilo(@"[{""id"":""m4"",""replies"":[],""actividad"":[{""tipo"":""paso"",""id"":""p9"",""estado"":""error"",""error"":""editor_cerrado""}]}]");
            Assert.AreEqual(Timbre.Error, a.Refresco(AvisadorSonoro.DeMensajes(pasoMal)));
        }

        [Test]
        public void Silenciado_no_suena_y_el_tono_varia_cuatro_por_ciento()
        {
            NomosSonidos.Activos = false;
            NomosSonidos.Sonar(Timbre.Error);
            Assert.IsEmpty(sonados, "silenciado");
            NomosSonidos.Activos = true;
            for (int i = 0; i < 20; i++) NomosSonidos.Sonar(Timbre.Respuesta);
            Assert.AreEqual(20, sonados.Count);
            foreach (var (_, tono) in sonados) Assert.That(tono, Is.InRange(0.96f, 1.04f));
            NomosSonidos.Sonar(Timbre.Ninguno);
            Assert.AreEqual(20, sonados.Count, "Ninguno no suena");
        }
    
        [Test]
        public void Los_tres_clips_del_paquete_cargan_y_son_cortos()
        {
            foreach (var t in new[] { Timbre.Respuesta, Timbre.Espera, Timbre.Error })
            {
                var clip = NomosSonidos.Clip(t);
                Assert.IsNotNull(clip, t + " no carga");
                Assert.That(clip.length, Is.InRange(0.05f, 1f), t + " dura " + clip.length);
                TestContext.WriteLine($"{t}: {clip.length:0.###} s, {clip.channels} canal(es), {clip.frequency} Hz, {clip.loadType}");
            }
        }

        [UnityEngine.TestTools.UnityTest]
        public System.Collections.IEnumerator Suena_en_el_editor_sin_Play_y_silenciado_no()
        {
            NomosSonidos.Mudo = false;
            NomosSonidos.Activos = true;
            NomosSonidos.Sonar(Timbre.Espera);
            yield return null;
            bool arranco = NomosSonidos.Sonando;
            TestContext.WriteLine("arrancó: " + arranco + (UnityEngine.Application.isBatchMode ? " (modo batch)" : ""));
            if (!arranco && UnityEngine.Application.isBatchMode) Assert.Inconclusive("en modo batch Unity no tiene salida de audio");
            Assert.IsTrue(arranco, "el AudioSource oculto no arrancó");
            double fin = UnityEditor.EditorApplication.timeSinceStartup + 2;   // el clip dura 0,5 s
            while (NomosSonidos.Sonando && UnityEditor.EditorApplication.timeSinceStartup < fin) yield return null;
            NomosSonidos.Activos = false;
            NomosSonidos.Sonar(Timbre.Error);
            yield return null;
            Assert.IsFalse(NomosSonidos.Sonando, "silenciado no arranca");
        }
    }
}
