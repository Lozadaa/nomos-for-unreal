using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using UnityEditor;
using UnityEngine;
using UnityEngine.Networking;

namespace Nomos.Live
{
    public enum NomosEstado { SinNomos, Parado, Arrancando, Listo }

    /// <summary>
    /// Encontrar, arrancar y llamar al servicio de Nomos del proyecto. Todo HTTP es asíncrono (UnityWebRequest):
    /// nada congela el editor. Una lectura que falla por conexión se repite una vez; con el servicio caído reintenta a los 0,5, 2, 5 y 15 s y luego cada 15 s.
    /// Lo que debe sobrevivir a una recarga de scripts va en SessionState.
    /// </summary>
    [InitializeOnLoad]
    public static class NomosServicio
    {
        static readonly double[] Reintentos = { 0.5, 2, 5, 15 };
        const double PlazoArranque = 60, CadaListo = 15;
        const string KEstado = "nomos.estado", KFrase = "nomos.frase", KIntento = "nomos.intento",
            KProximo = "nomos.proximo", KLimite = "nomos.limiteArranque";

        /// <summary>Solo pruebas: otra raíz de proyecto. Vacío = la carpeta que contiene Assets/.</summary>
        public static string RaizPruebas;
        public static event Action Cambio;
        static bool comprobando;

        static NomosServicio()
        {
            if (EsEditorDePersona) EditorApplication.update += Tick;
        }

        public static bool EsEditorDePersona => !Application.isBatchMode;
        public static string Raiz => string.IsNullOrEmpty(RaizPruebas) ? Path.GetDirectoryName(Application.dataPath) : RaizPruebas;

        public static NomosEstado Estado
        {
            get => (NomosEstado)SessionState.GetInt(KEstado, (int)NomosEstado.Parado);
            private set
            {
                if (Estado == value) return;
                if (Estado == NomosEstado.Listo && value == NomosEstado.Parado) UnityEngine.Debug.Log("Nomos: el servicio no responde; reintento enseguida y luego a los 2, 5 y 15 s.");
                SessionState.SetInt(KEstado, (int)value);
                Cambio?.Invoke();
            }
        }

        /// <summary>La frase de la fila de estado (sin la cuenta de agentes, que pone la ventana).</summary>
        public static string Frase
        {
            get
            {
                switch (Estado)
                {
                    case NomosEstado.SinNomos: return "Este proyecto no tiene Nomos.";
                    case NomosEstado.Arrancando: return "Arrancando…";
                    case NomosEstado.Listo: return "Listo";
                    default: return SessionState.GetString(KFrase, "Nomos está parado");
                }
            }
        }

        static double Ahora => EditorApplication.timeSinceStartup;

        static void Tick()
        {
            if (comprobando) return;
            var e = Estado;
            double proximo = SessionState.GetFloat(KProximo, 0);
            if (e == NomosEstado.Arrancando && Ahora >= proximo) { SessionState.SetFloat(KProximo, (float)(Ahora + 1)); Comprobar(); }
            else if (e != NomosEstado.Arrancando && Ahora >= proximo) Comprobar();
        }

        /// <summary>Mira si hay Nomos y si responde; `fin` recibe el estado resultante.</summary>
        public static void Comprobar(Action<NomosEstado> fin = null)
        {
            if (!Directory.Exists(Path.Combine(Raiz, "Tools", "Nomos")))
            {
                Programar(CadaListo);
                Estado = NomosEstado.SinNomos;
                fin?.Invoke(Estado);
                return;
            }
            if (Estado == NomosEstado.SinNomos) Estado = NomosEstado.Parado;
            var conexion = LeerConexion();
            if (conexion == null)
            {
                Fallo();
                fin?.Invoke(Estado);
                return;
            }
            comprobando = true;
            var req = UnityWebRequest.Get(conexion.Value.url + "/health");
            req.timeout = 3;
            req.SendWebRequest().completed += _ =>
            {
                comprobando = false;
                bool ok = req.result == UnityWebRequest.Result.Success;
                req.Dispose();
                if (ok)
                {
                    SessionState.SetInt(KIntento, 0);
                    SessionState.EraseString(KFrase);
                    Programar(CadaListo);
                    Estado = NomosEstado.Listo;
                }
                else Fallo();
                fin?.Invoke(Estado);
            };
        }

        static void Programar(double segundos) => SessionState.SetFloat(KProximo, (float)(Ahora + segundos));

        static void Fallo()
        {
            if (Estado == NomosEstado.Arrancando)
            {
                if (Ahora < SessionState.GetFloat(KLimite, 0)) return;   // sigue mirando cada segundo
                SessionState.SetString(KFrase, "Nomos no arrancó: mira `nomos doctor`");
                SessionState.SetInt(KIntento, 0);
                Programar(Reintentos[0]);
                Estado = NomosEstado.Parado;
                return;
            }
            int intento = SessionState.GetInt(KIntento, 0);
            Programar(Reintentos[Math.Min(intento, Reintentos.Length - 1)]);
            SessionState.SetInt(KIntento, intento + 1);
            Estado = NomosEstado.Parado;
        }

        /// <summary>Una petición falló por conexión: el servicio se da por parado y empiezan los reintentos.</summary>
        static void MarcarCaido()
        {
            if (Estado != NomosEstado.Listo) return;
            SessionState.SetInt(KIntento, 0);
            Fallo();
        }

        /// <summary>Lanza `nomos start --data .nomos --no-open` en la raíz del proyecto, sin ventana.</summary>
        public static void Iniciar()
        {
            if (Estado == NomosEstado.SinNomos || Estado == NomosEstado.Arrancando) return;
            try
            {
                bool windows = Application.platform == RuntimePlatform.WindowsEditor;
                var info = windows
                    ? new ProcessStartInfo("cmd.exe", "/c \"\"" + Path.Combine(Raiz, "nomos.cmd") + "\" start --data .nomos --no-open\"")
                    : new ProcessStartInfo("/bin/sh", "\"" + Path.Combine(Raiz, "nomos.sh") + "\" start --data .nomos --no-open");
                info.WorkingDirectory = Raiz;
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                Process.Start(info)?.Dispose();
            }
            catch (Exception)
            {
                SessionState.SetString(KFrase, "Nomos no arrancó: mira `nomos doctor`");
                Estado = NomosEstado.Parado;
                return;
            }
            SessionState.SetFloat(KLimite, (float)(Ahora + PlazoArranque));
            Programar(1);
            Estado = NomosEstado.Arrancando;
        }

        public struct Conexion { public string url, token; }

        /// <summary>Puerto y token de `.nomos/service.json`; se releen en cada llamada porque cambian al reiniciar.</summary>
        public static Conexion? LeerConexion()
        {
            try
            {
                var datos = Json.Parse(File.ReadAllText(Path.Combine(Raiz, ".nomos", "service.json")));
                int port = (int)Json.Num(datos, "port");
                if (port <= 0) return null;
                return new Conexion { url = "http://127.0.0.1:" + port, token = Json.Str(datos, "token") };
            }
            catch (Exception) { return null; }
        }

        /// <summary>
        /// Lo que vuelve de una petición. `SinServicio`: no se llegó a pedir (Nomos no está listo o no hay service.json):
        /// la fila de estado ya lo dice y una sección no debe pintarlo como error. `Ok`: 2xx.
        /// </summary>
        public struct Respuesta
        {
            public bool SinServicio;
            public long Codigo;
            public string Texto;
            public bool Ok => !SinServicio && Codigo >= 200 && Codigo < 300;
        }

        public static void Get(string ruta, Action<Respuesta> alTerminar, int timeout = 10) => Pedir("GET", ruta, null, timeout, alTerminar);
        public static void Post(string ruta, object cuerpo, Action<Respuesta> alTerminar, int timeout = 10) => Pedir("POST", ruta, cuerpo, timeout, alTerminar);
        public static void Get(string ruta, Action<bool, string> alTerminar, int timeout = 10) => Pedir("GET", ruta, null, timeout, r => alTerminar?.Invoke(r.Ok, r.Texto));
        public static void Post(string ruta, object cuerpo, Action<bool, string> alTerminar = null, int timeout = 10) => Pedir("POST", ruta, cuerpo, timeout, r => alTerminar?.Invoke(r.Ok, r.Texto));

        /// <summary>Solo con el servicio Listo; si no, responde SinServicio sin tocar la red. El cuerpo va y vuelve en UTF-8.</summary>
        static void Pedir(string metodo, string ruta, object cuerpo, int timeout, Action<Respuesta> alTerminar)
        {
            var conexion = Estado == NomosEstado.Listo ? LeerConexion() : null;
            if (conexion == null) { alTerminar?.Invoke(new Respuesta { SinServicio = true }); return; }
            // una lectura que ya está en vuelo no se repite: quien la pide otra vez recibe la misma respuesta. Así el sondeo
            // (cada 3 s, varias rutas) no se amontona cuando el editor se queda parado compilando o importando.
            if (metodo == "GET")
            {
                // …salvo que lleve en vuelo más de lo que puede tardar (plazo y su repetición): su respuesta ya no va a llegar
                // (el editor la abortó sin avisar) y sin esto esa ruta se quedaría muda hasta la siguiente recarga
                if (enVuelo.TryGetValue(ruta, out var vuelo) && Ahora < vuelo.caduca) { vuelo.esperan.Add(alTerminar); return; }
                enVuelo[ruta] = (new List<Action<Respuesta>> { alTerminar }, Ahora + timeout * 2 + 5);
            }
            var mios = metodo == "GET" ? enVuelo[ruta].esperan : null;
            Enviar(metodo, ruta, cuerpo, timeout, conexion.Value, 0, r =>
            {
                if (!r.Ok) AnotarFallo(metodo, ruta, r);
                if (mios == null) { alTerminar?.Invoke(r); return; }
                if (enVuelo.TryGetValue(ruta, out var v) && ReferenceEquals(v.esperan, mios)) enVuelo.Remove(ruta);
                foreach (var a in mios.ToArray())
                {
                    try { a?.Invoke(r); }
                    catch (Exception e) { UnityEngine.Debug.LogException(e); }   // el fallo de uno no deja sin respuesta a los demás
                }
            });
        }

        static readonly Dictionary<string, (List<Action<Respuesta>> esperan, double caduca)> enVuelo = new Dictionary<string, (List<Action<Respuesta>>, double)>();

        /// <summary>La última lectura o escritura que no salió bien, con su motivo (para saber por qué una sección dio error).</summary>
        public static string UltimoFallo { get; private set; }

        static void AnotarFallo(string metodo, string ruta, Respuesta r)
        {
            string cuerpo = string.IsNullOrEmpty(r.Texto) ? "" : " · " + (r.Texto.Length > 200 ? r.Texto.Substring(0, 200) : r.Texto);
            UltimoFallo = $"{DateTime.Now:HH:mm:ss} {metodo} {ruta}: {(r.Codigo == 0 ? "sin conexión tras repetirla" : "HTTP " + r.Codigo)}{cuerpo}";
            UnityEngine.Debug.LogWarning("Nomos: " + UltimoFallo);
        }
        /// <summary>Peticiones que fallaron por conexión y salieron bien al repetirlas (para las pruebas y para diagnosticar).</summary>
        public static int Recuperadas { get; private set; }

        static void Enviar(string metodo, string ruta, object cuerpo, int timeout, Conexion conexion, int intento, Action<Respuesta> fin)
        {
            var req = new UnityWebRequest(conexion.url + ruta, metodo) { downloadHandler = new DownloadHandlerBuffer(), timeout = timeout };
            if (cuerpo != null)
            {
                req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(Json.Write(cuerpo)));
                req.SetRequestHeader("Content-Type", "application/json; charset=utf-8");
            }
            req.SetRequestHeader("Authorization", "Bearer " + conexion.token);
            req.SendWebRequest().completed += _ =>
            {
                var resultado = req.result;
                long codigo = req.responseCode;
                // los bytes, no downloadHandler.text: sin charset en la cabecera, .text puede no leerlos como UTF-8
                var datos = req.downloadHandler?.data;
                string texto = datos == null ? null : Encoding.UTF8.GetString(datos);
                req.Dispose();
                bool sinConexion = resultado == UnityWebRequest.Result.ConnectionError;
                // un fallo de conexión suelto casi nunca es el servicio: es el editor, que estuvo parado (compilar, importar,
                // un diálogo) y al volver da la petición por caducada. Las lecturas se repiten una vez antes de dar a Nomos por
                // caído; lo que escribe (POST) no, para no mandarlo dos veces.
                if (sinConexion && intento == 0 && metodo == "GET")
                {
                    Enviar(metodo, ruta, cuerpo, timeout, LeerConexion() ?? conexion, 1, r => { if (r.Ok) Recuperadas++; fin(r); });
                    return;
                }
                if (sinConexion) MarcarCaido();
                fin(new Respuesta { Codigo = sinConexion ? 0 : codigo, Texto = texto });
            };
        }

        /// <summary>Solo capturas: fija un estado (Arrancando se mantiene 10 min sin mirar el servicio).</summary>
        internal static void FijarParaCapturas(NomosEstado e)
        {
            SessionState.SetFloat(KLimite, (float)(Ahora + 600));
            Programar(e == NomosEstado.Listo ? CadaListo : 600);
            Estado = e;
            Cambio?.Invoke();
        }

        /// <summary>Solo pruebas: vuelve al estado inicial.</summary>
        public static void Reiniciar()
        {
            foreach (var k in new[] { KEstado, KIntento }) SessionState.EraseInt(k);
            foreach (var k in new[] { KProximo, KLimite }) SessionState.EraseFloat(k);
            SessionState.EraseString(KFrase);
            comprobando = false;
        }
    }
}
