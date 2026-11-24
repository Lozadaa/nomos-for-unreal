using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace Nomos.Live
{
    /// <summary>Un valor del objeto que se puede leer y escribir: número o color, y el objeto que se registra en Undo.</summary>
    public class Parametro
    {
        public bool EsColor;
        public Func<float> Leer;
        public Action<float> Escribir;
        public Func<Color> LeerColor;
        public Action<Color> EscribirColor;
        public UnityEngine.Object Destino;
    }

    /// <summary>
    /// Lo que mueve un bloque `ajuste` (docs/vivo-componentes.md): el catálogo de `service/src/vivo/bloques.ts`
    /// (PARAMETROS_AJUSTE) como tabla componente → lectura y escritura, y `prop:&lt;Componente&gt;.&lt;ruta&gt;` con
    /// SerializedObject (Float, Integer o Color).
    /// </summary>
    public static class NomosParametros
    {
        class Numero
        {
            public Type Tipo; public Func<Component, float> Leer; public Action<Component, float> Escribir;
            public Numero(Type tipo, Func<Component, float> leer, Action<Component, float> escribir) { Tipo = tipo; Leer = leer; Escribir = escribir; }
        }

        static Vector3 Con(Vector3 v, int eje, float x) { v[eje] = x; return v; }

        static readonly Dictionary<string, Numero> numeros = new Dictionary<string, Numero>
        {
            { "camara.campo", new Numero(typeof(Camera), c => ((Camera)c).fieldOfView, (c, v) => ((Camera)c).fieldOfView = v) },
            { "camara.tamano", new Numero(typeof(Camera), c => ((Camera)c).orthographicSize, (c, v) => ((Camera)c).orthographicSize = v) },
            { "luz.intensidad", new Numero(typeof(Light), c => ((Light)c).intensity, (c, v) => ((Light)c).intensity = v) },
            { "luz.alcance", new Numero(typeof(Light), c => ((Light)c).range, (c, v) => ((Light)c).range = v) },
            { "posicion.x", new Numero(typeof(Transform), c => ((Transform)c).localPosition.x, (c, v) => ((Transform)c).localPosition = Con(((Transform)c).localPosition, 0, v)) },
            { "posicion.y", new Numero(typeof(Transform), c => ((Transform)c).localPosition.y, (c, v) => ((Transform)c).localPosition = Con(((Transform)c).localPosition, 1, v)) },
            { "posicion.z", new Numero(typeof(Transform), c => ((Transform)c).localPosition.z, (c, v) => ((Transform)c).localPosition = Con(((Transform)c).localPosition, 2, v)) },
            { "rotacion.y", new Numero(typeof(Transform), c => ((Transform)c).localEulerAngles.y, (c, v) => ((Transform)c).localEulerAngles = Con(((Transform)c).localEulerAngles, 1, v)) },
            { "escala", new Numero(typeof(Transform), c => ((Transform)c).localScale.x, (c, v) => ((Transform)c).localScale = Vector3.one * v) },
            { "audio.volumen", new Numero(typeof(AudioSource), c => ((AudioSource)c).volume, (c, v) => ((AudioSource)c).volume = v) },
        };

        public static bool Resolver(GameObject go, string parametro, out Parametro p) => Resolver(go, parametro, out p, out _);

        /// <summary>false con el motivo en llano si falta el componente o la propiedad no es Float, Integer ni Color.</summary>
        public static bool Resolver(GameObject go, string parametro, out Parametro p, out string motivo)
        {
            p = null;
            motivo = null;
            if (go == null) { motivo = "No encuentro el objeto"; return false; }
            parametro = parametro ?? "";
            if (numeros.TryGetValue(parametro, out var n))
            {
                var c = go.GetComponent(n.Tipo);
                if (c == null) { motivo = $"{go.name} no tiene {n.Tipo.Name}"; return false; }
                p = new Parametro { Leer = () => n.Leer(c), Escribir = v => n.Escribir(c, v), Destino = c };
                return true;
            }
            if (parametro == "luz.color")
            {
                var luz = go.GetComponent<Light>();
                if (luz == null) { motivo = $"{go.name} no tiene Light"; return false; }
                p = new Parametro { EsColor = true, LeerColor = () => luz.color, EscribirColor = v => luz.color = v, Destino = luz };
                return true;
            }
            if (parametro == "material.color")
            {
                var material = go.GetComponent<Renderer>()?.sharedMaterial;
                if (material == null) { motivo = $"{go.name} no tiene material"; return false; }
                p = new Parametro { EsColor = true, LeerColor = () => material.color, EscribirColor = v => material.color = v, Destino = material };
                return true;
            }
            if (parametro.StartsWith("prop:") && parametro.IndexOf('.') > 5) return Propiedad(go, parametro.Substring(5), out p, out motivo);
            motivo = $"No sé ajustar «{parametro}»";
            return false;
        }

        /// <summary>`Componente.ruta`: el campo serializado de un script; ApplyModifiedProperties ya registra Undo.</summary>
        static bool Propiedad(GameObject go, string resto, out Parametro p, out string motivo)
        {
            p = null;
            motivo = null;
            int punto = resto.IndexOf('.');
            string tipo = resto.Substring(0, punto), ruta = resto.Substring(punto + 1);
            var c = go.GetComponents<Component>().FirstOrDefault(x => x != null && x.GetType().Name == tipo);
            if (c == null) { motivo = $"{go.name} no tiene {tipo}"; return false; }
            var so = new SerializedObject(c);
            // los componentes de Unity guardan «characterSize» como «m_CharacterSize»: si no está tal cual, se prueba así
            var sp = so.FindProperty(ruta) ?? so.FindProperty("m_" + char.ToUpperInvariant(ruta[0]) + ruta.Substring(1));
            string nombre = ObjectNames.NicifyVariableName(ruta.Split('.').Last());
            if (sp == null) { motivo = $"{tipo} no tiene {nombre}"; return false; }
            switch (sp.propertyType)
            {
                case SerializedPropertyType.Float:
                    p = new Parametro { Leer = () => { so.Update(); return sp.floatValue; }, Escribir = v => { sp.floatValue = v; so.ApplyModifiedProperties(); }, Destino = c };
                    return true;
                case SerializedPropertyType.Integer:
                    p = new Parametro { Leer = () => { so.Update(); return sp.intValue; }, Escribir = v => { sp.intValue = Mathf.RoundToInt(v); so.ApplyModifiedProperties(); }, Destino = c };
                    return true;
                case SerializedPropertyType.Color:
                    p = new Parametro { EsColor = true, LeerColor = () => { so.Update(); return sp.colorValue; }, EscribirColor = v => { sp.colorValue = v; so.ApplyModifiedProperties(); }, Destino = c };
                    return true;
                default:
                    motivo = $"{nombre} no es un número";
                    return false;
            }
        }
    }
}
