using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using UnityEditor;
using UnityEditor.Compilation;
using UnityEngine;

namespace Nomos.Live
{
    /// <summary>
    /// La cola de trabajos en vivo (`nomos unity paso`), en Library/NomosVivo: entrada/, salida/, latido.json y en-curso.json.
    /// Mismo formato que service/unreal/nomos_caliente.py. El trabajo que se tiene entre manos vive en en-curso.json,
    /// así que sobrevive a la recarga de scripts que provoca el propio paso: al volver se retoma desde disco.
    /// Solo en el editor de la persona: en modo batch no escribe latido ni consume la cola.
    /// </summary>
    [InitializeOnLoad]
    public static class NomosColaVivo
    {
        public const string CarpetaPasos = "Assets/Editor/NomosPasos";
        const string KPruebas = "nomos.cola.dirPruebas", KTrabajos = "nomos.cola.trabajos", KDesde = "nomos.cola.desde";
        const double EsperaClase = 120;
        static double latido;

        static NomosColaVivo()
        {
            if (string.IsNullOrEmpty(SessionState.GetString(KDesde, ""))) SessionState.SetString(KDesde, Unix().ToString("R", System.Globalization.CultureInfo.InvariantCulture));
            CompilationPipeline.assemblyCompilationFinished += Compilado;
            EditorApplication.update += Tick;
        }

        /// <summary>Solo pruebas: usar otra carpeta y consumir la cola aunque sea modo batch (null lo quita). Sobrevive a la recarga.</summary>
        public static void UsarCarpetaDePruebas(string dir)
        {
            if (dir == null) SessionState.EraseString(KPruebas);
            else SessionState.SetString(KPruebas, dir);
        }

        static string Pruebas => SessionState.GetString(KPruebas, "");
        public static bool Activa => NomosServicio.EsEditorDePersona || Pruebas.Length > 0;
        public static string Dir => Pruebas.Length > 0 ? Pruebas : Path.Combine(NomosServicio.Raiz, "Library", "NomosVivo");
        static string Entrada => Path.Combine(Dir, "entrada");
        static string Salida => Path.Combine(Dir, "salida");
        static string EnCurso => Path.Combine(Dir, "en-curso.json");

        static double Unix() => (DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds;

        static void Tick()
        {
            if (!Activa) return;
            double ahora = Unix();
            if (ahora - latido >= 1) EscribirLatido(ahora);
            if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
            try
            {
                var trabajo = Leer(EnCurso) ?? Tomar();
                if (trabajo != null) Seguir(trabajo);
            }
            catch (Exception e)
            {
                UnityEngine.Debug.LogError("Nomos: la cola en vivo falló: " + e.Message);
                Borrar(EnCurso);
            }
        }

        static void EscribirLatido(double ahora)
        {
            try
            {
                Directory.CreateDirectory(Entrada);
                Directory.CreateDirectory(Salida);
                double.TryParse(SessionState.GetString(KDesde, "0"), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var desde);
                Escribir(Path.Combine(Dir, "latido.json"), new Dictionary<string, object>
                {
                    { "pid", Process.GetCurrentProcess().Id }, { "en", ahora }, { "desde", desde }, { "trabajos", SessionState.GetInt(KTrabajos, 0) },
                });
                latido = ahora;
            }
            catch (IOException) { }   // reemplazo bloqueado (cliente leyendo, antivirus): el siguiente tick
            catch (UnauthorizedAccessException) { }
        }

        /// <summary>El primer trabajo de entrada/ pasa a en-curso.json y se pide a Unity que vea el script nuevo.</summary>
        static Dictionary<string, object> Tomar()
        {
            if (!Directory.Exists(Entrada)) return null;
            var ruta = Directory.GetFiles(Entrada, "*.json").OrderBy(f => f, StringComparer.Ordinal).FirstOrDefault();
            if (ruta == null) return null;
            var trabajo = Leer(ruta);
            File.Delete(ruta);
            if (trabajo == null || Json.Str(trabajo, "id").Length == 0) return null;
            trabajo["t0"] = Unix();
            trabajo["refrescado"] = true;
            Escribir(EnCurso, trabajo);
            AssetDatabase.Refresh();   // compila el Paso_<id>.cs; si recarga los scripts, se retoma desde en-curso.json
            return null;
        }

        static void Seguir(Dictionary<string, object> trabajo)
        {
            // una prueba (nomos unity probar) no tiene clase: la lleva NomosProbar
            if (Json.Str(trabajo, "tipo") == "prueba") { if (!File.Exists(Path.Combine(Salida, Json.Str(trabajo, "id") + ".json"))) NomosProbar.Seguir(trabajo); else Borrar(EnCurso); return; }
            // importar un .unitypackage de la caché (nomos unity importar): lo lleva NomosImportar
            if (Json.Str(trabajo, "tipo") == "importar") { if (!File.Exists(Path.Combine(Salida, Json.Str(trabajo, "id") + ".json"))) NomosImportar.Seguir(trabajo); else Borrar(EnCurso); return; }
            string id = Json.Str(trabajo, "id"), clase = Json.Str(trabajo, "clase");
            if (File.Exists(Path.Combine(Salida, id + ".json"))) { Limpiar(clase); return; }   // ya terminado antes de la recarga
            if (Json.Bool(trabajo, "ejecutado"))
            {
                // el paso ya corrió: nunca se ejecuta dos veces. Se espera a que el editor publique sus cambios y se cierra
                if (NomosPaso.Cerrando) return;
                Terminar(trabajo, Json.Str(trabajo, "fallo", null) == null, Json.Str(trabajo, "salida"), Json.Str(trabajo, "fallo", null));
                return;
            }
            var tipo = Buscar(clase);
            if (tipo != null) { Ejecutar(trabajo, tipo); return; }
            var errores = Json.Str(trabajo, "errores", null);
            if (errores != null) { Terminar(trabajo, false, "", errores); return; }
            if (!Json.Bool(trabajo, "refrescado"))
            {
                trabajo["refrescado"] = true;
                Escribir(EnCurso, trabajo);
                AssetDatabase.Refresh();
                return;
            }
            if (Unix() - Json.Num(trabajo, "t0") > EsperaClase)
                Terminar(trabajo, false, "", $"No encontré la clase {clase} tras compilar. ¿Existe {CarpetaPasos}/{clase}.cs?");
        }

        static Type Buscar(string clase) =>
            string.IsNullOrEmpty(clase) ? null : AppDomain.CurrentDomain.GetAssemblies().Select(a => a.GetType(clase, false)).FirstOrDefault(t => t != null);

        static void Ejecutar(Dictionary<string, object> trabajo, Type tipo)
        {
            var salida = new StringBuilder();
            Application.LogCallback anotar = (mensaje, pila, tipoLog) => salida.AppendLine(mensaje);
            string error = null;
            var metodo = tipo.GetMethod("Ejecutar", BindingFlags.Public | BindingFlags.Static, null, Type.EmptyTypes, null);
            Application.logMessageReceived += anotar;
            NomosPaso.Begin(Json.Str(trabajo, "runId", "director"), Json.Str(trabajo, "texto"), Json.Str(trabajo, "id"));
            try
            {
                if (metodo == null) error = $"{tipo.Name} no tiene «public static void Ejecutar()».";
                else metodo.Invoke(null, null);
            }
            catch (TargetInvocationException e) { error = (e.InnerException ?? e).ToString(); }
            catch (Exception e) { error = e.ToString(); }
            finally
            {
                NomosPaso.End();
                Application.logMessageReceived -= anotar;
            }
            // en disco antes de nada: si Unity recarga ahora, al volver no se repite el paso, solo se cierra
            trabajo["ejecutado"] = true;
            trabajo["salida"] = salida.ToString();
            trabajo["fallo"] = error;
            Escribir(EnCurso, trabajo);
        }

        /// <summary>Escribe salida/&lt;id&gt;.json, suelta en-curso.json y borra el script del paso (y su .meta).</summary>
        static void Terminar(Dictionary<string, object> trabajo, bool ok, string salida, string error)
        {
            string id = Json.Str(trabajo, "id");
            Directory.CreateDirectory(Salida);
            var resultado = new Dictionary<string, object>
            {
                { "ok", ok }, { "salida", salida }, { "error", error }, { "ms", (long)Math.Round((Unix() - Json.Num(trabajo, "t0", Unix())) * 1000) },
                { "cambios", Json.Bool(trabajo, "ejecutado") ? NomosPaso.UltimosCambios : NomosPaso.Vacios() },
            };
            if (Json.Bool(trabajo, "ejecutado") && NomosPaso.UltimasCapturas != null) resultado["capturas"] = NomosPaso.UltimasCapturas;
            Escribir(Path.Combine(Salida, id + ".json"), resultado);
            NomosEscena.Escribir();   // la escena tras el paso: el servicio la mira para no duplicar
            SessionState.SetInt(KTrabajos, SessionState.GetInt(KTrabajos, 0) + 1);
            Limpiar(Json.Str(trabajo, "clase"));
        }

        /// <summary>El trabajo en curso a disco (NomosProbar: sobrevive a la recarga al entrar en Play).</summary>
        internal static void Guardar(Dictionary<string, object> trabajo) => Escribir(EnCurso, trabajo);

        /// <summary>Escribe salida/&lt;id&gt;.json con un resultado ya hecho y suelta en-curso.json (NomosProbar).</summary>
        internal static void Publicar(Dictionary<string, object> trabajo, Dictionary<string, object> resultado)
        {
            Directory.CreateDirectory(Salida);
            Escribir(Path.Combine(Salida, Json.Str(trabajo, "id") + ".json"), resultado);
            SessionState.SetInt(KTrabajos, SessionState.GetInt(KTrabajos, 0) + 1);
            Borrar(EnCurso);
        }

        static void Limpiar(string clase)
        {
            Borrar(EnCurso);
            if (string.IsNullOrEmpty(clase)) return;
            string ruta = CarpetaPasos + "/" + clase + ".cs";
            if (File.Exists(Path.Combine(NomosServicio.Raiz, ruta))) AssetDatabase.DeleteAsset(ruta);   // también su .meta; recompila sin él
        }

        /// <summary>Un script que no compila: los errores que nombran su archivo (o todos, si el proyecto ya estaba roto) van al trabajo.</summary>
        static void Compilado(string ensamblado, CompilerMessage[] mensajes)
        {
            if (!Activa) return;
            var errores = mensajes.Where(m => m.type == CompilerMessageType.Error).ToList();
            if (errores.Count == 0) return;
            var trabajo = Leer(EnCurso);
            if (trabajo == null) return;
            string clase = Json.Str(trabajo, "clase");
            var nuestros = errores.Where(m => (m.file ?? "").Replace('\\', '/').EndsWith("/" + clase + ".cs", StringComparison.OrdinalIgnoreCase)).ToList();
            string texto = nuestros.Count > 0
                ? string.Join("\n", nuestros.Select(m => m.message))
                : "El proyecto no compila:\n" + string.Join("\n", errores.Take(10).Select(m => m.message));
            trabajo["errores"] = texto;
            Escribir(EnCurso, trabajo);
        }

        static Dictionary<string, object> Leer(string ruta)
        {
            if (!File.Exists(ruta)) return null;
            try { return Json.Obj(Json.Parse(File.ReadAllText(ruta, Encoding.UTF8))); }
            catch (FormatException) { return null; }
            catch (IOException) { return null; }
        }

        static void Escribir(string ruta, object datos)
        {
            string tmp = ruta + ".tmp";
            File.WriteAllText(tmp, Json.Write(datos), new UTF8Encoding(false));
            if (File.Exists(ruta)) File.Replace(tmp, ruta, null);
            else File.Move(tmp, ruta);
        }

        static void Borrar(string ruta)
        {
            try { if (File.Exists(ruta)) File.Delete(ruta); } catch (IOException) { }
        }
    }
}
