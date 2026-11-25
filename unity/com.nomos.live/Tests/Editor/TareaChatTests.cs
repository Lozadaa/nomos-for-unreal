using System.Linq;
using NUnit.Framework;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live.Tests
{
    /// <summary>Cada tarea es un chat (docs/plan-tarea-chat.md): Empezar y Parar, su conversación con la línea viva, y la presencia.</summary>
    public class TareaChatTests
    {
        const string Lista = "[" +
            "{\"id\":\"cola\",\"title\":\"Personaje que corre\",\"state\":\"pendiente\",\"directa\":1,\"turno\":null,\"ahora\":\"Parada por la persona; iba por: Leyendo Personaje.cs\",\"spec\":\"## Qué\\n\\nQue corra\",\"acceptance\":[\"Corre a 6 m/s\"]}," +
            "{\"id\":\"vivo\",\"title\":\"Un título muy largo que no cabe en la fila de una ventana estrecha de cuatrocientos píxeles\",\"state\":\"implementando\",\"directa\":1,\"turno\":\"trabajando\",\"ahora\":\"Leyendo PersonajeRed.cs\"}," +
            "{\"id\":\"sig\",\"title\":\"Paredes\",\"state\":\"pendiente\",\"directa\":1,\"turno\":\"siguiente\"}," +
            "{\"id\":\"hecha\",\"title\":\"Suelo\",\"state\":\"done\",\"directa\":1,\"turno\":null}]";

        const string Chat = "{\"taskId\":\"vivo\",\"turno\":\"trabajando\",\"agente\":{\"runId\":\"r9\",\"nombre\":\"Nora\",\"color\":\"#4A90E2\",\"desde\":\"2026-11-25T10:00:00Z\"}," +
            "\"ahora\":\"Pensando · lo último: Escribiendo Menu.cs · 14 s\",\"items\":[" +
            "{\"at\":\"2026-11-25T10:00:01Z\",\"tipo\":\"estado\",\"texto\":\"Empezada\"}," +
            "{\"at\":\"2026-11-25T10:00:05Z\",\"tipo\":\"agente\",\"texto\":\"Hago el menú con **Loro Kit**.\",\"nombre\":\"Nora\",\"color\":\"#4A90E2\"}," +
            "{\"at\":\"2026-11-25T10:00:09Z\",\"tipo\":\"archivo\",\"texto\":\"Nora escribió Assets/UI/Menu.cs\",\"archivo\":\"Assets/UI/Menu.cs\",\"nombre\":\"Nora\",\"color\":\"#4A90E2\"}," +
            "{\"at\":\"2026-11-25T10:00:20Z\",\"tipo\":\"paso\",\"texto\":\"coloco el menú\",\"paso\":{\"at\":\"2026-11-25T10:00:20Z\",\"tipo\":\"paso\",\"id\":\"p1\",\"texto\":\"coloco el menú\",\"estado\":\"hecho\",\"deshecho\":false}}," +
            "{\"at\":\"2026-11-25T10:00:30Z\",\"tipo\":\"mensaje\",\"texto\":\"Más grande el título\",\"id\":\"m1\",\"de\":\"persona\",\"leido\":true}]}";

        [SetUp]
        public void Preparar() { NomosVivo.Vaciar(); }

        [TearDown]
        public void Limpiar() => NomosVivo.Vaciar();

        [Test]
        public void Fila_EmpezarEnColaPararAlTrabajarYNadaSiEstaHecha()
        {
            var t = new NomosTareas();
            t.Pintar(Lista);
            Button Accion(string id, string que) => t.Raiz.Q("tarea-" + id)?.Q<Button>("accion-" + que);
            Assert.IsNotNull(Accion("cola", "empezar"), "en cola: Empezar");
            Assert.IsNotNull(Accion("vivo", "parar"), "trabajando: Parar");
            Assert.IsNotNull(Accion("sig", "parar"), "siguiente: se puede quitar de la cola");
            Assert.IsNull(t.Raiz.Q("tarea-hecha")?.Q<Button>(className: "accion-fila"), "hecha: ni Empezar ni Parar");
            Assert.IsTrue(Accion("cola", "empezar").ClassListContains(NomosUI.Pulsable), "mano en lo pulsable");
            Assert.AreEqual(("e-run", "Trabajando"), NomosUI.EstadoDeTarea(NomosTareas.Buscar("vivo")));
            Assert.AreEqual(("e-cola", "Siguiente"), NomosUI.EstadoDeTarea(NomosTareas.Buscar("sig")));
            // la que trabaja va primero en «En marcha»; la siguiente, antes que el resto de la cola
            CollectionAssert.AreEqual(new[] { "vivo", "sig", "cola", "hecha" }, NomosTareas.Todas().Select(x => Json.Str(x, "id")).ToArray());
        }

        [Test]
        public void Detalle_EsSuChat_ConCabeceraPlegadaYLaLineaViva()
        {
            var t = new NomosTareas();
            t.Pintar(Lista);
            t.AbrirDetalle("vivo");
            Assert.IsNotNull(t.Chat, "abrir una tarea es abrir su chat");
            Assert.AreEqual("vivo", t.Chat.Tarea);
            Assert.IsNotNull(t.Raiz.Q<Button>("accion-parar"), "Parar en la cabecera del chat");
            var pide = t.Raiz.Q<Foldout>(className: "pide");
            Assert.IsFalse(pide.value, "qué pide y cuándo está hecha, plegado");
            t.Chat.Pintar(Chat);
            var textos = t.Chat.Raiz.Query<Label>().ToList().Select(l => l.text).ToList();
            Assert.IsTrue(textos.Any(x => x.Contains("Loro Kit")), "lo que dice su agente");
            Assert.IsTrue(textos.Contains("Nora escribió Assets/UI/Menu.cs"), "cada archivo que toca");
            Assert.IsTrue(textos.Contains("coloco el menú"), "cada paso");
            Assert.IsTrue(textos.Contains("Más grande el título"), "lo que le escribes");
            Assert.AreEqual("Pensando · lo último: Escribiendo Menu.cs · 14 s", t.Chat.Raiz.Q("linea-viva")?.Q<Label>("ahora")?.text, "la línea viva, nunca muda");
            Assert.IsTrue(t.Volver());
            Assert.IsNull(t.Chat);
        }

        [Test]
        public void Detalle_EnCola_DicePorQueYSinLineaViva()
        {
            var t = new NomosTareas();
            t.Pintar(Lista);
            t.AbrirDetalle("cola");
            Assert.IsNotNull(t.Raiz.Q<Button>("accion-empezar"));
            Assert.IsTrue(t.Raiz.Query<Label>().ToList().Any(l => l.text.StartsWith("Parada por la persona")));
            t.Chat.Pintar("{\"taskId\":\"cola\",\"turno\":null,\"agente\":null,\"ahora\":null,\"items\":[]}");
            Assert.IsNull(t.Chat.Raiz.Q("linea-viva"));
            Assert.IsTrue(t.Chat.Raiz.Query<Label>(className: "vacio").ToList().Any(l => l.text.Contains("Pulsa Empezar")));
        }

        [Test]
        public void ChatGeneral_AvisoDeTareaLlevaSuChip()
        {
            string abierta = null;
            var c = new NomosConversacion(id => abierta = id);
            c.Pintar("[{\"id\":\"m\",\"text\":\"dale\",\"state\":\"respondido\",\"from\":null,\"replies\":[],\"links\":[],\"avisos\":[" +
                "{\"tipo\":\"tarea_hecha\",\"text\":\"«Suelo» está hecha.\",\"at\":\"2026-11-25T10:00:00Z\",\"taskId\":\"hecha\"}]}]");
            var fila = c.Raiz.Q(className: "aviso-tarea");
            Assert.IsNotNull(fila);
            var ir = fila.Q<Button>();
            Assert.IsTrue(ir.ClassListContains(NomosUI.Pulsable));
            // sin panel no hay clic de verdad: se llama a lo que haría el clic (el ratón real va en docs/aceptacion-tarea-chat.md)
            var clicked = typeof(Clickable).GetField("clicked", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            ((System.Action)clicked.GetValue(ir.clickable))?.Invoke();
            Assert.AreEqual("hecha", abierta, "el chip lleva al chat de la tarea");
        }

        [Test]
        public void Presencia_ElToqueSobreviveALaRecargaYMarcaLaJerarquia()
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            double reloj = 100;
            NomosVivo.Reloj = () => reloj;
            var caja = GameObject.CreatePrimitive(PrimitiveType.Cube);
            caja.name = "Caja";
            NomosVivo.LeerAgentes("[{\"runId\":\"r1\",\"nombre\":\"Nora\",\"color\":\"#4A90E2\",\"rol\":\"tarea\",\"taskId\":\"t1\",\"titulo\":\"Mover\",\"ahora\":\"Dando un paso\",\"desde\":\"2026-11-25T10:00:00Z\",\"archivos\":[]}]");
            NomosVivo.Recibir(Json.Parse($"{{\"n\":1,\"runId\":\"r1\",\"nivel\":\"{NomosPaso.Nivel()}\",\"texto\":\"muevo la caja\",\"mas\":0,\"actores\":[{{\"ruta\":\"/Caja\",\"etiqueta\":\"Caja\",\"centro\":[0,0,0],\"extension\":[0.5,0.5,0.5]}}]}}"));
            Assert.AreSame(NomosVivo.Agentes["r1"], NomosPresencia.Marcados()[caja.GetEntityId()], "la jerarquía marca lo que toca");

            // la recarga de scripts que sigue a cada paso vacía la memoria; el toque vuelve de SessionState con su nombre y color
            NomosVivo.Agentes.Clear();
            reloj += 6;
            NomosVivo.Restaurar();
            Assert.IsTrue(NomosVivo.Agentes.TryGetValue("r1", out var vuelto));
            Assert.AreEqual("Nora", vuelto.nombre);
            Assert.IsTrue(NomosVivo.Activo(vuelto), "sus segundos empiezan otra vez tras la recarga");
            Assert.AreEqual(1, NomosVivo.Cajas(vuelto).Count);
            reloj += NomosVivo.Apagado + 1;
            Assert.IsFalse(NomosVivo.Activo(vuelto), "y se apaga unos segundos después");
        }

        [Test]
        public void Chat_SigueLoNuevoSoloSiEstabasAlFinal()
        {
            string Con(string extra) => Chat.Replace("]}", extra + "]}");
            const string Otro = ",{\"at\":\"2026-11-25T10:01:00Z\",\"tipo\":\"agente\",\"texto\":\"Listo el menú.\",\"nombre\":\"Nora\",\"color\":\"#4A90E2\"}";
            const string YOtro = ",{\"at\":\"2026-11-25T10:02:00Z\",\"tipo\":\"agente\",\"texto\":\"Y probado.\",\"nombre\":\"Nora\",\"color\":\"#4A90E2\"}";
            var c = new NomosConversacion(null, "vivo");
            var pastilla = c.Raiz.Q(className: "pastilla-nuevos");
            c.Pintar(Chat);
            Assert.IsTrue(c.Pegado, "al abrir estás viendo lo último");

            c.Pintar(Con(Otro));
            Assert.IsTrue(c.Pegado, "al final: lo nuevo te lleva con él");
            Assert.AreEqual(DisplayStyle.None, pastilla.style.display.value, "y no hace falta avisar");

            c.Pegado = false;   // subiste a leer
            c.Pintar(Con(Otro + YOtro));
            Assert.IsFalse(c.Pegado, "si subiste, lo nuevo no te mueve");
            Assert.AreEqual(DisplayStyle.Flex, pastilla.style.display.value, "te avisa con la pastilla de novedades");
        }

        [Test]
        public void Modelo_CadaChatEnsenaElSuyoYElSelectorLoCambia()
        {
            NomosModelos.Vaciar();
            try
            {
                var general = new NomosConversacion(null);
                var deTarea = new NomosConversacion(null, "vivo");
                Button Boton(NomosConversacion c) => c.Raiz.Q<Button>("modelo");
                Assert.AreEqual(DisplayStyle.None, Boton(general).style.display.value, "sin dato del servicio no se inventa un modelo");
                NomosModelos.Leer("{\"permitidos\":[\"sonnet\",\"opus\",\"fable\"],\"orquestador\":\"sonnet\",\"tarea\":\"opus\"}");
                general.PintarModelo(); deTarea.PintarModelo();
                Assert.AreEqual("Sonnet", Boton(general).Q<Label>().text, "el chat principal enseña el del orquestador");
                Assert.AreEqual("Opus", Boton(deTarea).Q<Label>().text, "el de una tarea, el de sus agentes");
                Assert.IsTrue(Boton(general).ClassListContains(NomosUI.Pulsable), "mano en lo pulsable");
                CollectionAssert.AreEqual(new[] { "sonnet", "opus", "fable" }, NomosModelos.Permitidos);
                NomosModelos.Leer("{\"permitidos\":[\"sonnet\",\"opus\",\"fable\"],\"orquestador\":\"fable\",\"tarea\":\"opus\"}");
                general.PintarModelo();
                Assert.AreEqual("Fable", Boton(general).Q<Label>().text, "lo que guarda el servicio se ve en el botón");
                Assert.AreEqual("Opus", Boton(deTarea).Q<Label>().text);
            }
            finally { NomosModelos.Vaciar(); }
        }

        [Test]
        public void Campo_DoblaLineasYElBorradorSobreviveALaRecarga()
        {
            const string general = "nomos.borrador.general", deTarea = "nomos.borrador.vivo";
            UnityEditor.SessionState.SetString(general, "a medio escribir");
            UnityEditor.SessionState.SetString(deTarea, "esto era para la tarea");
            try
            {
                var campo = new NomosConversacion(null).Raiz.Q<TextField>();
                Assert.IsTrue(campo.multiline, "varias líneas");
                Assert.AreEqual(WhiteSpace.Normal, campo.style.whiteSpace.value, "las líneas largas doblan y la caja crece");
                Assert.AreEqual("a medio escribir", campo.value, "lo que escribías vuelve tras la recarga");
                Assert.AreEqual("esto era para la tarea", new NomosConversacion(null, "vivo").Raiz.Q<TextField>().value, "cada chat guarda el suyo");
            }
            finally
            {
                UnityEditor.SessionState.EraseString(general);
                UnityEditor.SessionState.EraseString(deTarea);
            }
        }
    }
}
