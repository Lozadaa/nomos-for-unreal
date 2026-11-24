using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEngine.UIElements;

namespace Nomos.Live.Tests
{
    /// <summary>
    /// Con respuestas reales del servicio (Tests/Editor/Datos, LEEME.txt): una tarea directa, sus pasos, su cierre y el 409.
    /// </summary>
    public class VivoServicioTests
    {
        static string Dato(string nombre) => File.ReadAllText("Packages/com.nomos.live/Tests/Editor/Datos/" + nombre);
        static bool Hay(VisualElement e, string inicio) => e.Query<Label>().ToList().Any(l => l.text.StartsWith(inicio) && l.style.display != DisplayStyle.None);

        [SetUp]
        public void Preparar() => NomosVivo.Vaciar();

        [Test]
        public void Actividad_PasoEnCurso_GiraBajoElPedido()
        {
            new NomosTareas().Pintar(Dato("tareas-directa.json"));
            var c = new NomosConversacion(null);
            c.Pintar(Dato("mensajes-paso-ahora.json"));
            var viva = c.Raiz.Q(className: "actividad-viva");
            Assert.IsNotNull(viva, "la línea viva sale bajo el pedido");
            Assert.IsNotNull(viva.Q(className: "i-loader-circle"), "un paso «ahora» gira");
            Assert.IsTrue(Hay(viva, "Añado el Tetris 3D a la escena"));
        }

        [Test]
        public void Actividad_HechoYError_MarcaMotivoYHistorial()
        {
            new NomosTareas().Pintar(Dato("tareas-hecha.json"));
            var c = new NomosConversacion(null);
            c.Pintar(Dato("mensajes-tarea-hecha.json"));
            var viva = c.Raiz.Q(className: "actividad-viva");
            Assert.IsNotNull(viva);
            Assert.IsTrue(viva.Query<Button>().ToList().Any(b => b.Q<Label>()?.text == "4 cambios"), "«N cambios» despliega el historial");
            Assert.IsNotNull(viva.Q(className: "i-circle-check"), "lo último, la tarea terminada, lleva su marca");
            // el error del paso, en llano, dentro del historial
            Assert.AreEqual("Pongo la cámara cenital: Unity estaba cerrado",
                NomosConversacion.TextoActividad(Json.Lista(Json.De(((System.Collections.Generic.List<object>)Json.Parse(Dato("mensajes-tarea-hecha.json")))[0], "actividad"))[2]));
        }

        [Test]
        public void Tarjeta_CambiaEnSuSitio_DeEnMarchaAHecha()
        {
            var tareas = new NomosTareas();
            tareas.Pintar(Dato("tareas-directa.json"));
            string id = Json.Str(((System.Collections.Generic.List<object>)Json.Parse(Dato("tareas-directa.json")))[0], "id");
            var tarjeta = NomosBloques.Dibujar(new ContextoBloque(), Json.Parse($"{{\"tipo\":\"tarea\",\"id\":\"b\",\"taskId\":\"{id}\"}}"));
            Assert.IsTrue(tarjeta.ClassListContains("tarea-en-marcha"));
            Assert.IsTrue(Hay(tarjeta, "La lleva Nomos"), "directa: la lleva Nomos, no un worker");
            var contenido = tarjeta.Q(className: "contenido");
            int hijos = tarjeta.Query<VisualElement>().ToList().Count;

            tareas.Pintar(Dato("tareas-hecha.json"));
            BloqueTarea.Pintar(tarjeta, id);
            Assert.IsTrue(tarjeta.ClassListContains("tarea-hecha"));
            Assert.IsFalse(tarjeta.ClassListContains("tarea-en-marcha"));
            Assert.AreSame(contenido, tarjeta.Q(className: "contenido"), "no se reconstruye: el mismo elemento");
            Assert.AreEqual(hijos, tarjeta.Query<VisualElement>().ToList().Count, "ni se vacía ni se rehace");
            Assert.IsTrue(Hay(tarjeta, "Hecha"));
        }

        [Test]
        public void Tarjeta_Atascada_DiceElMotivoYLoDemasEnElTooltip()
        {
            var tareas = new NomosTareas();
            string json = Dato("tareas-directa.json").Replace("\"blockedReason\":null", "\"blockedReason\":\"disk\"").Replace("\"motivo\":null", "\"motivo\":\"No queda sitio en el disco\"");
            tareas.Pintar(json);
            string id = Json.Str(((System.Collections.Generic.List<object>)Json.Parse(json))[0], "id");
            var tarjeta = NomosBloques.Dibujar(new ContextoBloque(), Json.Parse($"{{\"tipo\":\"tarea\",\"id\":\"b\",\"taskId\":\"{id}\"}}"));
            Assert.IsTrue(tarjeta.ClassListContains("tarea-atascada"));
            Assert.IsTrue(Hay(tarjeta, "No queda sitio en el disco"));
            Assert.IsFalse(Hay(tarjeta, "Si ya está terminada"), "sin instrucciones fijas: la tarjeta enseña solo el motivo");
            StringAssert.Contains("Marcar como hecha", tarjeta.tooltip, "lo que se puede hacer va en el tooltip y en el menú");
        }

        [Test]
        public void TeEsperan_LaListaDeTareasUsaTeEspera()
        {
            var tareas = new NomosTareas();
            tareas.Pintar(Dato("tareas-directa.json").Replace("\"teEspera\":false", "\"teEspera\":true"));
            var rotulos = tareas.Raiz.Query<Label>(className: "rotulo").ToList().Select(l => l.text).ToList();
            CollectionAssert.Contains(rotulos, "Te esperan");
            CollectionAssert.DoesNotContain(rotulos, "En marcha");
            Assert.AreEqual(0, (int)Json.Num(Json.De(Json.Parse(Dato("status.json")), "teEsperan"), "total"), "el contador sale de /status");
            StringAssert.Contains("invalid_transition", Dato("hecha-409.json"));
        }

        [Test]
        public void Prueba_SeDibujaConProbarAhora()
        {
            var e = NomosBloques.Dibujar(new ContextoBloque(), Json.Parse("{\"tipo\":\"prueba\",\"id\":\"p\",\"titulo\":\"Tetris 3D listo\"}"));
            Assert.IsTrue(e.Query<Button>().ToList().Any(b => b.Q<Label>()?.text == "Probar ahora"));
        }
    }
}
