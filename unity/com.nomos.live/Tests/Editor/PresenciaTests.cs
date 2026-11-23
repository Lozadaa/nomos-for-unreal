using NUnit.Framework;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Nomos.Live.Tests
{
    public class PresenciaTests
    {
        double reloj;

        [SetUp]
        public void Preparar()
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            NomosVivo.Vaciar();
            reloj = 100;
            NomosVivo.Reloj = () => reloj;
        }

        [TearDown]
        public void Limpiar() => NomosVivo.Vaciar();

        static object Toque(string runId, string nivel, string ruta) => Json.Parse(
            $"{{\"n\":1,\"runId\":\"{runId}\",\"nivel\":\"{nivel}\",\"texto\":\"mueve la caja\",\"mas\":0,\"actores\":[" +
            $"{{\"ruta\":\"{ruta}\",\"etiqueta\":\"Caja\",\"centro\":[2,0,0],\"extension\":[0.5,0.5,0.5]}}]}}");

        [Test]
        public void Vivo_ToqueACursor_CajaDelObjetoYSeApagaA8s()
        {
            var caja = GameObject.CreatePrimitive(PrimitiveType.Cube);
            caja.name = "Caja";
            caja.transform.position = new Vector3(2, 0, 0);
            NomosVivo.LeerAgentes("[{\"runId\":\"r1\",\"nombre\":\"Lucía\",\"color\":\"#E4572E\",\"rol\":\"implementacion\",\"taskId\":\"t1\",\"titulo\":\"Mover\",\"ahora\":\"mueve\",\"desde\":\"2026-11-23T10:00:00Z\",\"archivos\":[]}]");
            NomosVivo.Recibir(Toque("r1", NomosPaso.Nivel(), "/Caja"));

            Assert.IsTrue(NomosVivo.Agentes.ContainsKey("r1"));
            var agente = NomosVivo.Agentes["r1"];
            var cajas = NomosVivo.Cajas(agente);
            Assert.AreEqual(1, cajas.Count);
            Assert.AreEqual(NomosPaso.Caja(caja), cajas[0]);
            Assert.AreEqual(caja.transform.position, NomosVivo.Centro(agente));
            Assert.AreEqual("Lucía · implementacion", NomosVivo.TextoFicha(agente));

            reloj += 9;
            Assert.IsEmpty(NomosVivo.Cajas(agente));
        }

        [Test]
        public void Vivo_OtraEscena_SinCursorYLaFichaDiceDonde()
        {
            var caja = GameObject.CreatePrimitive(PrimitiveType.Cube);
            caja.name = "Caja";
            NomosVivo.Recibir(Toque("r2", "Assets/Escenas/Otra.unity", "/Caja"));

            var agente = NomosVivo.Agentes["r2"];
            Assert.IsEmpty(NomosVivo.Cajas(agente));
            Assert.IsEmpty(NomosVivo.Objetos(agente));
            Assert.AreEqual("Otra", NomosVivo.EnOtraEscena(agente));
            StringAssert.EndsWith("en Otra", NomosVivo.TextoFicha(agente));
        }
    }
}
