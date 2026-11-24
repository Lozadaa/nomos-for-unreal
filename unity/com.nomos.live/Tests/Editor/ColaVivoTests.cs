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
    
        [UnityTest]
        public IEnumerator Una_prueba_estando_en_Play_devuelve_ya_en_play()
        {
            Vaciar();
            var antes = NomosProbar.EnPlay;
            NomosProbar.EnPlay = () => true;
            try
            {
                File.WriteAllText(Path.Combine(Dir, "entrada", "prueba.json"), "{\"id\":\"prueba\",\"tipo\":\"prueba\",\"segundos\":2,\"objetos\":[],\"runId\":\"director\",\"texto\":\"Pruebo el juego 2 s\"}");
                NomosColaVivo.UsarCarpetaDePruebas(Dir);
                yield return Hasta(() => File.Exists(Salida("prueba")), 20);
                NomosColaVivo.UsarCarpetaDePruebas(null);
                Assert.IsTrue(File.Exists(Salida("prueba")), "sin resultado");
                var r = Json.Parse(File.ReadAllText(Salida("prueba")));
                Assert.IsFalse(Json.Bool(r, "ok"));
                Assert.AreEqual("ya_en_play", Json.Str(r, "error"));
                Assert.IsFalse(EditorApplication.isPlaying, "no entra en Play");
            }
            finally { NomosProbar.EnPlay = antes; }
        }

        [UnityTest]
        public IEnumerator Importar_un_paquete_pequeno_trae_sus_archivos_en_cambios()
        {
            const string carpeta = "Assets/NomosPruebasAsset", txt = carpeta + "/hola.txt";
            Vaciar();
            AssetDatabase.DeleteAsset(carpeta);
            try
            {
                string ruta = Path.GetFullPath("Packages/com.nomos.live/Tests/Editor/Datos/nomos-prueba.unitypackage");
                File.WriteAllText(Path.Combine(Dir, "entrada", "imp.json"), Json.Write(new System.Collections.Generic.Dictionary<string, object>
                    { { "id", "imp" }, { "tipo", "importar" }, { "ruta", ruta }, { "nombre", "nomos-prueba" }, { "runId", "director" }, { "texto", "Importo nomos-prueba" } }));
                NomosColaVivo.UsarCarpetaDePruebas(Dir);
                yield return Hasta(() => File.Exists(Salida("imp")), 60);
                NomosColaVivo.UsarCarpetaDePruebas(null);
                Assert.IsTrue(File.Exists(Salida("imp")), "sin resultado");
                var r = Json.Parse(File.ReadAllText(Salida("imp")));
                Assert.IsTrue(Json.Bool(r, "ok"), Json.Str(r, "error"));
                Assert.IsTrue(File.Exists(txt), "el .txt del paquete está en el proyecto");
                CollectionAssert.Contains(Json.Lista(Json.De(Json.De(Json.De(r, "cambios"), "archivos"), "creados")).Select(x => x?.ToString()).ToList(), txt,
                    "lo importado va en cambios.archivos: «Deshacer» lo manda a la papelera");
            }
            finally { AssetDatabase.DeleteAsset(carpeta); }
        }

        [UnityTest]
        public IEnumerator Importar_un_paquete_con_script_recarga_y_aun_asi_trae_sus_archivos_y_Deshacer_los_tira()
        {
            const string carpeta = "Assets/NomosPruebasScript", cs = carpeta + "/NomosPruebaImportada.cs";
            Vaciar();
            AssetDatabase.DeleteAsset(carpeta);
            string ruta = Path.GetFullPath("Packages/com.nomos.live/Tests/Editor/Datos/nomos-prueba-script.unitypackage");
            File.WriteAllText(Path.Combine(Dir, "entrada", "imps.json"), Json.Write(new System.Collections.Generic.Dictionary<string, object>
                { { "id", "imps" }, { "tipo", "importar" }, { "ruta", ruta }, { "nombre", "nomos-prueba-script" }, { "runId", "director" }, { "texto", "Importo nomos-prueba-script" } }));
            NomosColaVivo.UsarCarpetaDePruebas(Dir);
            yield return new WaitForDomainReload();   // el .cs del paquete recompila a mitad del paso
            yield return Hasta(() => File.Exists(Salida("imps")), 60);
            NomosColaVivo.UsarCarpetaDePruebas(null);
            Assert.IsTrue(File.Exists(Salida("imps")), "sin resultado");
            var r = Json.Parse(File.ReadAllText(Salida("imps")));
            Assert.IsTrue(Json.Bool(r, "ok"), Json.Str(r, "error"));
            var creados = Json.Lista(Json.De(Json.De(Json.De(r, "cambios"), "archivos"), "creados")).Select(x => x?.ToString()).ToList();
            CollectionAssert.Contains(creados, cs, "tras la recarga, lo importado sigue en cambios.archivos");
            var d = NomosDeshacer.Deshacer(new[] { new NomosDeshacer.PasoHecho { Id = "imps", Texto = "Importo nomos-prueba-script", ArchivosCreados = creados } });
            Assert.IsTrue(d.Ok, d.Motivo);
            CollectionAssert.Contains(d.ALaPapelera, cs);
            Assert.IsFalse(File.Exists(cs), "«Deshacer» lo mandó a la papelera");
            yield return new RecompileScripts(false);   // sin el .cs, el proyecto vuelve a compilar antes de la siguiente prueba
        }

        [UnityTest]
        public IEnumerator Importar_un_paquete_que_no_esta_devuelve_asset_desconocido()
        {
            Vaciar();
            File.WriteAllText(Path.Combine(Dir, "entrada", "nada.json"),
                "{\"id\":\"nada\",\"tipo\":\"importar\",\"ruta\":\"C:/no/existe.unitypackage\",\"nombre\":\"x\",\"runId\":\"director\",\"texto\":\"Importo x\"}");
            NomosColaVivo.UsarCarpetaDePruebas(Dir);
            yield return Hasta(() => File.Exists(Salida("nada")), 20);
            NomosColaVivo.UsarCarpetaDePruebas(null);
            Assert.AreEqual("asset_desconocido", Json.Str(Json.Parse(File.ReadAllText(Salida("nada"))), "error"));
        }

        [Test]
        public void Los_errores_de_consola_van_al_resultado()
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            new GameObject("Tablero");
            var trabajo = (System.Collections.Generic.Dictionary<string, object>)Json.Parse("{\"id\":\"p\",\"tipo\":\"prueba\",\"segundos\":2,\"objetos\":[\"Tablero\",\"Falta\"]}");
            NomosProbar.Cerrar(trabajo);   // empieza limpio: lo recogido se va con cada resultado
            NomosProbar.Anotar("NullReferenceException: x", "", LogType.Exception);
            NomosProbar.Anotar("hola", "", LogType.Log);
            NomosProbar.Anotar(new string('a', 400), "", LogType.Error);
            var r = NomosProbar.Cerrar(trabajo);
            Assert.IsFalse(Json.Bool(r, "ok"));
            Assert.IsTrue(Json.Bool(r, "prueba"));
            var errores = Json.Lista(Json.De(r, "errores")).Cast<string>().ToList();
            Assert.AreEqual("NullReferenceException: x", errores[0]);
            Assert.AreEqual(300, errores[1].Length);
            Assert.AreEqual(2, errores.Count, "los Log no cuentan");
            Assert.IsTrue(Json.Bool(Json.De(r, "objetos"), "Tablero"));
            Assert.IsFalse(Json.Bool(Json.De(r, "objetos"), "Falta"));
        }
    
        [Test]
        public void El_chat_cuenta_la_prueba_en_llano()
        {
            Assert.AreEqual("Probé el juego 5 s: 2 errores", NomosConversacion.TextoActividad(Json.Parse(
                "{\"tipo\":\"paso\",\"prueba\":true,\"texto\":\"Pruebo el juego 5 s\",\"estado\":\"hecho\",\"ok\":false,\"errores\":[\"a\",\"b\"],\"objetos\":{}}")));
            Assert.AreEqual("Probé el juego 5 s: sin errores", NomosConversacion.TextoActividad(Json.Parse(
                "{\"tipo\":\"paso\",\"prueba\":true,\"texto\":\"Pruebo el juego 5 s\",\"estado\":\"hecho\",\"ok\":true,\"errores\":[],\"objetos\":{\"Tablero\":true}}")));
        }
    }
}
