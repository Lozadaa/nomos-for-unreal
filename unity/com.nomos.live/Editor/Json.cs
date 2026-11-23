using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Nomos.Live
{
    /// <summary>
    /// JSON mínimo: objetos a Dictionary&lt;string, object&gt;, listas a List&lt;object&gt;, números a double.
    /// JsonUtility no lee árboles libres y el paquete no puede contar con Newtonsoft en un proyecto vacío.
    /// </summary>
    public static class Json
    {
        /// <summary>Lanza FormatException si el texto no es JSON.</summary>
        public static object Parse(string texto)
        {
            if (texto == null) throw new FormatException("vacío");
            int i = 0;
            var valor = Valor(texto, ref i);
            Espacios(texto, ref i);
            if (i != texto.Length) throw new FormatException("sobra texto en " + i);
            return valor;
        }

        public static string Write(object valor)
        {
            var sb = new StringBuilder();
            Escribe(sb, valor);
            return sb.ToString();
        }

        // ---- lectura cómoda de árboles ya leídos ----
        public static Dictionary<string, object> Obj(object o) => o as Dictionary<string, object>;
        public static List<object> Lista(object o) => o as List<object> ?? new List<object>();
        public static object De(object o, string clave) => Obj(o) != null && Obj(o).TryGetValue(clave, out var v) ? v : null;
        public static string Str(object o, string clave, string def = "") => De(o, clave) is string s ? s : def;
        public static double Num(object o, string clave, double def = 0) => De(o, clave) is double d ? d : def;
        public static bool Bool(object o, string clave) => De(o, clave) is bool b && b;

        static void Espacios(string s, ref int i)
        {
            while (i < s.Length && char.IsWhiteSpace(s[i])) i++;
        }

        static object Valor(string s, ref int i)
        {
            Espacios(s, ref i);
            if (i >= s.Length) throw new FormatException("fin inesperado");
            char c = s[i];
            if (c == '{') return Objeto(s, ref i);
            if (c == '[') return Arreglo(s, ref i);
            if (c == '"') return Cadena(s, ref i);
            if (Literal(s, ref i, "true")) return true;
            if (Literal(s, ref i, "false")) return false;
            if (Literal(s, ref i, "null")) return null;
            return Numero(s, ref i);
        }

        static bool Literal(string s, ref int i, string palabra)
        {
            if (string.CompareOrdinal(s, i, palabra, 0, palabra.Length) != 0) return false;
            i += palabra.Length;
            return true;
        }

        static Dictionary<string, object> Objeto(string s, ref int i)
        {
            var d = new Dictionary<string, object>();
            i++;
            Espacios(s, ref i);
            if (i < s.Length && s[i] == '}') { i++; return d; }
            while (true)
            {
                Espacios(s, ref i);
                if (i >= s.Length || s[i] != '"') throw new FormatException("clave esperada en " + i);
                var clave = Cadena(s, ref i);
                Espacios(s, ref i);
                if (i >= s.Length || s[i] != ':') throw new FormatException("':' esperado en " + i);
                i++;
                d[clave] = Valor(s, ref i);
                Espacios(s, ref i);
                if (i >= s.Length) throw new FormatException("objeto sin cerrar");
                if (s[i] == ',') { i++; continue; }
                if (s[i] == '}') { i++; return d; }
                throw new FormatException("',' o '}' esperado en " + i);
            }
        }

        static List<object> Arreglo(string s, ref int i)
        {
            var l = new List<object>();
            i++;
            Espacios(s, ref i);
            if (i < s.Length && s[i] == ']') { i++; return l; }
            while (true)
            {
                l.Add(Valor(s, ref i));
                Espacios(s, ref i);
                if (i >= s.Length) throw new FormatException("lista sin cerrar");
                if (s[i] == ',') { i++; continue; }
                if (s[i] == ']') { i++; return l; }
                throw new FormatException("',' o ']' esperado en " + i);
            }
        }

        static string Cadena(string s, ref int i)
        {
            var sb = new StringBuilder();
            i++;
            while (i < s.Length)
            {
                char c = s[i++];
                if (c == '"') return sb.ToString();
                if (c != '\\') { sb.Append(c); continue; }
                if (i >= s.Length) break;
                char e = s[i++];
                switch (e)
                {
                    case 'n': sb.Append('\n'); break;
                    case 't': sb.Append('\t'); break;
                    case 'r': sb.Append('\r'); break;
                    case 'b': sb.Append('\b'); break;
                    case 'f': sb.Append('\f'); break;
                    case 'u':
                        if (i + 4 > s.Length) throw new FormatException("\\u corto");
                        sb.Append((char)int.Parse(s.Substring(i, 4), NumberStyles.HexNumber));
                        i += 4;
                        break;
                    default: sb.Append(e); break;
                }
            }
            throw new FormatException("cadena sin cerrar");
        }

        static double Numero(string s, ref int i)
        {
            int inicio = i;
            while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0) i++;
            if (i == inicio) throw new FormatException("valor inesperado en " + i);
            return double.Parse(s.Substring(inicio, i - inicio), NumberStyles.Float, CultureInfo.InvariantCulture);
        }

        static void Escribe(StringBuilder sb, object v)
        {
            switch (v)
            {
                case null: sb.Append("null"); break;
                case string s: Comillas(sb, s); break;
                case bool b: sb.Append(b ? "true" : "false"); break;
                case double d: sb.Append(d.ToString("R", CultureInfo.InvariantCulture)); break;
                case float f: sb.Append(((double)f).ToString("R", CultureInfo.InvariantCulture)); break;
                case int n: sb.Append(n.ToString(CultureInfo.InvariantCulture)); break;
                case long n: sb.Append(n.ToString(CultureInfo.InvariantCulture)); break;
                case IDictionary d:
                    sb.Append('{');
                    bool primero = true;
                    foreach (DictionaryEntry e in d)
                    {
                        if (!primero) sb.Append(',');
                        primero = false;
                        Comillas(sb, e.Key.ToString());
                        sb.Append(':');
                        Escribe(sb, e.Value);
                    }
                    sb.Append('}');
                    break;
                case IEnumerable l:
                    sb.Append('[');
                    bool p = true;
                    foreach (var x in l)
                    {
                        if (!p) sb.Append(',');
                        p = false;
                        Escribe(sb, x);
                    }
                    sb.Append(']');
                    break;
                default: Comillas(sb, v.ToString()); break;
            }
        }

        static void Comillas(StringBuilder sb, string s)
        {
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
        }
    }
}
