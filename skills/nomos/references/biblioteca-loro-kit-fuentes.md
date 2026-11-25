# Biblioteca de fuentes (propia)

Paquete `com.loro.kit.fuentes`: fuentes libres para juegos con su licencia al lado, Font Assets ya generados (español
completo horneado, respaldo para símbolos) y Lucide como fuente de iconos. Úsala antes de elegir o bajar una fuente.

## Instalar

`nomos unity paquetes` dice si está. Si no, pregunta a la persona (bloque `opciones`) y `nomos unity paquete "Loro Kit · Fuentes" --si`.

## Elegir

El catálogo vivo es `fuentes.json` dentro del paquete instalado: `Library/PackageCache/com.loro.kit.fuentes@*/fuentes.json`.
Cada familia trae `papeles` (titulos, texto, cifras, mono, pixel, manuscrita, respaldo, iconos), `tonos` (sobrio, fantasia,
ciencia-ficcion, casual, terror, retro…), `pesos` con la ruta de cada asset, `cifrasTabulares` y `tamanoNativo`.

- Elige por papel y tono, no por nombre. Un juego usa dos familias, tres como mucho: una de títulos y una de texto.
- Marcadores, vida, dinero y tiempo: solo familias con `cifrasTabulares: true`, para que el número no baile.
- Fuentes pixel: solo a múltiplos enteros de `tamanoNativo`.
- La hoja de muestras de cada una está en `Muestras~/<id>.png`; mírala antes de proponerla.

## Usar

- USS: `-unity-font-definition: url("project://database/Packages/com.loro.kit.fuentes/<pesos[].asset>");`
- Iconos: la fuente `Iconos/lucide.asset` y las constantes de `Lucide` (`Lucide.ArrowRight`).

## No hacer

- No bajes fuentes sueltas ni uses la fuente por defecto de Unity.
- No toques los `.ttf` ni los renombres: algunas licencias lo prohíben.
- Si falta una fuente, propónla a la persona con su licencia; entra por el repo de la biblioteca, no por el juego.
