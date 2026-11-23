using System.Collections;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.TestTools;

namespace Nomos.Live.Tests
{
    public class PasoTests
    {
        readonly List<Dictionary<string, object>> publicados = new List<Dictionary<string, object>>();

        [SetUp]
        public void Preparar()
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            publicados.Clear();
            NomosPaso.AlPublicar = publicados.Add;
        }

        [TearDown]
        public void Limpiar() => NomosPaso.AlPublicar = null;

        static IEnumerator Fotogramas(int n)
        {
            for (int i = 0; i < n; i++) yield return null;
        }

        IEnumerable<object> Actores => publicados.SelectMany(p => Json.Lista(Json.De(p, "actores")));

        [UnityTest]
        public IEnumerator Paso_MueveUnoYCreaOtro_RecogeLosDosYUnUndoLoDeshace()
        {
            var a = GameObject.CreatePrimitive(PrimitiveType.Cube);
            a.name = "A";
            yield return Fotogramas(3);   // lo de antes del paso no cuenta
            publicados.Clear();

            NomosPaso.Begin("r1", "mueve A y crea B");
            Undo.RecordObject(a.transform, "mover");
            a.transform.position = new Vector3(3, 0, 0);
            var b = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            b.name = "B";
            Undo.RegisterCreatedObjectUndo(b, "crear");
            NomosPaso.End();
            yield return Fotogramas(6);

            var rutas = Actores.Select(x => Json.Str(x, "ruta")).ToList();
            CollectionAssert.IsSupersetOf(rutas, new[] { "/A", "/B" });
            foreach (var x in Actores)
                Assert.IsTrue(Json.Lista(Json.De(x, "extension")).Cast<double>().Any(v => v > 0), "caja nula en " + Json.Str(x, "ruta"));
            Assert.AreEqual("r1", Json.Str(publicados[0], "runId"));
            Assert.AreEqual("mueve A y crea B", Json.Str(publicados[0], "texto"));

            Undo.PerformUndo();
            Assert.AreEqual(Vector3.zero, a.transform.position);
            Assert.IsTrue(b == null, "B sigue en la escena tras deshacer");
        }

        [UnityTest]
        public IEnumerator Paso_MilObjetos_LotesDe50ComoMucho()
        {
            NomosPaso.Begin("r2", "crea mil");
            for (int i = 0; i < 1000; i++)
            {
                var go = new GameObject("O" + i);
                Undo.RegisterCreatedObjectUndo(go, "crear");
            }
            NomosPaso.End();
            yield return Fotogramas(6);

            Assert.IsNotEmpty(publicados);
            Assert.IsTrue(publicados.All(p => Json.Lista(Json.De(p, "actores")).Count <= NomosPaso.MaxActores));
            int total = publicados.Sum(p => Json.Lista(Json.De(p, "actores")).Count + (int)p["mas"]);
            Assert.AreEqual(1000, total);
            Undo.PerformUndo();
        }
    }
}
