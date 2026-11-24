using System;
using System.Collections;
using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.TestTools;

/// <summary>Pasos ya compilados en el ensamblado de pruebas, sin espacio de nombres como los que escribe el director.</summary>
public static class Paso_NomosPruebaMover
{
    public static void Ejecutar()
    {
        var go = GameObject.Find("Movible");
        Undo.RecordObject(go.transform, "mover");
        go.transform.position = new Vector3(1, 2, 3);
        Debug.Log("movido");
    }
}

public static class Paso_NomosPruebaCrear
{
    public static void Ejecutar()
    {
        var go = new GameObject("Tetris3D");
        go.AddComponent<BoxCollider>();
        Undo.RegisterCreatedObjectUndo(go, "crear");
    }
}

public static class Paso_NomosPruebaRecarga
{
    public static void Ejecutar() => File.AppendAllText(Nomos.Live.Tests.ColaVivoTests.Marca, "x");
}

namespace Nomos.Live.Tests
{
    public class ColaVivoTests
    {
        static readonly string Dir = Path.Combine(Path.GetTempPath(), "nomos-cola-pruebas");
        public static string Marca => Path.Combine(Dir, "marca.txt");
        static string Salida(string id) => Path.Combine(Dir, "salida", id + ".json");

        static void Vaciar()
        {
            if (Directory.Exists(Dir)) Directory.Delete(Dir, true);
            Directory.CreateDirectory(Path.Combine(Dir, "entrada"));
            Directory.CreateDirectory(Path.Combine(Dir, "salida"));
        }

        static void Encolar(string id, string clase) =>
            File.WriteAllText(Path.Combine(Dir, "entrada", id + ".json"), $"{{\"id\":\"{id}\",\"clase\":\"{clase}\",\"runId\":\"director\",\"texto\":\"prueba\"}}");

        static IEnumerator Hasta(Func<bool> hecho, double segundos)
        {
            double fin = EditorApplication.timeSinceStartup + segundos;
            while (!hecho() && EditorApplication.timeSinceStartup < fin) yield return null;
        }

        [TearDown]
        public void Limpiar() => NomosColaVivo.UsarCarpetaDePruebas(null);

        [Test]
        public void ModoBatch_SinPruebas_NoConsume()
        {
            NomosColaVivo.UsarCarpetaDePruebas(null);
            Assert.AreEqual(!Application.isBatchMode, NomosColaVivo.Activa);
        }

        [UnityTest]
        public IEnumerator ColaVivo_PasoQueMueve_SalidaOkYObjetoMovido()
        {
            Vaciar();
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var go = new GameObject("Movible");
            NomosColaVivo.UsarCarpetaDePruebas(Dir);
            Encolar("mover", nameof(Paso_NomosPruebaMover));
            yield return Hasta(() => File.Exists(Salida("mover")) && File.Exists(Path.Combine(Dir, "latido.json")), 20);   // el latido sale una vez por segundo

            Assert.IsTrue(File.Exists(Salida("mover")), "sin resultado");
            var r = Json.Parse(File.ReadAllText(Salida("mover")));
            Assert.IsTrue(Json.Bool(r, "ok"), Json.Str(r, "error"));
            StringAssert.Contains("movido", Json.Str(r, "salida"));
            Assert.AreEqual(new Vector3(1, 2, 3), go.transform.position);
            Assert.IsFalse(File.Exists(Path.Combine(Dir, "en-curso.json")));
            Assert.IsTrue(File.Exists(Path.Combine(Dir, "latido.json")));
        }

        /// <summary>Lo que evita duplicados: el resultado dice qué creó el paso y escena.json lo lista con su componente.</summary>
        [UnityTest]
        public IEnumerator ColaVivo_PasoQueCrea_DevuelveCambiosYEscenaLoLista()
        {
            Vaciar();
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            NomosColaVivo.UsarCarpetaDePruebas(Dir);
            Encolar("crear", nameof(Paso_NomosPruebaCrear));
            yield return Hasta(() => File.Exists(Salida("crear")), 20);

            var r = Json.Parse(File.ReadAllText(Salida("crear")));
            Assert.IsTrue(Json.Bool(r, "ok"), Json.Str(r, "error"));
            CollectionAssert.Contains(Json.Lista(Json.De(Json.De(r, "cambios"), "creados")), "Tetris3D");
            Assert.IsEmpty(Json.Lista(Json.De(Json.De(r, "cambios"), "modificados")), "lo creado no sale como modificado");
            var escena = Json.Parse(File.ReadAllText(Path.Combine(Dir, "escena.json")));
            var objeto = Json.Lista(Json.De(escena, "objetos")).FirstOrDefault(o => Json.Str(o, "ruta") == "Tetris3D");
            Assert.IsNotNull(objeto, "escena.json lista el objeto creado");
            CollectionAssert.Contains(Json.Lista(Json.De(objeto, "componentes")), "BoxCollider");
            CollectionAssert.DoesNotContain(Json.Lista(Json.De(objeto, "componentes")), "Transform");
        }

        const string ClaseMal = "Paso_NomosPruebaMal";
        static string ScriptMal => Path.Combine(Path.GetDirectoryName(Application.dataPath), NomosColaVivo.CarpetaPasos, ClaseMal + ".cs");

        /// <summary>
        /// Recompila de verdad: Unity aplaza con las pruebas en marcha la compilación que pide AssetDatabase.Refresh, así que se
        /// fuerza con RecompileScripts. Al borrar el script roto, Unity recompila y recarga a mitad de la prueba: tras la recarga
        /// las variables locales del enumerador se pierden, por eso todo sale de propiedades estáticas.
        /// </summary>
        [UnityTest]
        public IEnumerator ColaVivo_ErrorDeSintaxis_OkFalseConElErrorYSinScript()
        {
            Vaciar();
            Directory.CreateDirectory(Path.GetDirectoryName(ScriptMal));
            File.WriteAllText(ScriptMal, "public static class " + ClaseMal + " { public static void Ejecutar() { esto no compila } }");
            LogAssert.ignoreFailingMessages = true;   // el compilador escribe sus errores en la consola
            NomosColaVivo.UsarCarpetaDePruebas(Dir);
            Encolar("mal", ClaseMal);
            yield return Hasta(() => File.Exists(Path.Combine(Dir, "en-curso.json")), 10);
            yield return new RecompileScripts(true, false);
            yield return Hasta(() => File.Exists(Salida("mal")) && !EditorApplication.isCompiling, 60);

            NomosColaVivo.UsarCarpetaDePruebas(null);
            Assert.IsTrue(File.Exists(Salida("mal")), "sin resultado");
            var r = Json.Parse(File.ReadAllText(Salida("mal")));
            Assert.IsFalse(Json.Bool(r, "ok"));
            StringAssert.Contains("CS1002", Json.Str(r, "error"));
            Assert.IsFalse(File.Exists(ScriptMal), "el script roto sigue en el proyecto");
        }

        [UnityTest]
        public IEnumerator ColaVivo_SobreviveALaRecarga()
        {
            Vaciar();
            NomosColaVivo.UsarCarpetaDePruebas(null);   // nadie lo toma antes de la recarga
            File.WriteAllText(Path.Combine(Dir, "en-curso.json"),
                "{\"id\":\"recarga\",\"clase\":\"" + nameof(Paso_NomosPruebaRecarga) + "\",\"runId\":\"director\",\"texto\":\"prueba\",\"t0\":0,\"refrescado\":true}");
            EditorUtility.RequestScriptReload();
            yield return new WaitForDomainReload();

            NomosColaVivo.UsarCarpetaDePruebas(Dir);   // la memoria ya no está: solo queda el disco
            yield return Hasta(() => File.Exists(Salida("recarga")), 20);
            for (int i = 0; i < 10; i++) yield return null;
            Assert.IsTrue(File.Exists(Salida("recarga")), "el trabajo no terminó tras la recarga");
            Assert.AreEqual(1, Directory.GetFiles(Path.Combine(Dir, "salida"), "*.json").Length);
            Assert.AreEqual("x", File.ReadAllText(Marca), "el paso no corrió una sola vez");
            Assert.IsTrue(Json.Bool(Json.Parse(File.ReadAllText(Salida("recarga"))), "ok"));
        }
    }
}
