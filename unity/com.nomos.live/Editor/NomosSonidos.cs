using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace Nomos.Live
{
    /// <summary>Qué suena, de menos a más urgente: en un refresco gana el mayor.</summary>
    public enum Timbre { Ninguno, Respuesta, Espera, Error }

    /// <summary>
    /// Los avisos sonoros de la ventana (docs/vivo-ui.md, «Sonidos»): una respuesta de Nomos, algo nuevo que te espera y un
    /// paso o una prueba que acaba mal. Los clips viven en Editor/Sonidos (respuesta, espera, error; .ogg o .wav); si falta
    /// uno, ese aviso no suena. Silenciar se guarda por persona en EditorPrefs. Cada vez el tono varía ±4 %.
    /// </summary>
    public static class NomosSonidos
    {
        const string KActivos = "Nomos.Sonidos.Activos", Carpeta = "Packages/com.nomos.live/Editor/Sonidos/";
        public const float Variacion = 0.04f;

        /// <summary>Solo pruebas: recibe cada timbre que suena y su tono, antes de reproducirlo.</summary>
        public static Action<Timbre, float> AlSonar;
        /// <summary>Solo pruebas: no reproduce nada (las pruebas no deben hacer ruido).</summary>
        public static bool Mudo;

        public static bool Activos
        {
            get => EditorPrefs.GetBool(KActivos, true);
            set => EditorPrefs.SetBool(KActivos, value);
        }

        public static void Sonar(Timbre t)
        {
            if (t == Timbre.Ninguno || !Activos) return;
            float tono = 1 + UnityEngine.Random.Range(-Variacion, Variacion);
            AlSonar?.Invoke(t, tono);
            if (Mudo) return;
            try
            {
                var clip = Clip(t);
                if (clip == null) return;
                var fuente = Fuente();
                fuente.pitch = tono;
                fuente.volume = 0.6f;
                fuente.clip = clip;   // Play y no PlayOneShot: uno por refresco, y isPlaying dice si arrancó
                fuente.Play();
            }
            catch (Exception) { }   // un aviso que no suena no rompe la ventana
        }

        /// <summary>Solo pruebas: si el último aviso está sonando.</summary>
        internal static bool Sonando => fuente != null && fuente.isPlaying;

        internal static AudioClip Clip(Timbre t)
        {
            string nombre = t == Timbre.Respuesta ? "respuesta" : t == Timbre.Espera ? "espera" : "error";
            return AssetDatabase.LoadAssetAtPath<AudioClip>(Carpeta + nombre + ".ogg") ?? AssetDatabase.LoadAssetAtPath<AudioClip>(Carpeta + nombre + ".wav");
        }

        // ponytail: un AudioSource en un objeto oculto que no se guarda (API pública, suena sin Play y deja cambiar el tono).
        // AudioUtil.PlayPreviewClip es interna y no tiene tono; si este camino deja de sonar en otra versión, ese es el siguiente.
        static AudioSource fuente;
        static AudioSource Fuente()
        {
            if (fuente != null) return fuente;
            var go = EditorUtility.CreateGameObjectWithHideFlags("Nomos · sonidos", HideFlags.HideAndDontSave, typeof(AudioSource));
            fuente = go.GetComponent<AudioSource>();
            fuente.playOnAwake = false;
            fuente.spatialBlend = 0;
            return fuente;
        }
    }

    /// <summary>
    /// Decide qué suena en cada refresco: lo nuevo desde el anterior, nunca lo que ya estaba al abrir la ventana ni dos veces
    /// el mismo evento (cada uno con su clave). Como mucho un timbre por refresco: error &gt; te espera &gt; respuesta.
    /// </summary>
    public class AvisadorSonoro
    {
        readonly HashSet<string> vistos = new HashSet<string>();
        bool iniciado;

        public Timbre Refresco(IEnumerable<(string clave, Timbre timbre)> eventos)
        {
            var nuevos = eventos.Where(e => vistos.Add(e.clave)).Select(e => e.timbre).ToList();
            if (!iniciado) { iniciado = true; return Timbre.Ninguno; }   // lo que había al abrir no suena
            return nuevos.Count == 0 ? Timbre.Ninguno : nuevos.Max();
        }

        /// <summary>Los eventos de GET /messages: respuestas, bloques que esperan a la persona y pasos o pruebas que acaban mal.</summary>
        public static IEnumerable<(string, Timbre)> DeMensajes(List<object> mensajes)
        {
            foreach (var m in mensajes)
            {
                string id = Json.Str(m, "id");
                var respuestas = Json.Lista(Json.De(m, "replies"));
                for (int i = 0; i < respuestas.Count; i++)
                {
                    yield return ($"r:{id}:{i}", Timbre.Respuesta);
                    foreach (var b in Json.Lista(Json.De(respuestas[i], "bloques")))
                    {
                        string tipo = Json.Str(b, "tipo");
                        bool espera = tipo == "decision" || tipo == "aprobacion"
                            || (tipo == "pregunta" && Json.De(b, "respuesta") == null) || (tipo == "regla" && Json.Str(b, "estado") == "propuesta");
                        if (espera) yield return ($"b:{id}:{Json.Str(b, "id")}", Timbre.Espera);
                    }
                }
                foreach (var a in Json.Lista(Json.De(m, "actividad")))
                {
                    bool mal = Json.Str(a, "estado") == "error" || (Json.Bool(a, "prueba") && Json.Str(a, "estado") == "hecho" && !Json.Bool(a, "ok"));
                    if (mal) yield return ($"e:{id}:{Json.Str(a, "id", Json.Str(a, "at"))}", Timbre.Error);
                }
            }
        }
    }
}
