using System.Collections.Generic;
using UnityEditor;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// `prueba`: algo jugable listo. «Probar ahora» selecciona `rutaObjeto` (si lo hay) y entra en Play; el bloque pasa por
    /// Iniciando → En Play (con «Salir») → Terminada, siguiendo `playModeStateChanged`. No pide nada al servicio.
    /// </summary>
    public class BloquePrueba : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat", "bloque-prueba-caja");
            var arriba = NomosUI.Fila();
            arriba.Add(NomosUI.Icono("play", "i-ok"));
            arriba.Add(NomosUI.Texto(Json.Str(b, "titulo"), "semi", "sep-8"));
            caja.Add(arriba);
            string objetivo = Json.Str(b, "objetivo"), ruta = Json.Str(b, "rutaObjeto");
            if (objetivo.Length > 0) caja.Add(NomosUI.Texto(objetivo, "dim", "apoyo", "abajo-4"));
            var estado = NomosUI.Texto("", "faint", "abajo-8", "estado-prueba");
            var fila = NomosUI.Fila("abajo-12");
            var probar = NomosUI.BotonIcono("play", "Probar ahora", null, "principal");
            var salir = NomosUI.BotonIcono("square", "Salir", () => EditorApplication.isPlaying = false);
            probar.AddToClassList("sep-derecha");
            fila.Add(probar);
            fila.Add(salir);
            caja.Add(fila);
            caja.Add(estado);

            void Pintar(string que)
            {
                bool jugando = que == "En Play";
                probar.style.display = jugando || que == "Iniciando…" ? DisplayStyle.None : DisplayStyle.Flex;
                salir.style.display = jugando ? DisplayStyle.Flex : DisplayStyle.None;
                probar.Q<Label>().text = que == "Terminada" ? "Probar otra vez" : "Probar ahora";
                estado.text = que;
                estado.style.display = string.IsNullOrEmpty(que) ? DisplayStyle.None : DisplayStyle.Flex;
            }

            probar.clicked += () =>
            {
                if (ruta.Length > 0 && NomosVivo.Buscar(ruta.StartsWith("/") ? ruta : "/" + ruta) is UnityEngine.GameObject go) Selection.activeGameObject = go;
                Pintar("Iniciando…");
                EditorApplication.isPlaying = true;
            };
            void Cambio(PlayModeStateChange c)
            {
                if (c == PlayModeStateChange.EnteredPlayMode) Pintar("En Play");
                else if (c == PlayModeStateChange.EnteredEditMode && estado.text.Length > 0) Pintar("Terminada");
            }
            caja.RegisterCallback<AttachToPanelEvent>(_ => EditorApplication.playModeStateChanged += Cambio);
            caja.RegisterCallback<DetachFromPanelEvent>(_ => EditorApplication.playModeStateChanged -= Cambio);
            Pintar(EditorApplication.isPlaying ? "En Play" : "");
            return caja;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
