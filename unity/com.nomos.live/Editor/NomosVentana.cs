using System;
using System.Globalization;
using System.Linq;
using UnityEditor;
using UnityEditor.UIElements;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// La ventana «Nomos»: fila de estado y tres secciones (Conversación, Tareas, Te esperan). UI Toolkit escrito en C#,
    /// con los estilos e iconos del editor. Refresca cada 3 s solo mientras se ve.
    /// </summary>
    public class NomosVentana : EditorWindow
    {
        const string KPosicion = "nomos.ventana.posicion", KSeccion = "nomos.ventana.seccion";
        const double Refresco = 3;
        static readonly string[] Segmentos = { "Conversación", "Tareas", "Te esperan" };

        Image punto;
        Label frase, sinNomos;
        Button iniciar, pausa;
        VisualElement cuerpo, contenido;
        internal VisualElement fichas;
        readonly ToolbarToggle[] toggles = new ToolbarToggle[3];
        NomosConversacion conversacion;
        NomosTareas tareas;
        NomosTeEsperan teEsperan;
        bool visible, pausado;
        double proximo;
        int seccion;

        [MenuItem("Window/Nomos")]
        public static NomosVentana Abrir()
        {
            if (!NomosServicio.EsEditorDePersona) return null;
            if (HasOpenInstances<NomosVentana>())
            {
                var abierta = GetWindow<NomosVentana>();
                abierta.Focus();
                return abierta;
            }
            var w = CreateInstance<NomosVentana>();
            w.titleContent = new GUIContent("Nomos");
            w.minSize = new Vector2(320, 360);
            w.position = Guardada(KPosicion, new Vector2(480, 720));
            w.Show();   // flotante; se puede acoplar arrastrando la pestaña
            return w;
        }

        /// <summary>Abre la ventana en el detalle de una tarea.</summary>
        public static void AbrirTarea(string taskId)
        {
            var w = Abrir();
            if (w == null) return;
            w.Mostrar(1);
            w.tareas.AbrirDetalle(taskId);
        }

        internal static Rect Guardada(string clave, Vector2 tam)
        {
            var partes = EditorPrefs.GetString(clave, "").Split(';');
            if (partes.Length == 4)
            {
                var n = Array.ConvertAll(partes, p => float.TryParse(p, NumberStyles.Float, CultureInfo.InvariantCulture, out var f) ? f : -1);
                if (n[2] > 100 && n[3] > 100) return new Rect(n[0], n[1], n[2], n[3]);
            }
            var pantalla = EditorGUIUtility.GetMainWindowPosition();
            return new Rect(pantalla.center.x - tam.x / 2, pantalla.center.y - tam.y / 2, tam.x, tam.y);
        }

        internal static void Guardar(string clave, Rect r) =>
            EditorPrefs.SetString(clave, string.Join(";", new[] { r.x, r.y, r.width, r.height }.Select(f => f.ToString(CultureInfo.InvariantCulture))));

        void OnEnable()
        {
            NomosServicio.Cambio += PintarEstado;
            NomosVivo.Cambio += PintarFichas;
            EditorApplication.update += Tick;
        }

        void OnDisable()
        {
            NomosServicio.Cambio -= PintarEstado;
            NomosVivo.Cambio -= PintarFichas;
            EditorApplication.update -= Tick;
            if (!docked) Guardar(KPosicion, position);
        }

        void OnBecameVisible() { visible = true; proximo = 0; }
        void OnBecameInvisible() => visible = false;

        void CreateGUI()
        {
            var raiz = rootVisualElement;
            raiz.style.flexGrow = 1;

            var fila = new VisualElement();
            fila.style.flexDirection = FlexDirection.Row;
            fila.style.alignItems = Align.Center;
            fila.style.paddingLeft = fila.style.paddingRight = 6;
            fila.style.paddingTop = fila.style.paddingBottom = 4;
            fila.style.flexWrap = Wrap.Wrap;
            punto = NomosIconos.Imagen(null, 16);
            frase = new Label();
            frase.style.marginLeft = 4;
            frase.style.marginRight = 8;
            iniciar = new Button(NomosServicio.Iniciar) { text = "Iniciar", tooltip = "Arranca el servicio de Nomos de este proyecto" };
            pausa = new Button(CambiarPausa);
            fichas = new VisualElement();
            fichas.style.flexDirection = FlexDirection.Row;
            fichas.style.flexWrap = Wrap.Wrap;
            fichas.style.flexGrow = 1;
            fichas.style.marginLeft = 6;
            fila.Add(punto); fila.Add(frase); fila.Add(iniciar); fila.Add(pausa); fila.Add(fichas);
            raiz.Add(fila);

            sinNomos = new Label("Este proyecto no tiene Nomos. Desde el repo de Nomos: `nomos embed <juego>`");
            sinNomos.style.whiteSpace = WhiteSpace.Normal;
            sinNomos.style.marginLeft = sinNomos.style.marginRight = 8;
            sinNomos.style.marginTop = 12;
            raiz.Add(sinNomos);

            cuerpo = new VisualElement();
            cuerpo.style.flexGrow = 1;
            var barra = new Toolbar();
            for (int i = 0; i < Segmentos.Length; i++)
            {
                int indice = i;
                toggles[i] = new ToolbarToggle { text = Segmentos[i] };
                toggles[i].style.flexGrow = 1;
                toggles[i].RegisterValueChangedCallback(e => { if (e.newValue) Mostrar(indice); else if (seccion == indice) toggles[indice].SetValueWithoutNotify(true); });
                barra.Add(toggles[i]);
            }
            cuerpo.Add(barra);
            contenido = new VisualElement();
            contenido.style.flexGrow = 1;
            cuerpo.Add(contenido);
            raiz.Add(cuerpo);

            conversacion = new NomosConversacion(AbrirDetalleDeTarea);
            tareas = new NomosTareas();
            teEsperan = new NomosTeEsperan();
            teEsperan.CuentaCambio += PintarContador;

            Mostrar(Mathf.Clamp(EditorPrefs.GetInt(KSeccion, 0), 0, 2));
            PintarFichas();
            NomosServicio.Comprobar();
        }

        void AbrirDetalleDeTarea(string taskId)
        {
            Mostrar(1);
            tareas.AbrirDetalle(taskId);
        }

        void Mostrar(int indice)
        {
            seccion = indice;
            EditorPrefs.SetInt(KSeccion, indice);
            for (int i = 0; i < toggles.Length; i++) toggles[i]?.SetValueWithoutNotify(i == indice);
            contenido?.Clear();
            contenido?.Add(indice == 0 ? conversacion.Raiz : indice == 1 ? tareas.Raiz : teEsperan.Raiz);
            proximo = 0;
        }

        void PintarContador(int n) => toggles[2].text = n > 0 ? $"Te esperan ({n})" : "Te esperan";

        internal void PintarEstado()
        {
            if (frase == null) return;
            var e = NomosServicio.Estado;
            bool hay = e != NomosEstado.SinNomos;
            sinNomos.style.display = hay ? DisplayStyle.None : DisplayStyle.Flex;
            cuerpo.style.display = hay ? DisplayStyle.Flex : DisplayStyle.None;
            punto.image = NomosIconos.Estado(e);
            frase.text = e == NomosEstado.SinNomos ? "" : FraseConAgentes();
            iniciar.style.display = e == NomosEstado.Parado ? DisplayStyle.Flex : DisplayStyle.None;
            pausa.style.display = e == NomosEstado.Listo ? DisplayStyle.Flex : DisplayStyle.None;
            pausa.text = pausado ? "Seguir" : "Parar";
            pausa.tooltip = pausado ? "El director vuelve a repartir trabajo" : "El director deja de repartir trabajo nuevo";
        }

        string FraseConAgentes()
        {
            int n = NomosVivo.Agentes.Count;
            return NomosServicio.Estado == NomosEstado.Listo && n > 0 ? $"Listo · {n} {(n == 1 ? "agente" : "agentes")}" : NomosServicio.Frase;
        }

        /// <summary>Una ficha por agente en marcha: punto de su color, nombre y rol, y «en &lt;escena&gt;» si toca otra.</summary>
        void PintarFichas()
        {
            if (fichas == null) return;
            fichas.Clear();
            foreach (var a in NomosVivo.Agentes.Values)
            {
                var ficha = NomosUI.Fila();
                ficha.style.marginRight = 8;
                ficha.Add(NomosIconos.Imagen(NomosIconos.Punto(), 10, a.color));
                var texto = new Label(NomosVivo.TextoFicha(a));
                texto.style.marginLeft = 2;
                ficha.Add(texto);
                ficha.tooltip = NomosVivo.Tooltip(a);
                var agente = a;
                ficha.RegisterCallback<ClickEvent>(_ => NomosVivo.Enfocar(agente));
                NomosUI.Menu(ficha, m => NomosVivo.Menu(agente, m));
                fichas.Add(ficha);
            }
            PintarEstado();
        }

        void CambiarPausa() =>
            NomosServicio.Post(pausado ? "/director/resume" : "/director/pause", new System.Collections.Generic.Dictionary<string, object>(), (ok, texto) =>
            {
                if (ok) LeerPausa(texto);
            });

        void LeerPausa(string texto)
        {
            try { pausado = Json.Bool(Json.Parse(texto), "paused"); } catch (FormatException) { }
            PintarEstado();
        }

        void Tick()
        {
            if (!visible || EditorApplication.timeSinceStartup < proximo || contenido == null) return;
            proximo = EditorApplication.timeSinceStartup + Refresco;
            // ponytail: sondeo de 3 s desde C# (cero tokens); si se nota lento, una petición larga sobre /events como la de los toques
            if (NomosServicio.Estado != NomosEstado.Listo) return;
            NomosServicio.Get("/status", (ok, texto) => { if (ok) LeerPausa(texto); });
            teEsperan.Refrescar();   // también es el contador de su segmento
            if (seccion == 0) conversacion.Refrescar();
            else if (seccion == 1) tareas.Refrescar();
        }
    }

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

        public static Texture2D Estado(NomosEstado e)
        {
            bool oscuro = EditorGUIUtility.isProSkin;
            switch (e)
            {
                case NomosEstado.Listo: return Buscar(oscuro ? "d_greenLight" : "greenLight", "greenLight");
                case NomosEstado.Arrancando: return Buscar(oscuro ? "d_orangeLight" : "orangeLight", "orangeLight");
                default: return Buscar(oscuro ? "d_redLight" : "redLight", "redLight");
            }
        }

        /// <summary>Flecha del editor (apunta a la derecha); el cursor la gira y la tiñe.</summary>
        public static Texture2D Flecha() => Buscar(EditorGUIUtility.isProSkin ? "d_PlayButton" : "PlayButton", "PlayButton");

        /// <summary>Un punto claro del editor que se tiñe con el color del agente.</summary>
        public static Texture2D Punto() => Buscar("sv_icon_dot0_pix16_gizmo", "d_winbtn_mac_inact", "winbtn_mac_inact");

        public static Image Imagen(Texture2D t, float tam, Color? tinte = null)
        {
            var img = new Image { image = t, scaleMode = ScaleMode.ScaleToFit };
            img.style.width = img.style.height = tam;
            img.style.flexShrink = 0;
            if (tinte.HasValue) img.tintColor = tinte.Value;
            return img;
        }
    }

    /// <summary>Piezas de interfaz que comparten las secciones.</summary>
    public static class NomosUI
    {
        public static Label Texto(string texto, bool negrita = false, bool tenue = false)
        {
            var l = new Label(texto);
            l.style.whiteSpace = WhiteSpace.Normal;
            if (negrita) l.style.unityFontStyleAndWeight = FontStyle.Bold;
            if (tenue) l.style.opacity = 0.7f;
            return l;
        }

        public static VisualElement Fila()
        {
            var f = new VisualElement();
            f.style.flexDirection = FlexDirection.Row;
            f.style.alignItems = Align.Center;
            return f;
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

        /// <summary>Caja de una línea que envía con Enter y se quita con Esc.</summary>
        public static TextField Caja(string marcador, Action<string> enviar, Action cancelar = null)
        {
            var campo = new TextField();
            campo.textEdition.placeholder = marcador;
            campo.RegisterCallback<KeyDownEvent>(e =>
            {
                if (e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter)
                {
                    var t = campo.value?.Trim();
                    if (!string.IsNullOrEmpty(t)) enviar(t);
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

        public static string Hace(DateTime cuando, DateTime ahora)
        {
            var d = ahora - cuando;
            if (d.TotalMinutes < 1) return "ahora";
            if (d.TotalHours < 1) return $"hace {(int)d.TotalMinutes} min";
            if (d.TotalDays < 1) return $"hace {(int)d.TotalHours} h";
            return $"hace {(int)d.TotalDays} d";
        }

        public static DateTime? Fecha(string iso) =>
            DateTime.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var f) ? f : (DateTime?)null;
    }
}
