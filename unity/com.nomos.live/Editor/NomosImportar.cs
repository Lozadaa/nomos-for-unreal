using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;

namespace Nomos.Live
{
    /// <summary>
    /// `nomos unity importar` (docs/vivo-protocolo.md, «Los assets que ya tiene la persona»): importa un .unitypackage de la
    /// caché de la Asset Store dentro de un paso (grupo de Undo y cambios.archivos, así «Deshacer» lo manda a la papelera).
    /// Importar puede recargar el dominio, así que el estado vive en en-curso.json, como en NomosProbar:
    /// pendiente → importando → cerrando → hecho. Si una recarga corta el paso abierto, el resultado sale sin cambios
    /// (nunca con los de otro paso).
    /// </summary>
    public static class NomosImportar
    {
        const string KFin = "Nomos.Importar.fin";
        const double Limite = 15 * 60;
        static bool oyendo;

        static double Ahora => EditorApplication.timeSinceStartup;

        public static void Seguir(Dictionary<string, object> trabajo)
        {
            string estado = Json.Str(trabajo, "estado", "pendiente"), ruta = Json.Str(trabajo, "ruta");
            if (estado == "pendiente")
            {
                if (!File.Exists(ruta)) { NomosColaVivo.Publicar(trabajo, Fallo("asset_desconocido")); return; }
                if (EditorApplication.isPlayingOrWillChangePlaymode) { NomosColaVivo.Publicar(trabajo, Fallo("ya_en_play")); return; }
                SessionState.EraseString(KFin);
                Oir();
                NomosPaso.Begin(Json.Str(trabajo, "runId", "director"), Json.Str(trabajo, "texto"), Json.Str(trabajo, "id"));
                trabajo["estado"] = "importando";
                trabajo["t0Import"] = Ahora;
                NomosColaVivo.Guardar(trabajo);
                AssetDatabase.ImportPackage(ruta, false);
                return;
            }
            if (estado == "importando")
            {
                Oir();
                string fin = SessionState.GetString(KFin, "");
                bool perdido = !NomosPaso.Abierto;   // una recarga de dominio cerró el paso por el camino
                if (fin.Length == 0 && !perdido && Ahora - Json.Num(trabajo, "t0Import", Ahora) < Limite) return;
                if (!perdido) NomosPaso.End();
                trabajo["estado"] = "cerrando";
                trabajo["fin"] = fin.Length > 0 ? fin : perdido ? "completado" : "vivo_timeout";
                trabajo["sinCambios"] = perdido;
                NomosColaVivo.Guardar(trabajo);
                return;
            }
            if (estado == "cerrando" && !NomosPaso.Cerrando) NomosColaVivo.Publicar(trabajo, Cerrar(trabajo));
        }

        /// <summary>El resultado: ok si Unity dijo «completado»; los archivos que trajo, del paso (o vacíos si se perdió).</summary>
        public static Dictionary<string, object> Cerrar(Dictionary<string, object> trabajo)
        {
            if (oyendo)
            {
                AssetDatabase.importPackageCompleted -= Completado;
                AssetDatabase.importPackageFailed -= Fallido;
                AssetDatabase.importPackageCancelled -= Cancelado;
                oyendo = false;
            }
            string fin = Json.Str(trabajo, "fin", "completado");
            var r = fin == "completado" ? new Dictionary<string, object> { { "ok", true }, { "error", null } } : Fallo(fin);
            r["cambios"] = Json.Bool(trabajo, "sinCambios") ? NomosPaso.Vacios() : NomosPaso.UltimosCambios;
            r["ms"] = (long)Math.Round((Ahora - Json.Num(trabajo, "t0Import", Ahora)) * 1000);
            r["salida"] = "";
            return r;
        }

        static void Oir()
        {
            if (oyendo) return;   // la recarga de dominio lo reinicia: se vuelve a suscribir
            AssetDatabase.importPackageCompleted += Completado;
            AssetDatabase.importPackageFailed += Fallido;
            AssetDatabase.importPackageCancelled += Cancelado;
            oyendo = true;
        }

        static void Completado(string paquete) => SessionState.SetString(KFin, "completado");
        static void Cancelado(string paquete) => SessionState.SetString(KFin, "cancelado");
        static void Fallido(string paquete, string error) => SessionState.SetString(KFin, "importacion_fallida: " + error);

        static Dictionary<string, object> Fallo(string error) => new Dictionary<string, object> { { "ok", false }, { "error", error } };
    }
}
