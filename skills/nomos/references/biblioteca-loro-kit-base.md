# Biblioteca de Loro Kit · Base (propia)

Paquete `com.loro.kit.base`: el armazón del juego ya hecho. Trae menú principal, pausa, opciones (sonido por canal,
vídeo y controles reasignables), pantalla de carga, esperas cortas dentro de una pantalla, guardado y carga de
partidas con ranuras y su pantalla, y paso entre escenas con fundido y vuelta al menú, todo con teclado, ratón y mando. Se dibuja con los elementos y el tema de Loro Kit · UI.
Úsala en cuanto un juego de Unity necesite menú, pausa, opciones o cambiar de escena: no escribas esas pantallas a mano
ni un gestor de escenas propio. Créditos todavía no los trae.

## Instalar

`nomos unity paquetes` dice si está. Si no, pregunta a la persona (bloque `opciones`) y `nomos unity paquete "Loro Kit · Base" --si`:
instala también Loro Kit · UI, Loro Kit · Trazo y Loro Kit · Fuentes, de los que depende. Los cuatro salen del mismo
repositorio (`Lozadaa/loro-kit`, privado: hace falta acceso de git). Además el proyecto necesita:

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

El detalle y los ejemplos están en el `LEEME.md` del paquete (`Library/PackageCache/com.loro.kit.base@*/LEEME.md`) y
en su skill `loro-kit-base` (`Skills~/loro-kit-base` dentro del paquete).

## No hagas

- No leas teclas a mano para pausar o volver: ya lo reparte `Pantallas` (Escape, Start y B).
- No escribas textos visibles en el código: van por `Textos.De(clave)`.
- No pongas más de un botón sólido por pantalla ni franjas fijas de instrucciones.
- No des por buena una pantalla sin capturarla a 1280×720, 1920×1080 y 2560×1080 y mirarla.
