# Biblioteca de UI base (propia)

Paquete `com.lozadaa.ui-base`: elementos de UI para Canvas (uGUI) con sistemas de diseño hechos de tokens. Los fondos los
dibuja Trazo (`com.nomos.trazo`) y el texto es TextMesh Pro con las fuentes de `com.lozadaa.fuentes`. Úsala antes de
escribir un botón o un panel a mano. Hoy trae tema, fondo (`Superficie`), texto, iconos y botón; el resto de elementos
(casilla, deslizador, pestañas, lista, modal, tooltip, menú de clic derecho, HUD) están por hacer: mira `sistemas.json`.

## Instalar

Pregunta a la persona (bloque `opciones`) y `nomos unity paquete "UI base" --si`: instala también lo que requiere. El
proyecto tiene que estar en URP y espacio de color lineal, y con los recursos de TextMesh Pro importados.

## Elegir

El catálogo vivo es `Library/PackageCache/com.lozadaa.ui-base@*/sistemas.json`: sistemas, sus variantes, los assets de
tema y los elementos que hay.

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

## No hacer

- No escribas botones ni paneles propios si el paquete ya los tiene.
- No pongas colores ni medidas a mano: salen del tema. Si falta un token, dilo.
- No añadas franjas fijas de instrucciones ni filas fijas de botones de acción: información al pasar el ratón, acciones en
  clic derecho.
- No uses iconos del editor ni dibujados con formas o caracteres: Lucide.
