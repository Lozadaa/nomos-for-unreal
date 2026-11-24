using System.Collections.Generic;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>`texto`: un párrafo más, en Markdown.</summary>
    public class BloqueTexto : IBloque
    {
        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var e = NomosUI.Caja("md");
            e.Add(NomosMarkdown.Etiqueta(Json.Str(b, "md")));
            return e;
        }

        public bool Actualizar(VisualElement e, Dictionary<string, object> b)
        {
            e.Q<Label>().text = NomosMarkdown.ATexto(Json.Str(b, "md"));
            return true;
        }
    }
}
