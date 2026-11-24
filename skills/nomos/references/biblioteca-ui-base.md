# Biblioteca de UI base (propia)

Paquete `com.lozadaa.ui-base`: elementos de UI Toolkit (botón, casilla, interruptor, deslizador, campo de texto, pestañas,
lista, tarjeta, modal, tooltip, menú contextual, barra de progreso y HUD básico) con sistemas de diseño hechos de tokens.
Úsala antes de escribir un botón o un panel a mano.

## Instalar

Pregunta a la persona (bloque `opciones`) y `nomos unity paquete "UI base" --si`: instala también Fuentes, que necesita.

## Elegir

El catálogo vivo es `Library/PackageCache/com.lozadaa.ui-base@*/sistemas.json`: sistemas, sus variantes y los elementos
que hay. Un sistema es un `.uss` de `Sistemas/`; una variante, una clase `variante-<nombre>` en la raíz.

- Elige el sistema por el tono del juego y pregunta la variante con un bloque `opciones` si no está claro.
- Un juego con identidad propia copia un sistema a su carpeta y cambia los valores: solo tokens, nunca los elementos.

## Usar

- Añade al `PanelSettings` o al `UIDocument` el `.uss` del sistema; los elementos están en el namespace del paquete y en UXML.
- Ayuda al pasar el ratón: `elemento.ConAyuda("…")`. Acciones: `elemento.ConMenu(…)`, que abre con clic derecho y con mando.
- Todo fondo es una `Superficie`; no pongas `background-image` ni sprites estirados.

## No hacer

- No escribas botones, tooltips ni menús propios si el paquete ya los tiene.
- No pongas colores ni medidas a mano: `var(--…)`. Si falta un token, dilo.
- No añadas franjas fijas de instrucciones ni filas fijas de botones de acción: información al pasar el ratón, acciones en
  clic derecho.
- No uses iconos del editor ni dibujados con formas o caracteres: Lucide.
