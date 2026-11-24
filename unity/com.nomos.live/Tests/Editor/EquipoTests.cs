using System;
using System.Linq;
using NUnit.Framework;
using UnityEngine.UIElements;

namespace Nomos.Live.Tests
{
    public class EquipoTests
    {
        static readonly DateTime Ahora = new DateTime(2026, 11, 23, 12, 0, 0, DateTimeKind.Utc);

        internal const string Equipo = @"{""github"":false,
            ""me"":{""id"":""yo"",""name"":""Richard"",""frente"":""gameplay"",""estado"":""trabajando"",""haciendo"":[
                {""taskId"":""t1"",""titulo"":""Bajar la cámara"",""ahora"":""implementando""},
                {""taskId"":""t2"",""titulo"":""Luz del ring"",""ahora"":""revisando""}],""pausado"":false},
            ""peers"":[
                {""id"":""a"",""name"":""Ana"",""frente"":""arte"",""updatedAt"":""2026-11-23T10:00:00Z"",""latido"":""2026-11-23T10:00:00Z"",""estado"":""ausente"",""haciendo"":[],
                 ""tasks"":[],""leases"":[],""decisions"":[],""build"":null,""requests"":[],""present"":false},
                {""id"":""g"",""name"":""German"",""frente"":""ui"",""updatedAt"":""2026-11-23T11:56:00Z"",""latido"":""2026-11-23T11:56:00Z"",""estado"":""conectado"",""haciendo"":[],
                 ""tasks"":[],""leases"":[{""path"":""Assets/Escenas/L_Mapa.unity"",""taskId"":""x"",""until"":"""",""at"":""""}],""decisions"":[],
                 ""build"":{""commit"":""abcdef123456"",""at"":""2026-11-23T09:00:00Z""},""requests"":[],""present"":true}]}";
        const string Mias = @"[{""path"":""Assets/Escenas/L_Mapa.unity"",""taskId"":""t1"",""runId"":""r1""}]";

        [Test]
        public void Equipo_TresPersonas_EnOrdenConSuPunto()
        {
            var filas = NomosEquipo.Filas(Equipo, Mias, Ahora);
            CollectionAssert.AreEqual(new[] { "Richard", "German", "Ana" }, filas.Select(f => f.nombre).ToArray());
            CollectionAssert.AreEqual(new[] { "trabajando", "conectado", "ausente" }, filas.Select(f => f.estado).ToArray());
            Assert.AreEqual("hace 4 min", filas[1].senal);
            Assert.AreEqual("hace 2 h", filas[2].senal);

            var cabecera = new VisualElement();
            var lista = new VisualElement();
            NomosEquipo.Pintar(cabecera, lista, Equipo, Mias, Ahora);
            CollectionAssert.AreEqual(new[] { "punto-trabajando", "punto-conectado", "punto-ausente" },
                lista.Query(className: "punto").ToList().Select(i => i.name).ToArray());
            Assert.IsTrue(cabecera.Query<Label>().ToList().Any(l => l.text == "3 en el equipo · 2 conectados"));
        }

        [Test]
        public void Equipo_DosEnMarcha_LaPrimeraYYUnoMas()
        {
            var yo = NomosEquipo.Filas(Equipo, Mias, Ahora)[0];
            Assert.AreEqual("Bajar la cámara · implementando y 1 más", yo.LineaHaciendo);
            Assert.AreEqual("Sin nada en marcha", NomosEquipo.Filas(Equipo, Mias, Ahora)[2].LineaHaciendo);
        }

        [Test]
        public void Equipo_ReservaCompartida_AvisoDeChoque()
        {
            var filas = NomosEquipo.Filas(Equipo, Mias, Ahora);
            Assert.AreEqual("también reserva L_Mapa.unity", filas[1].choque);
            Assert.IsNull(filas[2].choque);
        }

        [Test]
        public void Equipo_Apagado_DiceComoEncenderlo()
        {
            Assert.IsNull(NomosEquipo.Filas(@"{""github"":false,""me"":null,""peers"":[]}", "[]", Ahora));
            var cabecera = new VisualElement();
            var lista = new VisualElement();
            NomosEquipo.Pintar(cabecera, lista, @"{""github"":false,""me"":null,""peers"":[]}", "[]", Ahora);
            Assert.IsTrue(lista.Query<Label>().ToList().Any(l => l.text == NomosEquipo.Apagado));
        }

        [Test]
        public void Equipo_Reglas_AlFinalYSinReglasNoSeDibujan()
        {
            var lista = new VisualElement();
            NomosEquipo.Pintar(new VisualElement(), lista, Equipo, Mias, Ahora,
                @"{""activas"":[{""id"":""r1"",""texto"":""Los textos del pie, más pequeños"",""veces"":2,""cita"":""más pequeño""}],""propuestas"":[]}");
            Assert.AreEqual("Reglas", lista.Query<Label>(className: "rotulo").ToList().Last().text);
            var fila = lista.Q("regla-r1");
            Assert.AreSame(fila, lista.Children().Last(), "la sección va al final");
            StringAssert.Contains("«más pequeño»", fila.tooltip);

            var vacia = new VisualElement();
            NomosEquipo.Pintar(new VisualElement(), vacia, Equipo, Mias, Ahora, @"{""activas"":[],""propuestas"":[]}");
            Assert.IsFalse(vacia.Query<Label>().ToList().Any(l => l.text == "Reglas"));
        }
    }
}
