# Biblioteca de Loro Kit · Base (propia)

Paquete `com.loro.kit.base`: el armazón del juego ya hecho. Trae menú principal, pausa, opciones (volumen por canal,
vídeo y controles reasignables), guardado de partidas con versiones y ranuras, pantalla de carga, esperas cortas dentro
de una pantalla, créditos, confirmaciones al salir y paso entre escenas con fundido y vuelta al menú, todo con teclado,
ratón y mando. Se dibuja con los elementos y el tema de Loro Kit · UI. Úsala en cuanto un juego de Unity necesite menú,
pausa, opciones, guardar la partida o cambiar de escena: no escribas esas pantallas a mano, ni un gestor de escenas,
ni un guardado propio.

## Instalar

`nomos unity paquetes` dice si está. Si no, pregunta a la persona (bloque `opciones`) y `nomos unity paquete "Loro Kit · Base" --si`:
instala también Loro Kit · UI (necesita la 0.4.3 o más), Loro Kit · Trazo y Loro Kit · Fuentes, de los que depende. Los
cuatro salen del mismo repositorio (`Lozadaa/loro-kit`, privado: hace falta acceso de git). Además el proyecto necesita:

- URP y espacio de color lineal, con los recursos de TextMesh Pro importados (lo mismo que pide Loro Kit · UI).
- El paquete Input System y *Active Input Handling* en *Input System Package (New)* o en *Both*. Con el Input Manager
  antiguo solo, Base no recibe entrada.

## Poner

1. Crea un asset `ConfigBase` (*Create ▸ Loro Kit ▸ Base ▸ Configuración*): título, tema y nombres de la escena de menú
   y la de juego.
2. Pon el componente `Arranque` con esa configuración en la escena de menú y en la de juego.
3. Las dos escenas en Build Settings, la de menú primero.

## Ampliar sin tocar el paquete

- Pantalla nueva: una clase que hereda de `Pantalla` y `Pantallas.Abrir<T>()`.
- Entradas de menú: `MenuPrincipal.Entradas` y `PantallaPausa.Entradas`.
- Textos e idiomas: `Textos.Agregar` y `Textos.Usar`; lo visible se pide con `Textos.De(clave)`.
- Cambiar de escena: `Escenas.Ir("Nombre")`.
- Un ajuste del juego: `Opciones.Registrar(...)` y sale solo en la pantalla de opciones.
- Teclas reasignables: un mapa `Juego` en las acciones de `ConfigBase.acciones`.
- Algo que tarda: `Espera.Mientras(tarea, clave)`.

## Guardado

El juego registra sus trozos de partida con `Guardado.Registrar(seccion)`, cada uno con su versión, y ya tiene ranuras,
autoguardado, pantalla de partidas y «Continuar» en el menú.

## Créditos y confirmaciones

Un archivo de texto en `ConfigBase.creditos` (líneas `# Sección` y `Cargo — Nombre`) y sale «Créditos» en el menú.
«Salir» y «Volver al menú» ya preguntan antes; para otra pregunta de sí o no, `Confirmar.Preguntar(clave, alAceptar, peligro)`.

El detalle y los ejemplos están en el `LEEME.md` del paquete (`Library/PackageCache/com.loro.kit.base@*/LEEME.md`) y
en su skill `loro-kit-base` (`Skills~/loro-kit-base` dentro del paquete).

## No hagas

- No leas teclas a mano para pausar o volver: ya lo reparte `Pantallas` (Escape, Start y B).
- No escribas textos visibles en el código: van por `Textos.De(clave)`.
- No escribas un guardado propio ni uses `PlayerPrefs` para la partida.
- No pongas más de un botón sólido por pantalla ni franjas fijas de instrucciones.
- No des por buena una pantalla sin capturarla a 1280×720, 1920×1080 y 2560×1080 y mirarla.

## Lo que aún no trae

Glifos propios de cada mando y un ejemplo instalable desde el Package Manager.
