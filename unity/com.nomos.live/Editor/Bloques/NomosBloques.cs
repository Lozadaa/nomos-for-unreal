using System;
using System.Collections.Generic;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>Lo que un bloque necesita de la conversación: de qué mensaje es y cómo llevar a la persona a otro sitio.</summary>
    public class ContextoBloque
    {
        public string MessageId;
        public Action<string> AbrirTarea;
        public Action Refrescar;
        /// <summary>El primer elemento de la ventana (para abrir una confirmación encima); puede ser null en pruebas.</summary>
        public VisualElement Ventana;
    }

    /// <summary>Un componente del chat (docs/vivo-componentes.md): crea su elemento desde el JSON y lo pone al día si cambia.</summary>
    public interface IBloque
    {
        VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b);
        /// <summary>Pone al día el elemento con el JSON nuevo; false si hay que crearlo otra vez.</summary>
        bool Actualizar(VisualElement e, Dictionary<string, object> b);
    }

    /// <summary>
    /// El registro tipo → dibujo. Añadir un componente es un archivo en Editor/Bloques/ y una línea aquí
    /// (más su validación en service/src/vivo/bloques.ts).
    /// </summary>
    public static class NomosBloques
    {
        public const string Desconocido = "Esta versión no sabe mostrar esto";

        static readonly Dictionary<string, IBloque> registro = new Dictionary<string, IBloque>
        {
            { "texto", new BloqueTexto() },
            { "tarea", new BloqueTarea() },
            { "pregunta", new BloquePregunta() },
            { "opciones", new BloqueOpciones() },
            { "pasos", new BloquePasos() },
            { "objeto", new BloqueObjeto() },
            { "imagen", new BloqueImagen() },
            { "codigo", new BloqueCodigo() },
            { "decision", new BloqueDecision() },
            { "aprobacion", new BloqueAprobacion() },
            { "aviso", new BloqueAviso() },
            { "prueba", new BloquePrueba() },
            { "regla", new BloqueRegla() },
            { "ajuste", new BloqueAjuste() },
            { "asset", new BloqueAsset() },
            { "comparacion", new BloqueComparacion() },
        };

        public static IEnumerable<string> Tipos => registro.Keys;

        /// <summary>El elemento de un bloque; un tipo que no se conoce es una línea en faint (el texto de la respuesta ya lo cubre).</summary>
        public static VisualElement Dibujar(ContextoBloque ctx, object bloque)
        {
            var b = Json.Obj(bloque);
            string tipo = Json.Str(b, "tipo");
            VisualElement e;
            try
            {
                e = b != null && registro.TryGetValue(tipo, out var dibujo) ? dibujo.Crear(ctx, b) : null;
            }
            catch (Exception) { e = null; }   // un bloque roto no rompe el hilo
            if (e == null) e = NomosUI.Texto(Desconocido, "faint");
            e.AddToClassList("bloque");
            e.AddToClassList("bloque-" + (string.IsNullOrEmpty(tipo) ? "desconocido" : tipo));
            e.userData = Json.Write(bloque);
            return e;
        }

        /// <summary>Pone al día un bloque ya en pantalla sin recrearlo si su dibujo sabe hacerlo; si no, devuelve uno nuevo.</summary>
        public static VisualElement Actualizar(ContextoBloque ctx, VisualElement e, object bloque)
        {
            string json = Json.Write(bloque);
            if (e.userData as string == json) return e;
            var b = Json.Obj(bloque);
            if (b != null && registro.TryGetValue(Json.Str(b, "tipo"), out var dibujo) && dibujo.Actualizar(e, b)) { e.userData = json; return e; }
            return Dibujar(ctx, bloque);
        }

        /// <summary>Contesta un bloque (pregunta u opciones): crea el mensaje de la persona y despierta al director.</summary>
        public static void Contestar(ContextoBloque ctx, string bloqueId, List<string> elegidas, string libre, Action<bool> alTerminar)
        {
            var cuerpo = new Dictionary<string, object> { { "elegidas", elegidas.ConvertAll(x => (object)x) } };
            if (!string.IsNullOrEmpty(libre)) cuerpo["texto"] = libre;
            NomosServicio.Post($"/messages/{Uri.EscapeDataString(ctx.MessageId ?? "")}/bloques/{Uri.EscapeDataString(bloqueId)}/respuesta", cuerpo, r =>
            {
                alTerminar?.Invoke(r.Ok);
                if (r.Ok) ctx.Refrescar?.Invoke();
            });
        }
    }
}
