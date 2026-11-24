using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`codigo`: Geist Mono sobre s2, con copiar; con `ruta`, un clic abre el archivo en el editor de código en esa línea.</summary>
    public class BloqueCodigo : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var caja = NomosUI.Caja("codigo-caja");
            string texto = Json.Str(b, "texto"), ruta = Json.Str(b, "ruta");
            int linea = (int)Json.Num(b, "linea", 1);
            var cabecera = NomosUI.Fila();
            if (ruta.Length > 0)
            {
                var abrir = NomosUI.BotonIcono("file", ruta + (linea > 1 ? ":" + linea : ""), () =>
                    UnityEditorInternal.InternalEditorUtility.OpenFileAtLineExternal(Path.Combine(NomosServicio.Raiz, ruta), linea), "texto");
                abrir.Q<Label>()?.AddToClassList("mono");
                abrir.tooltip = "Abrir en el editor de código";
                cabecera.Add(abrir);
            }
            else cabecera.Add(NomosUI.Texto(Json.Str(b, "lenguaje"), "faint"));
            cabecera.Add(NomosUI.Caja("hueco"));
            string copiar = texto.Length > 0 ? texto : ruta;
            cabecera.Add(NomosUI.BotonIcono("file", "Copiar", () => EditorGUIUtility.systemCopyBuffer = copiar, "texto"));
            caja.Add(cabecera);
            if (texto.Length > 0) caja.Add(NomosUI.Texto(texto, "mono", "codigo-texto"));
            return caja;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b) => false;
    }
}
