using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live
{
    /// <summary>
    /// `asset`: un asset de la Asset Store que Nomos propone. Nomos no entra a la tienda: el clic lo da la persona.
    /// `package` en la columna del control, nombre y autor, el motivo debajo. Sin descargar: «Abrir en la tienda» (su
    /// navegador). Descargado y sin importar: «Importar», que abre la ventana de importación de Unity con ese paquete.
    /// Importado: se pliega a «Ya está en el proyecto». Clic derecho: «Abrir Package Manager».
    /// </summary>
    public class BloqueAsset : IBloque
    {
        public const string Tienda = "Abrir en la tienda", Importar = "Importar", YaEsta = "Ya está en el proyecto";

        public VisualElement Crear(ContextoBloque ctx, Dictionary<string, object> b)
        {
            var caja = NomosUI.Caja("tarjeta", "tarjeta-chat");
            Pintar(caja, b);
            NomosUI.Menu(caja, m =>
            {
                string url = Json.Str(b, "url");
                m.AddItem(new GUIContent("Abrir Package Manager"), false, () => UnityEditor.PackageManager.UI.Window.Open(""));
                if (url.Length > 0) m.AddItem(new GUIContent(Tienda), false, () => Application.OpenURL(url));
            });
            return caja;
        }

        /// <summary>El servicio trae `descargado` e `importado` al día: se repinta en su sitio.</summary>
        public bool Actualizar(VisualElement e, Dictionary<string, object> b) { Pintar(e, b); return true; }

        static void Pintar(VisualElement caja, Dictionary<string, object> b)
        {
            caja.Clear();
            string nombre = Json.Str(b, "nombre"), autor = Json.Str(b, "autor"), url = Json.Str(b, "url"), ruta = Json.Str(b, "ruta");
            bool importado = Json.Bool(b, "importado"), descargado = Json.Bool(b, "descargado") && ruta.Length > 0;
            var fila = NomosUI.Fila("fila-opcion");
            var control = NomosUI.Caja("col-control");
            control.Add(NomosUI.Icono("package"));
            var textos = NomosUI.Caja("col-texto");
            var cabeza = NomosUI.Fila("cabeza-opcion");
            cabeza.Add(NomosUI.Texto(nombre, "t-etiqueta"));
            if (autor.Length > 0) cabeza.Add(NomosUI.Texto(autor, "faint", "sep-8"));
            textos.Add(cabeza);
            if (!importado) textos.Add(NomosUI.Texto(Json.Str(b, "motivo"), "t-detalle", "detalle-opcion"));
            fila.Add(control);
            fila.Add(textos);
            caja.Add(fila);
            if (importado)
            {
                var hecha = NomosUI.Fila("abajo-8", "contestada");
                hecha.Add(NomosUI.Icono("circle-check", "i-ok"));
                hecha.Add(NomosUI.Texto(YaEsta, "sep-8"));
                caja.Add(hecha);
                return;
            }
            var pie = NomosUI.Fila("abajo-12");
            pie.Add(NomosUI.Caja("hueco"));
            Button boton;
            if (descargado)
            {
                boton = NomosUI.Boton(Importar, () => AssetDatabase.ImportPackage(ruta, true), principal: true);
                boton.tooltip = "Ya lo tienes descargado: abre la ventana de importación de Unity con lo que trae";
            }
            else
            {
                boton = NomosUI.BotonIcono("external-link", Tienda, () => Application.OpenURL(url), "principal");
                boton.tooltip = "Abre su ficha en tu navegador; descargarlo o comprarlo lo decides tú";
            }
            pie.Add(boton);
            caja.Add(pie);
        }
    }
}
