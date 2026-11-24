using System.Collections;
using System.Collections.Generic;
using System.IO;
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

        const string Carpeta = "Assets/NomosPruebas";

        [TearDown]
        public void Limpiar()
        {
            NomosPaso.AlPublicar = null;
            if (AssetDatabase.IsValidFolder(Carpeta)) AssetDatabase.DeleteAsset(Carpeta);
        }

        /// <summary>Un paso de prueba: Begin, lo que haga y End; espera a que el editor lo suelte.</summary>
        static IEnumerator Paso(string texto, System.Action hacer)
        {
            NomosPaso.Begin("r", texto);
            hacer();
            NomosPaso.End();
            yield return Fotogramas(6);
        }

        static string Archivo(string nombre)
        {
            Directory.CreateDirectory(Carpeta);
            string ruta = Carpeta + "/" + nombre;
            File.WriteAllText(ruta, "nomos");
            AssetDatabase.ImportAsset(ruta);
            return ruta;
        }

        static GameObject Crear(string nombre)
        {
            var go = new GameObject(nombre);
            Undo.RegisterCreatedObjectUndo(go, "crear " + nombre);
            return go;
        }

        static List<string> ArchivosCreados => Json.Lista(Json.De(Json.De(NomosPaso.UltimosCambios, "archivos"), "creados")).Cast<string>().ToList();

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
    
        [UnityTest]
        public IEnumerator Los_archivos_creados_van_en_cambios()
        {
            string ruta = null;
            yield return Paso("crea un archivo", () => ruta = Archivo("tmp.txt"));
            CollectionAssert.Contains(ArchivosCreados, ruta);
            Assert.AreEqual("Nomos · crea un archivo", NomosPaso.NombreGrupo("crea un archivo"));
        }

        [UnityTest]
        public IEnumerator Deshacer_revierte_los_pasos_del_pedido()
        {
            yield return Paso("crea A", () => Crear("A"));
            yield return Paso("crea B", () => Crear("B"));
            Undo.IncrementCurrentGroup();   // como el clic de la persona en «Deshacer»
            TestContext.WriteLine("actual=«" + Undo.GetCurrentGroupName() + "» pila=" + string.Join(" | ", NomosDeshacer.Pila() ?? new List<string>()));
            string dir = Path.Combine(Path.GetTempPath(), "nomos-deshacer-escena");
            Directory.CreateDirectory(dir);
            NomosColaVivo.UsarCarpetaDePruebas(dir);
            NomosDeshacer.PasoHecho[] pasos = { Hecho("p1", "crea A"), Hecho("p2", "crea B") };
            NomosDeshacer.Resultado r;
            try { r = NomosDeshacer.Deshacer(pasos); }
            finally { NomosColaVivo.UsarCarpetaDePruebas(null); }
            Assert.IsTrue(r.Ok, r.Motivo);
            CollectionAssert.AreEquivalent(new[] { "p1", "p2" }, r.Deshechos);
            Assert.IsNull(GameObject.Find("A"));
            Assert.IsNull(GameObject.Find("B"));
            // escena.json al día tras deshacer: `nomos existe` ya no ve A ni B
            var escena = File.ReadAllText(Path.Combine(dir, "escena.json"));
            StringAssert.DoesNotContain("\"ruta\":\"A\"", escena);
            StringAssert.DoesNotContain("\"ruta\":\"B\"", escena);
        }

        [UnityTest]
        public IEnumerator Deshacer_no_toca_nada_si_hubo_cambios_despues()
        {
            yield return Paso("crea A", () => Crear("A"));
            Undo.IncrementCurrentGroup();
            Crear("C");
            Undo.IncrementCurrentGroup();
            var r = NomosDeshacer.Deshacer(new[] { Hecho("p1", "crea A") });
            Assert.IsFalse(r.Ok);
            Assert.AreEqual("cambios_despues", r.Motivo);
            Assert.IsNotNull(GameObject.Find("A"));
            Assert.IsNotNull(GameObject.Find("C"));
        }

        [UnityTest]
        public IEnumerator Deshacer_manda_a_la_papelera_los_archivos_creados()
        {
            string ruta = null;
            yield return Paso("crea un archivo", () => ruta = Archivo("papelera.txt"));
            var r = NomosDeshacer.Deshacer(new[] { new NomosDeshacer.PasoHecho { Id = "p1", Texto = "crea un archivo", ArchivosCreados = ArchivosCreados } });
            Assert.IsTrue(r.Ok, r.Motivo);
            Assert.IsFalse(File.Exists(ruta));
            CollectionAssert.Contains(r.ALaPapelera, ruta);
        }

        [UnityTest]
        public IEnumerator Un_paso_que_cambia_la_escena_deja_dos_capturas()
        {
            var camara = new GameObject("Main Camera", typeof(Camera)) { tag = "MainCamera" };
            camara.transform.position = new Vector3(0, 1, -5);
            var cubo = GameObject.CreatePrimitive(PrimitiveType.Cube);
            yield return Fotogramas(2);
            string Archivo(string ruta) => Path.Combine(Path.GetDirectoryName(Application.dataPath), ruta);

            NomosPaso.Begin("r", "muevo el cubo", "pruebacap1");
            Undo.RecordObject(cubo.transform, "mover");
            cubo.transform.position = new Vector3(1, 0, 0);
            NomosPaso.End();
            yield return Fotogramas(6);
            var c = NomosPaso.UltimasCapturas;
            Assert.IsNotNull(c, "un paso que cambia la escena deja capturas");
            Assert.AreEqual(NomosCapturaPaso.Carpeta + "/pruebacap1-antes.png", Json.Str(c, "antes"));
            Assert.AreEqual(NomosCapturaPaso.Carpeta + "/pruebacap1-despues.png", Json.Str(c, "despues"));
            Assert.IsTrue(File.Exists(Archivo(Json.Str(c, "antes"))) && File.Exists(Archivo(Json.Str(c, "despues"))));
            foreach (var k in new[] { "antes", "despues" }) File.Delete(Archivo(Json.Str(c, k)));

            NomosPaso.Begin("r", "no hago nada", "pruebacap2");
            NomosPaso.End();
            yield return Fotogramas(6);
            Assert.IsNull(NomosPaso.UltimasCapturas);
            Assert.IsFalse(File.Exists(Archivo(NomosCapturaPaso.Carpeta + "/pruebacap2-antes.png")));
        }

        static NomosDeshacer.PasoHecho Hecho(string id, string texto) =>
            new NomosDeshacer.PasoHecho { Id = id, Texto = texto, ArchivosCreados = new List<string>() };
    }
}
