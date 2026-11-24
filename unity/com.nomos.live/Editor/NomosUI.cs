using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.CompilerServices;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

[assembly: InternalsVisibleTo("Nomos.Live.Editor.Tests")]

namespace Nomos.Live
{
    /// <summary>Iconos del propio editor (nunca dibujados a mano). Se toma el primer nombre que exista en esta versión.</summary>
    public static class NomosIconos
    {
        public static Texture2D Buscar(params string[] nombres)
        {
            foreach (var n in nombres)
            {
                var t = EditorGUIUtility.FindTexture(n);
                if (t != null) return t;
            }
            return null;
        }

        /// <summary>El punto blanco del editor (el de los iconos de gizmo); la hoja o el dato lo tiñen.</summary>
        public static Texture2D Punto() => Buscar("sv_icon_dot0_pix16_gizmo", "winbtn_mac_inact");
        /// <summary>Flecha del editor (apunta a la derecha); el cursor la gira y la tiñe.</summary>
        public static Texture2D Flecha() => Buscar("d_PlayButton", "PlayButton");
        public static Texture2D Volver() => Buscar("d_back", "back");
    }

    /// <summary>
    /// Piezas de interfaz con el estilo de Nomos (docs/vivo-ui.md). Colores, radios, espacios y letra salen de Nomos.uss:
    /// aquí solo se ponen clases.
    /// </summary>
    public static class NomosUI
    {
        const string RutaHoja = "Packages/com.nomos.live/Editor/Nomos.uss";
        static StyleSheet hoja;

        public static StyleSheet Hoja => hoja != null ? hoja : hoja = AssetDatabase.LoadAssetAtPath<StyleSheet>(RutaHoja);

        /// <summary>Pone la hoja de Nomos y su clase raíz (variables, fondo y letra) a un elemento.</summary>
        public static T Aplicar<T>(T raiz) where T : VisualElement
        {
            if (Hoja != null && !raiz.styleSheets.Contains(Hoja)) raiz.styleSheets.Add(Hoja);
            raiz.AddToClassList("nomos");
            return raiz;
        }

        public static Label Texto(string texto, params string[] clases)
        {
            var l = new Label(texto);
            foreach (var c in clases) l.AddToClassList(c);
            return l;
        }

        public static VisualElement Caja(params string[] clases)
        {
            var e = new VisualElement();
            foreach (var c in clases) e.AddToClassList(c);
            return e;
        }

        public static VisualElement Fila(params string[] clases)
        {
            var f = Caja(clases);
            f.AddToClassList("fila");
            return f;
        }

        public static Button Boton(string texto, Action alPulsar, bool principal = false)
        {
            var b = new Button(alPulsar) { text = texto };
            b.AddToClassList("boton");
            if (principal) b.AddToClassList("principal");
            return b;
        }

        /// <summary>Un icono del editor como fondo de un elemento: la hoja decide su tinte (clase «icono»).</summary>
        public static VisualElement Icono(Texture2D textura, params string[] clases)
        {
            var e = Caja(clases);
            e.AddToClassList("icono");
            e.style.backgroundImage = textura;
            return e;
        }

        /// <summary>Punto de estado (8 px) con la clase de su estado: e-run, e-rev, e-ok, e-toca, e-mal, e-cola.</summary>
        public static VisualElement Punto(string claseEstado)
        {
            var p = Caja("punto", claseEstado);
            p.style.backgroundImage = NomosIconos.Punto();
            return p;
        }

        /// <summary>Punto del color de un agente (el color es un dato del servicio, no del estilo).</summary>
        public static VisualElement PuntoAgente(Color color)
        {
            var p = Caja("punto");
            p.style.backgroundImage = NomosIconos.Punto();
            p.style.unityBackgroundImageTintColor = color;
            return p;
        }

        /// <summary>Chip de un agente: borde izquierdo de su color, punto y «Nombre · rol».</summary>
        public static VisualElement ChipAgente(Agente a, string clase = "chip-agente")
        {
            var chip = Fila(clase);
            chip.style.borderLeftColor = a.color;
            chip.Add(PuntoAgente(a.color));
            chip.Add(Texto(NomosVivo.TextoFicha(a), "corta"));
            chip.tooltip = NomosVivo.Tooltip(a);
            return chip;
        }

        /// <summary>El estado de una tarea con las palabras del panel web (panel/src/lib/filas.ts).</summary>
        public static (string clase, string texto) EstadoDeTarea(object t)
        {
            string estado = Json.Str(t, "state");
            if (Json.Str(t, "decisionId", null) != null) return ("e-toca", "Espera tu decisión");
            if (Json.De(t, "failure") != null || (Json.Str(t, "blockedReason", null) != null && estado != "cerrando")) return ("e-mal", "Atascada");
            switch (estado)
            {
                case "implementando": return ("e-run", "Implementando");
                case "revisando": return ("e-rev", "En revisión");
                case "probando": return ("e-rev", "Probando");
                case "integrando": return ("e-run", "Integrando");
                case "cerrando": return ("e-run", "Cerrando");
                case "done": return ("e-ok", "Hecha");
                default: return ("e-cola", "En cola");
            }
        }

        /// <summary>Fila que se recorre con las flechas y se activa con Enter (foco visible por la hoja).</summary>
        public static void Navegable(VisualElement fila, Action activar)
        {
            fila.focusable = true;
            fila.tabIndex = 0;
            fila.RegisterCallback<KeyDownEvent>(e =>
            {
                if (e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter) { activar?.Invoke(); e.StopPropagation(); return; }
                if (e.keyCode != KeyCode.DownArrow && e.keyCode != KeyCode.UpArrow) return;
                var padre = fila.parent;
                if (padre == null) return;
                int i = padre.IndexOf(fila) + (e.keyCode == KeyCode.DownArrow ? 1 : -1);
                for (; i >= 0 && i < padre.childCount; i += e.keyCode == KeyCode.DownArrow ? 1 : -1)
                    if (padre[i].focusable) { padre[i].Focus(); break; }
                e.StopPropagation();
            });
            if (activar != null) fila.RegisterCallback<ClickEvent>(_ => activar());
        }

        /// <summary>Elemento con su menú de clic derecho (sin filas fijas de botones).</summary>
        public static void Menu(VisualElement e, Action<GenericMenu> llenar) =>
            e.RegisterCallback<MouseDownEvent>(ev =>
            {
                if (ev.button != 1) return;
                var m = new GenericMenu();
                llenar(m);
                m.ShowAsContext();
                ev.StopPropagation();
            });

        /// <summary>Caja de texto: Enter envía, Mayús+Enter salta de línea (si es de varias), Esc cancela.</summary>
        public static TextField Campo(string marcador, Action<string> enviar, Action cancelar = null, bool varias = false)
        {
            var campo = new TextField { multiline = varias };
            campo.AddToClassList("campo");
            campo.textEdition.placeholder = marcador;
            campo.RegisterCallback<KeyDownEvent>(e =>
            {
                bool enter = e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter || e.character == '\n';
                if (enter && !e.shiftKey)
                {
                    var t = campo.value?.Trim();
                    if (e.keyCode != KeyCode.None && !string.IsNullOrEmpty(t)) enviar(t);
                    e.StopImmediatePropagation();
                }
                else if (e.keyCode == KeyCode.Escape && cancelar != null)
                {
                    cancelar();
                    e.StopImmediatePropagation();
                }
            }, TrickleDown.TrickleDown);
            return campo;
        }

        /// <summary>Filas fantasma del mismo alto que las reales, mientras llega la primera respuesta.</summary>
        public static void Fantasmas(VisualElement donde, int n = 4)
        {
            donde.Clear();
            for (int i = 0; i < n; i++) donde.Add(Caja("fantasma"));
        }

        public static Label Vacio(string texto) => Texto(texto, "vacio");

        public static string Hace(DateTime cuando, DateTime ahora)
        {
            var d = ahora - cuando;
            if (d.TotalMinutes < 1) return "ahora";
            if (d.TotalHours < 1) return $"hace {(int)d.TotalMinutes} min";
            if (d.TotalDays < 1) return $"hace {(int)d.TotalHours} h";
            return $"hace {(int)d.TotalDays} d";
        }

        public static string Duracion(TimeSpan d) =>
            d.TotalMinutes < 1 ? "menos de un minuto" : d.TotalHours < 1 ? $"{(int)d.TotalMinutes} min" : $"{(int)d.TotalHours} h {d.Minutes} min";

        public static DateTime? Fecha(string iso) =>
            DateTime.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var f) ? f : (DateTime?)null;

        public static string Cuenta(int n, string uno, string varios) => n == 1 ? $"1 {uno}" : $"{n} {varios}";
    }
}
