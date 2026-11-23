using System;
using System.Collections;
using System.IO;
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
            yield return Hasta(() => File.Exists(Salida("mover")), 20);

            Assert.IsTrue(File.Exists(Salida("mover")), "sin resultado");
            var r = Json.Parse(File.ReadAllText(Salida("mover")));
            Assert.IsTrue(Json.Bool(r, "ok"), Json.Str(r, "error"));
            StringAssert.Contains("movido", Json.Str(r, "salida"));
            Assert.AreEqual(new Vector3(1, 2, 3), go.transform.position);
            Assert.IsFalse(File.Exists(Path.Combine(Dir, "en-curso.json")));
            Assert.IsTrue(File.Exists(Path.Combine(Dir, "latido.json")));
        }

        [UnityTest]
        public IEnumerator ColaVivo_ErrorDeSintaxis_OkFalseConElErrorYSinScript()
        {
            Vaciar();
            const string clase = "Paso_NomosPruebaMal";
            string carpeta = Path.Combine(Path.GetDirectoryName(Application.dataPath), NomosColaVivo.CarpetaPasos);
            Directory.CreateDirectory(carpeta);
            File.WriteAllText(Path.Combine(carpeta, clase + ".cs"), "public static class " + clase + " { public static void Ejecutar() { esto no compila } }");
            NomosColaVivo.UsarCarpetaDePruebas(Dir);
            Encolar("mal", clase);
            yield return Hasta(() => File.Exists(Salida("mal")), 120);

            Assert.IsTrue(File.Exists(Salida("mal")), "sin resultado");
            var r = Json.Parse(File.ReadAllText(Salida("mal")));
            Assert.IsFalse(Json.Bool(r, "ok"));
            Assert.IsNotEmpty(Json.Str(r, "error"));
            Assert.IsFalse(File.Exists(Path.Combine(carpeta, clase + ".cs")), "el script roto sigue en el proyecto");
            NomosColaVivo.UsarCarpetaDePruebas(null);
            yield return new WaitForDomainReload();   // quitar el script roto recompila y recarga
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
