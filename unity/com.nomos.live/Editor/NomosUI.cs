using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

[assembly: InternalsVisibleTo("Nomos.Live.Editor.Tests")]

namespace Nomos.Live
{
    /// <summary>
    /// Iconos de Lucide (licencia ISC, Editor/Icons/), la familia del panel web. Unity 6 importa el SVG como VectorImage sin
    /// paquetes extra; el trazo viene en blanco y la hoja (o el dato, para el color de un agente) lo tiñe.
    /// </summary>
    public static class NomosIconos
    {
        const string Carpeta = "Packages/com.nomos.live/Editor/Icons/";
        static readonly Dictionary<string, VectorImage> cache = new Dictionary<string, VectorImage>();

        public static VectorImage Lucide(string nombre)
        {
            if (cache.TryGetValue(nombre, out var v) && v != null) return v;
            return cache[nombre] = AssetDatabase.LoadAssetAtPath<VectorImage>(Carpeta + nombre + ".svg");
        }

        /// <summary>Punto de estado: el círculo de Lucide relleno (circle-fill.svg).</summary>
        public static VectorImage Punto() => Lucide("circle-fill");
        /// <summary>Cursor de un agente: mouse-pointer-2 relleno, teñido de su color.</summary>
        public static VectorImage Cursor() => Lucide("mouse-pointer-2");
    }

    /// <summary>
    /// Piezas de interfaz con el estilo de Nomos (docs/vivo-ui.md). Colores, radios, espacios y letra salen de Nomos.uss:
    /// aquí solo se ponen clases. Todo lo que responde a un clic lleva la clase «pulsable» (la mano del ratón).
    /// </summary>
    public static class NomosUI
    {
        public const string Pulsable = "pulsable";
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
            var l = new Label(texto) { enableRichText = false };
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
            b.AddToClassList(Pulsable);
            if (principal) b.AddToClassList("principal");
            return b;
        }

        /// <summary>Botón con un icono de Lucide y, si hay texto, su palabra al lado.</summary>
        public static Button BotonIcono(string icono, string texto, Action alPulsar, params string[] clases)
        {
            var b = Boton("", alPulsar);
            b.AddToClassList("con-icono");
            foreach (var c in clases) b.AddToClassList(c);
            b.Add(Icono(icono));
            if (!string.IsNullOrEmpty(texto)) b.Add(Texto(texto, "sep-4"));
            return b;
        }

        /// <summary>Un icono de Lucide como fondo: la hoja decide su tamaño y su tinte (clase «icono»).</summary>
        public static VisualElement Icono(string nombre, params string[] clases)
        {
            var e = Caja(clases);
            e.AddToClassList("icono");
            e.AddToClassList("i-" + nombre);
            e.style.backgroundImage = new StyleBackground(NomosIconos.Lucide(nombre));
            return e;
        }

        /// <summary>Punto de estado (8 px) con la clase de su estado: e-run, e-rev, e-ok, e-toca, e-mal, e-cola.</summary>
        public static VisualElement Punto(string claseEstado)
        {
            var p = Caja("punto", claseEstado);
            p.style.backgroundImage = new StyleBackground(NomosIconos.Punto());
            return p;
        }

        /// <summary>Punto del color de un agente (el color es un dato del servicio, no del estilo).</summary>
        public static VisualElement PuntoAgente(Color color)
        {
            var p = Caja("punto");
            p.style.backgroundImage = new StyleBackground(NomosIconos.Punto());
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
            // cada tarea es un chat: su turno manda sobre la fase (docs/plan-tarea-chat.md)
            switch (Json.Str(t, "turno", null))
            {
                case "trabajando": return ("e-run", "Trabajando");
                case "arrancando": return ("e-run", "Arrancando");
                case "siguiente": return ("e-cola", "Siguiente");
            }
            if (estado != "done" && Json.Str(t, "waitReason", "").StartsWith("Te pregunta")) return ("e-toca", "Te pregunta");
            if (estado != "done" && Json.Str(t, "waitReason", "").StartsWith("Te espera:")) return ("e-toca", "Te espera");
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

        /// <summary>Pulsable con clic izquierdo: la mano del ratón y la acción.</summary>
        public static void AlPulsar(VisualElement e, Action accion)
        {
            e.AddToClassList(Pulsable);
            e.RegisterCallback<ClickEvent>(_ => accion());
        }

        /// <summary>Fila que se recorre con las flechas y se activa con Enter (foco visible por la hoja).</summary>
        public static void Navegable(VisualElement fila, Action activar)
        {
            fila.focusable = true;
            fila.tabIndex = 0;
            fila.AddToClassList(Pulsable);
            fila.RegisterCallback<KeyDownEvent>(e =>
            {
                if (e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter) { activar?.Invoke(); e.StopPropagation(); return; }
                if (e.keyCode != KeyCode.DownArrow && e.keyCode != KeyCode.UpArrow) return;
                var padre = fila.parent;
                if (padre == null) return;
                int paso = e.keyCode == KeyCode.DownArrow ? 1 : -1;
                for (int i = padre.IndexOf(fila) + paso; i >= 0 && i < padre.childCount; i += paso)
                    if (padre[i].focusable) { padre[i].Focus(); break; }
                e.StopPropagation();
            });
            if (activar != null) fila.RegisterCallback<ClickEvent>(_ => activar());
        }

        /// <summary>Elemento con su menú de clic derecho (sin filas fijas de botones).</summary>
        public static void Menu(VisualElement e, Action<GenericMenu> llenar)
        {
            e.AddToClassList(Pulsable);
            e.RegisterCallback<MouseDownEvent>(ev =>
            {
                if (ev.button != 1) return;
                var m = new GenericMenu();
                llenar(m);
                m.ShowAsContext();
                ev.StopPropagation();
            });
        }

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
            for (int i = 0; i < n; i++)
            {
                // un brillo que las recorre: cada una se aclara un poco después que la anterior
                var f = Caja("fantasma");
                int fase = i, paso = 0;
                f.schedule.Execute(() => { paso++; f.EnableInClassList("brillo", paso % (n + 2) == fase); }).Every(160);
                donde.Add(f);
            }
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

        public static string Hora(string iso) => Fecha(iso) is DateTime f ? f.ToLocalTime().ToString("HH:mm", CultureInfo.InvariantCulture) : "";

        public static string Cuenta(int n, string uno, string varios) => n == 1 ? $"1 {uno}" : $"{n} {varios}";

        /// <summary>Tokens para leer de un vistazo: «12,4 k» a partir de mil; por debajo, la cifra entera.</summary>
        public static string Tokens(double n) => n >= 1000
            ? (n / 1000).ToString("0.#", CultureInfo.InvariantCulture).Replace('.', ',') + " k"
            : Math.Round(n).ToString("0", CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// Los cuatro estados de una sección (docs/vivo-ui.md): cargando (filas fantasma), vacío, con contenido, y error (sin
    /// respuesta, código distinto de 2xx o JSON ilegible). El error lleva Reintentar; arriba, Recargar con «Actualizado ahora».
    /// </summary>
    public class NomosCarga
    {
        public const string TextoError = "No pude leer Nomos. Lo vuelvo a intentar en unos segundos.";
        public readonly VisualElement Cabecera, LineaError;
        readonly Label textoError, actualizado;
        readonly Button reintentar, recargar;
        readonly Action pedir;
        bool pedidoAMano;
        IVisualElementScheduledItem giro, apagar;

        public bool HayError => LineaError.style.display == DisplayStyle.Flex;

        public NomosCarga(Action pedir)
        {
            this.pedir = pedir;
            Cabecera = NomosUI.Fila("carga-cabecera");   // va en la fila de los segmentos, a la derecha
            actualizado = NomosUI.Texto("Actualizado ahora", "faint", "sep-8");
            actualizado.style.display = DisplayStyle.None;
            Cabecera.Add(actualizado);
            recargar = NomosUI.BotonIcono("rotate-cw", null, () => APedir(recargar), "solo-icono", "texto");
            recargar.tooltip = "Recargar";
            Cabecera.Add(recargar);

            LineaError = NomosUI.Fila("linea-error");
            LineaError.Add(NomosUI.Icono("circle-x", "i-bad"));
            textoError = NomosUI.Texto(TextoError, "aviso", "sep-8", "corta");
            textoError.AddToClassList("crece");
            LineaError.Add(textoError);
            reintentar = NomosUI.BotonIcono("rotate-cw", "Reintentar", () => { textoError.text = "Reintentando…"; APedir(reintentar); });
            LineaError.Add(reintentar);
            LineaError.style.display = DisplayStyle.None;
        }

        void APedir(Button origen)
        {
            pedidoAMano = true;
            var icono = origen.Q(className: "icono");
            float angulo = 0;
            giro?.Pause();
            giro = icono.schedule.Execute(() => { angulo += 12; icono.style.rotate = new Rotate(new Angle(angulo, AngleUnit.Degree)); }).Every(16);
            pedir();
        }

        void Parar()
        {
            giro?.Pause();
            Cabecera.Query(className: "icono").ForEach(i => i.style.rotate = new Rotate(new Angle(0, AngleUnit.Degree)));
            LineaError.Query(className: "icono").ForEach(i => i.style.rotate = new Rotate(new Angle(0, AngleUnit.Degree)));
        }

        public void Error()
        {
            Parar();
            pedidoAMano = false;
            textoError.text = TextoError;
            LineaError.style.display = DisplayStyle.Flex;
        }

        public void Bien()
        {
            Parar();
            LineaError.style.display = DisplayStyle.None;
            if (!pedidoAMano) return;
            pedidoAMano = false;
            actualizado.style.display = DisplayStyle.Flex;
            apagar?.Pause();
            apagar = actualizado.schedule.Execute(() => actualizado.style.display = DisplayStyle.None).StartingIn(2000);
        }
    }

    /// <summary>
    /// Confirmación con el estilo de Nomos (no el diálogo gris del editor) para lo que no tiene vuelta atrás: una frase con
    /// qué va a pasar, el botón de la acción y Cancelar; Esc cancela.
    /// </summary>
    public static class NomosConfirmar
    {
        public static void Pedir(VisualElement dentro, string frase, string accion, Action hacer)
        {
            if (dentro == null) { hacer(); return; }
            var velo = NomosUI.Aplicar(new VisualElement());
            velo.AddToClassList("velo");
            var tarjeta = NomosUI.Caja("confirmar");
            tarjeta.Add(NomosUI.Texto(frase, "titulo-seccion"));
            var botones = NomosUI.Fila("abajo-16");
            botones.Add(NomosUI.Caja("hueco"));
            Action cerrar = () => velo.RemoveFromHierarchy();
            var cancelar = NomosUI.Boton("Cancelar", () => cerrar());
            cancelar.AddToClassList("sep-derecha");
            botones.Add(cancelar);
            botones.Add(NomosUI.Boton(accion, () => { cerrar(); hacer(); }, principal: true));
            tarjeta.Add(botones);
            velo.Add(tarjeta);
            velo.RegisterCallback<KeyDownEvent>(e => { if (e.keyCode == KeyCode.Escape) { cerrar(); e.StopPropagation(); } }, TrickleDown.TrickleDown);
            velo.RegisterCallback<MouseDownEvent>(e => { if (e.target == velo) cerrar(); });
            dentro.Add(velo);
            cancelar.schedule.Execute(() => cancelar.Focus());
        }
    }

    /// <summary>
    /// Markdown de las respuestas de Nomos a texto enriquecido de UI Toolkit: negrita, cursiva, código en línea, listas,
    /// títulos y enlaces. Lo que no es Markdown se escapa (un «&lt;» del texto no abre una etiqueta).
    /// </summary>
    public static class NomosMarkdown
    {
        static readonly Regex Codigo = new Regex("`([^`\n]+)`");
        static readonly Regex Negrita = new Regex(@"\*\*(.+?)\*\*|__(.+?)__");
        static readonly Regex Cursiva = new Regex(@"(?<![\*\w])\*(?!\s)(.+?)(?<!\s)\*(?!\*)|(?<![_\w])_(?!\s)(.+?)(?<!\s)_(?!\w)");
        static readonly Regex Enlace = new Regex(@"\[([^\]]+)\]\((https?://[^)\s]+)\)");

        public static string ATexto(string md)
        {
            var sb = new StringBuilder();
            var lineas = (md ?? "").Replace("\r\n", "\n").Split('\n');
            for (int i = 0; i < lineas.Length; i++)
            {
                string l = lineas[i];
                var titulo = Regex.Match(l, @"^\s{0,3}#{1,6}\s+(.*)$");
                var vineta = Regex.Match(l, @"^(\s*)[-*+]\s+(.*)$");
                var numero = Regex.Match(l, @"^(\s*)(\d+)[.)]\s+(.*)$");
                if (titulo.Success) l = "<b>" + Linea(titulo.Groups[1].Value) + "</b>";
                else if (vineta.Success) l = vineta.Groups[1].Value + "•  " + Linea(vineta.Groups[2].Value);
                else if (numero.Success) l = numero.Groups[1].Value + numero.Groups[2].Value + ".  " + Linea(numero.Groups[3].Value);
                else l = Linea(l);
                sb.Append(l);
                if (i < lineas.Length - 1) sb.Append('\n');
            }
            return sb.ToString();
        }

        static string Linea(string l)
        {
            // el código primero, apartado para que nada de dentro se interprete
            var trozos = new List<string>();
            l = Codigo.Replace(l, m => { trozos.Add(m.Groups[1].Value); return "\u0001" + (trozos.Count - 1) + "\u0002"; });
            l = Escapar(l);
            l = Enlace.Replace(l, m => $"<link=\"{m.Groups[2].Value}\"><u>{m.Groups[1].Value}</u></link>");
            l = Negrita.Replace(l, m => "<b>" + (m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value) + "</b>");
            l = Cursiva.Replace(l, m => "<i>" + (m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value) + "</i>");
            // ponytail: el código en línea va en Geist normal. La etiqueta <font> de 6000.6 solo encuentra fuentes en Resources/«Fonts & Materials» (una registrada en tiempo de ejecución sale en crudo) y <mspace> monta las letras anchas; si hace falta, un FontAsset de Geist Mono en Resources
            const string abre = "", cierra = "";
            return Regex.Replace(l, "\u0001(\\d+)\u0002", m => abre + Escapar(trozos[int.Parse(m.Groups[1].Value)]) + cierra);
        }

        static string Escapar(string s) => s.Replace("<", "<noparse><</noparse>");

        /// <summary>Una etiqueta con el Markdown pintado; un clic en un enlace lo abre en el navegador.</summary>
        public static Label Etiqueta(string md)
        {
            var l = new Label(ATexto(md)) { enableRichText = true };
            // en 6000.6 el evento vive en UnityEngine.UIElements.Experimental
            l.RegisterCallback<UnityEngine.UIElements.Experimental.PointerUpLinkTagEvent>(e => { if (e.linkID.StartsWith("http")) Application.OpenURL(e.linkID); });
            l.RegisterCallback<UnityEngine.UIElements.Experimental.PointerOverLinkTagEvent>(_ => l.AddToClassList("sobre-enlace"));
            l.RegisterCallback<UnityEngine.UIElements.Experimental.PointerOutLinkTagEvent>(_ => l.RemoveFromClassList("sobre-enlace"));
            return l;
        }
    }

}
