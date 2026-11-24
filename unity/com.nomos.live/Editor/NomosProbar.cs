using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace Nomos.Live
{
    /// <summary>
    /// `nomos unity probar` (docs/vivo-protocolo.md, «Probar lo que hizo»): entra en Play unos segundos, recoge los errores
    /// de consola, mira si están los objetos, captura y sale. El estado vive en en-curso.json (sobrevive a la recarga de
    /// dominio al entrar en Play): pendiente → entrando → jugando → saliendo → hecho. Nunca saca a la persona de Play.
    /// </summary>
    public static class NomosProbar
    {
        /// <summary>Solo pruebas: si el editor ya está en Play.</summary>
        public static Func<bool> EnPlay = () => EditorApplication.isPlaying;
        const string KErrores = "Nomos.Probar.errores";
        const int MaxErrores = 10, MaxLargo = 300;
        static bool oyendo;

        static List<string> Errores
        {
            get => Json.Lista(Json.Parse(SessionState.GetString(KErrores, "[]"))).Select(x => x?.ToString()).ToList();
            set => SessionState.SetString(KErrores, Json.Write(value.Cast<object>().ToList()));
        }

        /// <summary>Un mensaje de consola: los Error, Exception y Assert van al resultado (como mucho 10, de 300 caracteres).</summary>
        public static void Anotar(string mensaje, string pila, LogType tipo)
        {
            if (tipo != LogType.Error && tipo != LogType.Exception && tipo != LogType.Assert) return;
            var e = Errores;
            e.Add(mensaje.Length > MaxLargo ? mensaje.Substring(0, MaxLargo) : mensaje);
            Errores = e.Take(MaxErrores).ToList();
        }

        static double Ahora => EditorApplication.timeSinceStartup;

        /// <summary>Un paso de la máquina; lo llama la cola en cada actualización mientras el trabajo está en curso.</summary>
        public static void Seguir(Dictionary<string, object> trabajo)
        {
            string estado = Json.Str(trabajo, "estado", "pendiente");
            if (estado == "pendiente")
            {
                if (EnPlay()) { NomosColaVivo.Publicar(trabajo, Fallo("ya_en_play")); return; }
                if (EditorUtility.scriptCompilationFailed) { NomosColaVivo.Publicar(trabajo, Fallo("no_compila")); return; }
                Errores = new List<string>();
                trabajo["estado"] = "entrando";
                NomosColaVivo.Guardar(trabajo);
                EditorApplication.isPlaying = true;
                return;
            }
            if (estado == "entrando")
            {
                if (EditorApplication.isPlaying)
                {
                    Oir();
                    trabajo["estado"] = "jugando";
                    trabajo["t0Play"] = Ahora;
                    NomosColaVivo.Guardar(trabajo);
                }
                else if (!EditorApplication.isPlayingOrWillChangePlaymode) NomosColaVivo.Publicar(trabajo, Fallo("no_compila"));   // Unity no quiso entrar
                return;
            }
            if (estado == "jugando")
            {
                Oir();
                // la persona salió antes: se cierra con lo recogido hasta ahí
                if (!EditorApplication.isPlaying) { NomosColaVivo.Publicar(trabajo, Cerrar(trabajo)); return; }
                if (Ahora - Json.Num(trabajo, "t0Play", Ahora) < Json.Num(trabajo, "segundos", 5)) return;
                trabajo["resultado"] = Cerrar(trabajo, NomosCapturaPaso.Tomar(Json.Str(trabajo, "id"), "prueba"));
                trabajo["estado"] = "saliendo";
                NomosColaVivo.Guardar(trabajo);
                EditorApplication.isPlaying = false;
                return;
            }
            if (estado == "saliendo" && !EditorApplication.isPlaying && !EditorApplication.isPlayingOrWillChangePlaymode)
                NomosColaVivo.Publicar(trabajo, Json.Obj(Json.De(trabajo, "resultado")) ?? Cerrar(trabajo));
        }

        static void Oir()
        {
            if (oyendo) return;   // la recarga de dominio lo reinicia: se vuelve a suscribir
            Application.logMessageReceived += Anotar;
            oyendo = true;
        }

        /// <summary>El resultado: errores recogidos, cada objeto pedido (si está en la escena) y la captura. ok si no hay errores y están todos.</summary>
        public static Dictionary<string, object> Cerrar(Dictionary<string, object> trabajo, string captura = null)
        {
            if (oyendo) { Application.logMessageReceived -= Anotar; oyendo = false; }
            var errores = Errores;
            Errores = new List<string>();   // lo recogido se va con este resultado
            var objetos = new Dictionary<string, object>();
            foreach (var ruta in Json.Lista(Json.De(trabajo, "objetos")).Select(x => x?.ToString()).Where(x => !string.IsNullOrEmpty(x)))
                objetos[ruta] = NomosVivo.Buscar(ruta) != null;
            double t0 = Json.Num(trabajo, "t0Play", Ahora);
            var r = new Dictionary<string, object>
            {
                { "ok", errores.Count == 0 && objetos.Values.All(v => (bool)v) }, { "prueba", true },
                { "errores", errores.Cast<object>().ToList() }, { "objetos", objetos }, { "ms", (long)Math.Round((Ahora - t0) * 1000) },
            };
            if (captura != null) r["captura"] = captura;
            return r;
        }

        static Dictionary<string, object> Fallo(string error) => new Dictionary<string, object> { { "ok", false }, { "error", error } };
    }
}
