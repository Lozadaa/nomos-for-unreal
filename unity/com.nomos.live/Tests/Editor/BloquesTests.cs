using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UIElements;

namespace Nomos.Live.Tests
{
    /// <summary>Componentes del chat (docs/vivo-componentes.md): cada tipo se dibuja desde su JSON de ejemplo.</summary>
    public class BloquesTests
    {
        public const string Ejemplos = @"[
 {""tipo"":""texto"",""id"":""b1"",""md"":""**Hecho**: la cámara baja 40 cm.""},
 {""tipo"":""tarea"",""id"":""b2"",""taskId"":""t1""},
 {""tipo"":""pregunta"",""id"":""b3"",""pregunta"":""¿Cómo se ve el tablero?"",""opciones"":[
   {""id"":""frente"",""etiqueta"":""De frente"",""detalle"":""Como el clásico"",""recomendada"":true},
   {""id"":""tres-cuartos"",""etiqueta"":""En tres cuartos""},{""id"":""cenital"",""etiqueta"":""Desde arriba""}]},
 {""tipo"":""opciones"",""id"":""b4"",""opciones"":[{""id"":""si"",""etiqueta"":""Sí, sigue""},{""id"":""no"",""etiqueta"":""Para""}]},
 {""tipo"":""pasos"",""id"":""b5"",""titulo"":""Lo que voy a hacer"",""pasos"":[{""texto"":""Tablero"",""estado"":""hecho""},{""texto"":""Caída"",""estado"":""ahora""},{""texto"":""Puntos"",""estado"":""pendiente""}]},
 {""tipo"":""objeto"",""id"":""b6"",""ruta"":""/Caja"",""etiqueta"":""Caja""},
 {""tipo"":""imagen"",""id"":""b7"",""ruta"":""no/existe.png"",""pie"":""Así queda""},
 {""tipo"":""codigo"",""id"":""b8"",""texto"":""transform.position += Vector3.down * 0.4f;"",""lenguaje"":""csharp""},
 {""tipo"":""decision"",""id"":""b9"",""decisionId"":""d1""},
 {""tipo"":""aprobacion"",""id"":""b10"",""approvalId"":""a1""},
 {""tipo"":""aviso"",""id"":""b11"",""nivel"":""atencion"",""texto"":""Nomos está en pausa"",""accion"":{""etiqueta"":""Seguir"",""orden"":""seguir""}},
 {""tipo"":""prueba"",""id"":""b12"",""titulo"":""Tetris 3D listo"",""objetivo"":""Que las piezas caigan y giren"",""rutaObjeto"":""Caja""},
 {""tipo"":""comparacion"",""id"":""b15"",""titulo"":""La cámara"",""antes"":{""ruta"":""no/antes.png""},""despues"":{""ruta"":""no/despues.png"",""pie"":""Más baja""}},
 {""tipo"":""regla"",""id"":""b13"",""reglaId"":""r1"",""texto"":""Los textos del pie, más pequeños"",""estado"":""propuesta"",""cita"":""más pequeño el texto de abajo""},
 {""tipo"":""ajuste"",""id"":""b14"",""rutaObjeto"":""Caja"",""parametro"":""escala"",""etiqueta"":""Escala"",""min"":0.5,""max"":3,""paso"":0.1},
 {""tipo"":""asset"",""id"":""b16"",""nombre"":""Feel"",""autor"":""More Mountains"",""url"":""https://assetstore.unity.com/packages/tools/particles-effects/feel-183370"",""motivo"":""Temblor y rebote al golpear""}]";

        const string AssetJson = @"{{""tipo"":""asset"",""id"":""a1"",""nombre"":""Feel"",""autor"":""More Mountains"",""url"":""https://assetstore.unity.com/packages/x"",""motivo"":""Temblor al golpear"",{0}}}";

        [Test]
        public void Bloques_Asset_TiendaImportarYYaEsta()
        {
            var tienda = NomosBloques.Dibujar(ctx, Json.Parse(string.Format(AssetJson, @"""descargado"":false,""importado"":false")));
            Assert.IsTrue(tienda.Query<Label>().ToList().Any(l => l.text == BloqueAsset.Tienda), "sin descargar: a su ficha");
            Assert.IsTrue(tienda.Query<Label>().ToList().Any(l => l.text == "Temblor al golpear"));

            var importar = NomosBloques.Dibujar(ctx, Json.Parse(string.Format(AssetJson, @"""descargado"":true,""importado"":false,""ruta"":""C:/cache/Feel.unitypackage""")));
            var boton = importar.Query<Button>().ToList().Single();
            Assert.AreEqual(BloqueAsset.Importar, boton.text);
            Assert.IsTrue(boton.ClassListContains("principal"));

            var ya = NomosBloques.Dibujar(ctx, Json.Parse(string.Format(AssetJson, @"""descargado"":true,""importado"":true,""ruta"":""C:/cache/Feel.unitypackage""")));
            Assert.AreEqual(0, ya.Query<Button>().ToList().Count, "plegado: sin botones");
            Assert.IsTrue(ya.Query<Label>().ToList().Any(l => l.text == BloqueAsset.YaEsta));

            // el servicio lo pone al día: se repinta en su sitio
            Assert.AreSame(tienda, NomosBloques.Actualizar(ctx, tienda, Json.Parse(string.Format(AssetJson, @"""descargado"":true,""importado"":true,""ruta"":""x"""))));
            Assert.IsTrue(tienda.Query<Label>().ToList().Any(l => l.text == BloqueAsset.YaEsta));
        }

        ContextoBloque ctx;

        [SetUp]
        public void Preparar()
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            new GameObject("Caja");
            new NomosTareas().Pintar(@"[{""id"":""t1"",""title"":""Tetris"",""state"":""implementando"",""ahora"":""Haciendo el tablero""}]");
            var espera = new NomosTeEsperan();
            espera.PintarDecisiones(@"[{""id"":""d1"",""taskId"":""t1"",""reason"":""¿Color?"",""options"":[{""id"":""a"",""label"":""A"",""recommended"":true},{""id"":""b"",""label"":""B""}]}]");
            espera.PintarAprobaciones(@"{""pending"":1,""items"":[{""id"":""a1"",""state"":""pending"",""type"":""task"",""title"":""Luz""}]}");
            ctx = new ContextoBloque { MessageId = "m1" };
        }

        [Test]
        public void Comparacion_ConSusImagenesTieneDivisorYSinEllasLoDice()
        {
            var dir = System.IO.Path.Combine(NomosServicio.Raiz, "Library", "NomosPruebasComparacion");
            System.IO.Directory.CreateDirectory(dir);
            try
            {
                var tex = new Texture2D(16, 9);
                System.IO.File.WriteAllBytes(System.IO.Path.Combine(dir, "a.png"), tex.EncodeToPNG());
                System.IO.File.WriteAllBytes(System.IO.Path.Combine(dir, "b.png"), tex.EncodeToPNG());
                Object.DestroyImmediate(tex);
                var con = NomosBloques.Dibujar(ctx, Json.Parse(@"{""tipo"":""comparacion"",""id"":""c"",""antes"":{""ruta"":""Library/NomosPruebasComparacion/a.png""},""despues"":{""ruta"":""Library/NomosPruebasComparacion/b.png""}}"));
                Assert.IsNotNull(con.Q(className: "comparacion-divisor"));
                Assert.AreEqual(2, con.Query<Image>().ToList().Count);
                CollectionAssert.IsSupersetOf(con.Query<Label>().ToList().Select(l => l.text).ToList(), new[] { "Antes", "Después" });
            }
            finally { System.IO.Directory.Delete(dir, true); }
            var sin = NomosBloques.Dibujar(ctx, Json.Parse(@"{""tipo"":""comparacion"",""id"":""c"",""antes"":{""ruta"":""no/a.png""},""despues"":{""ruta"":""no/b.png""}}"));
            Assert.IsTrue(sin.Query<Label>().ToList().Any(l => l.text == BloqueComparacion.SinCaptura));
        }

        [Test]
        public void Bloques_CadaTipoSeDibujaDesdeSuEjemplo()
        {
            var ejemplos = (List<object>)Json.Parse(Ejemplos);
            CollectionAssert.AreEquivalent(NomosBloques.Tipos.ToList(), ejemplos.Select(b => Json.Str(b, "tipo")).ToList(), "un ejemplo por tipo registrado");
            foreach (var b in ejemplos)
            {
                string tipo = Json.Str(b, "tipo");
                var e = NomosBloques.Dibujar(ctx, b);
                Assert.IsTrue(e.ClassListContains("bloque-" + tipo), tipo);
                Assert.IsFalse(e.Query<Label>().ToList().Any(l => l.text == NomosBloques.Desconocido), tipo + " no debería caer en desconocido");
            }
            var pregunta = NomosBloques.Dibujar(ctx, ejemplos[2]);
            Assert.AreEqual(3, pregunta.Query<RadioButton>().ToList().Count, "botones de radio de verdad");
            Assert.IsTrue(pregunta.Query<Label>().ToList().Any(l => l.text == "Recomendada"));
            Assert.IsFalse(pregunta.Query<Button>().ToList().First(b => b.text == "Enviar").enabledSelf, "Enviar se enciende al elegir");
            var pasos = NomosBloques.Dibujar(ctx, ejemplos[4]);
            CollectionAssert.AreEqual(new[] { "i-ok", "i-run", "i-faint" }, pasos.Query(className: "icono").ToList().Select(i => new[] { "i-ok", "i-run", "i-faint" }.First(i.ClassListContains)).ToArray());
            var tarea = NomosBloques.Dibujar(ctx, ejemplos[1]);
            Assert.IsTrue(tarea.Query<Label>().ToList().Any(l => l.text == "Tetris"), "la tarjeta viva lee la tarea");
        }

        [Test]
        public void Bloques_PreguntaContestada_QuedaBloqueada()
        {
            var b = Json.Parse(@"{""tipo"":""pregunta"",""id"":""b3"",""pregunta"":""¿Cómo se ve?"",""opciones"":[{""id"":""a"",""etiqueta"":""De frente""},{""id"":""b"",""etiqueta"":""Desde arriba""}],
                ""respuesta"":{""elegidas"":[""b""],""texto"":""Desde arriba"",""at"":""x""}}");
            var e = NomosBloques.Dibujar(ctx, b);
            Assert.AreEqual(0, e.Query<RadioButton>().ToList().Count, "plegada: sin opciones que cambiar");
            Assert.AreEqual(0, e.Query<Button>().ToList().Count, "sin Enviar");
            Assert.IsTrue(e.Query<Label>().ToList().Any(l => l.text == "Elegiste Desde arriba"));
        }

        [Test]
        public void Bloques_ObjetoQueYaNoEsta_SaleApagado()
        {
            var e = NomosBloques.Dibujar(ctx, Json.Parse(@"{""tipo"":""objeto"",""id"":""b"",""ruta"":""/NoEsta"",""etiqueta"":""NoEsta""}"));
            Assert.IsFalse(e.Q<Button>().enabledSelf);
            Assert.IsTrue(e.Query<Label>().ToList().Any(l => l.text == BloqueObjeto.NoEsta));
        }

        /// <summary>Una ventana vacía: los ChangeEvent solo se reparten dentro de un panel.</summary>
        public class VentanaDePruebas : EditorWindow { }

        static VisualElement Ajuste(string ruta, string parametro) => NomosBloques.Dibujar(new ContextoBloque { MessageId = "m1" }, Json.Parse(
            $@"{{""tipo"":""ajuste"",""id"":""a1"",""rutaObjeto"":""{ruta}"",""parametro"":""{parametro}"",""etiqueta"":""Campo de visión"",""min"":30,""max"":90,""paso"":1,""unidad"":""°""}}"));

        [Test]
        public void Ajuste_mueve_el_valor_real()
        {
            var cam = new GameObject("Camara").AddComponent<Camera>();
            cam.fieldOfView = 60;
            var e = Ajuste("/Camara", "camara.campo");
            var w = ScriptableObject.CreateInstance<VentanaDePruebas>();
            w.Show();
            try
            {
                w.rootVisualElement.Add(e);
                var slider = e.Q<Slider>();
                Assert.AreEqual(60f, slider.value, 0.01f, "empieza en el valor del objeto");
                Assert.IsTrue(e.Query<Label>().ToList().Any(l => l.text == "60°"));
                slider.value = 52;
                Assert.AreEqual(52f, cam.fieldOfView, 0.01f, "mover el deslizador mueve la cámara");
                Assert.IsTrue(e.Query<Label>().ToList().Any(l => l.text == "52°"));
                Undo.FlushUndoRecordObjects();
                Undo.PerformUndo();
                Assert.AreEqual(60f, cam.fieldOfView, 0.01f, "Ctrl+Z lo devuelve");
            }
            finally { w.Close(); }
        }

        [Test]
        public void Ajuste_de_un_objeto_que_no_existe_se_apaga()
        {
            var e = Ajuste("/Main Camera", "camara.campo");
            Assert.IsTrue(e.ClassListContains("bloque-ajuste"), "la tarjeta se crea");
            Assert.IsFalse(e.Q<Slider>().enabledSelf);
            Assert.IsTrue(e.Query<Label>().ToList().Any(l => l.text == BloqueAjuste.NoEncuentro + "Main Camera"));
        }

        [Test]
        public void Ajuste_prop_de_un_texto_se_apaga()
        {
            new GameObject("Letrero").AddComponent<TextMesh>().text = "Hola";
            var e = Ajuste("/Letrero", "prop:TextMesh.m_Text");
            Assert.IsFalse(e.Q<Slider>().enabledSelf);
            Assert.IsTrue(e.Query<Label>().ToList().Any(l => l.text.EndsWith("no es un número")));
        }

        [Test]
        public void Ajuste_prop_con_el_nombre_de_la_API_encuentra_el_campo_m_()
        {
            // el director escribió prop:TextMesh.characterSize en el recorrido real; Unity lo guarda como m_CharacterSize
            var go = new GameObject("Pie");
            go.AddComponent<TextMesh>().characterSize = 0.1f;
            Assert.IsTrue(NomosParametros.Resolver(go, "prop:TextMesh.characterSize", out var p, out var motivo), motivo);
            Assert.AreEqual(0.1f, p.Leer(), 0.0001f);
        }

        [Test]
        public void Bloques_Regla_PropuestaGuardadaYRechazada()
        {
            const string json = @"{{""tipo"":""regla"",""id"":""regla-r1"",""reglaId"":""r1"",""texto"":""Los textos del pie, más pequeños"",""estado"":""{0}"",""cita"":""más pequeño""}}";
            var propuesta = NomosBloques.Dibujar(ctx, Json.Parse(string.Format(json, "propuesta")));
            CollectionAssert.AreEqual(new[] { "No", "Guardar regla" }, propuesta.Query<Button>().ToList().Select(x => x.text).ToArray());
            Assert.IsTrue(propuesta.Query<Button>().ToList().Last().ClassListContains("principal"));
            Assert.IsTrue(propuesta.Query<Label>().ToList().Any(l => l.text == "«más pequeño»"), "la cita entre comillas angulares");

            var guardada = NomosBloques.Dibujar(ctx, Json.Parse(string.Format(json, "activa")));
            Assert.AreEqual(0, guardada.Query<Button>().ToList().Count, "plegada: sin botones");
            Assert.IsTrue(guardada.Query<Label>().ToList().Any(l => l.text == BloqueRegla.Guardada));
            Assert.IsTrue(guardada.Query(className: "i-ok").ToList().Count == 1, "circle-check en ok");

            var rechazada = NomosBloques.Dibujar(ctx, Json.Parse(string.Format(json, "rechazada")));
            Assert.AreEqual(0, rechazada.Query<Button>().ToList().Count);
            Assert.IsTrue(rechazada.Query<Label>().ToList().Any(l => l.text == BloqueRegla.NoSeGuarda && l.ClassListContains("faint")));

            // Actualizar repinta según el estado nuevo sin recrear el elemento
            var e = NomosBloques.Dibujar(ctx, Json.Parse(string.Format(json, "propuesta")));
            Assert.AreSame(e, NomosBloques.Actualizar(ctx, e, Json.Parse(string.Format(json, "activa"))));
            Assert.IsTrue(e.Query<Label>().ToList().Any(l => l.text == BloqueRegla.Guardada));
        }

        [Test]
        public void Bloques_TipoDesconocidoOBloqueRoto_NoRompeElHilo()
        {
            var desconocido = NomosBloques.Dibujar(ctx, Json.Parse(@"{""tipo"":""carrusel"",""id"":""x""}"));
            Assert.AreEqual(NomosBloques.Desconocido, desconocido.Q<Label>().text);
            Assert.DoesNotThrow(() => NomosBloques.Dibujar(ctx, Json.Parse(@"{""tipo"":""pasos"",""id"":""x""}")));
            Assert.DoesNotThrow(() => NomosBloques.Dibujar(ctx, "no es un objeto"));
            var c = new NomosConversacion(null);
            Assert.DoesNotThrow(() => c.Pintar(@"[{""id"":""m"",""text"":""hola"",""state"":""respondido"",""from"":null,""createdAt"":""2026-11-24T10:00:00Z"",
                ""replies"":[{""text"":""Mira"",""at"":""x"",""bloques"":[{""tipo"":""carrusel"",""id"":""x""},{""tipo"":""pasos"",""id"":""p""}]}],""links"":[],""avisos"":[]}]"));
            Assert.IsTrue(c.Raiz.Query<Label>().ToList().Any(l => l.text == "Mira"), "el texto de la respuesta sigue ahí");
        }
    }
}
