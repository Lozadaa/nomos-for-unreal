# Biblioteca de Loro Kit · UI (propia)

Paquete `com.loro.kit.ui`: elementos de UI para Canvas (uGUI) con sistemas de diseño hechos de tokens. Los fondos los
dibuja Trazo (`com.loro.kit.trazo`) y el texto es TextMesh Pro con las fuentes de `com.loro.kit.fuentes`. Úsala antes de
escribir un botón o un panel a mano. Trae botón, casilla, interruptor, deslizador, campo de texto, pestañas, lista, tarjeta, modal, ayuda al pasar el
ratón, menú de clic derecho, barras de progreso y de vida, contador, aviso, botón de mantener pulsado, indicación de
tecla o botón del mando, pasos encadenados, marca que se dibuja, árbol de habilidades, selectores con flechas, mensajes de
juego, rejilla de inventario (ranuras con rareza y avisos de clic, doble clic, clic derecho y hover), anillo de
enfriamiento, barra por segmentos, fila de opción, caja de diálogo, velo a pantalla completa, columna de botones del mismo ancho, diez
indicadores de carga (`UI.Cargador`; cada sistema trae el suyo) y esqueleto para contenido que aún no llegó. Un botón puede quedar
`bloqueado` (enfocable con mando, con su ayuda y su menú, pero sin acción) y la barra puede llevar su cifra de porcentaje. Todo entra, sale y cambia de
estado con transición. La lista al día está en `sistemas.json` y los ejemplos en el `LEEME.md` del paquete.

## Instalar

`nomos unity paquetes` dice si está. Si no, pregunta a la persona (bloque `opciones`) y `nomos unity paquete "Loro Kit · UI" --si`:
instala también Loro Kit · Trazo y Loro Kit · Fuentes, de los que depende. Los tres salen del mismo repositorio
(`Lozadaa/loro-kit`, privado: hace falta acceso de git). El proyecto tiene que estar en URP y espacio de color lineal, y con
los recursos de TextMesh Pro importados.

## Elegir

El catálogo vivo es `Library/PackageCache/com.loro.kit.ui@*/sistemas.json`: sistemas, sus variantes, los assets de
tema y los elementos que hay.

- Sistemas: `sobrio-oscuro` (variante `tinta`), `fantasia` (variante `pergamino`, clara) y `ciencia-ficcion` (variante
  `ambar`). El asset de un tema es `Sistemas/<id>.asset` o `Sistemas/<id>.<variante>.asset`.
- Elige el sistema por el tono del juego y pregunta la variante con un bloque `opciones` si no está claro.
- Un juego con identidad propia copia un `Sistemas/<id>.json` a su carpeta y cambia los valores: solo tokens.

## Usar

```csharp
var lienzo = UI.Lienzo(tema);                              // tema = un asset de Sistemas/
UI.Boton(lienzo.transform, "Jugar", Lucide.Play).pulsado.AddListener(Empezar);
UI.Boton(lienzo.transform, "Opciones", Lucide.Settings, TipoBoton.Secundario);
UI.Panel(lienzo.transform, Papel.Superficie, Radio.L);
UI.Texto(lienzo.transform, "00:41", RolTexto.Cifras, Tamano.Xl, Tinta.Acento);
```

- Un solo botón primario (sólido) por pantalla; los demás, secundarios (de borde) o fantasma.
- Todo fondo es una `Superficie`; no pongas `Image` con sprites estirados.
- Ayuda y acciones: `elemento.ConAyuda("…")` y `elemento.ConMenu(new Accion(…))`.
- Lo que no debe hacerse por accidente: `UI.BotonMantenido`. La tecla que hace algo: `UI.Indicacion(padre, "E", "Y", "Recoger")`.

## No hacer

- No escribas botones ni paneles propios si el paquete ya los tiene.
- No pongas colores ni medidas a mano: salen del tema. Si falta un token, dilo.
- No añadas franjas fijas de instrucciones ni filas fijas de botones de acción: información al pasar el ratón, acciones en
  clic derecho.
- No uses iconos del editor ni dibujados con formas o caracteres: Lucide.
