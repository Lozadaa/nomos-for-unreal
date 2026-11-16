# Tableros del juego

Un **tablero** enseña una parte del juego tal como está en sus archivos, en el Estudio del panel: las armas y sus ataques,
la rareza del botín, cada animación moviéndose. Es para el product owner, que no lee código: con un tablero contesta solo
cuántas armas hay, qué hace cada botón o qué suelta cada enemigo.

Cada tablero es una definición en `docs/tableros/<id>.json` del juego. **Lee los datos del juego, no los copia**: apunta al
archivo que el juego usa (`Objetos.csv`, `Rareza.csv`, recetas, tablas de enemigos) y el servicio lo resuelve al pedirlo.
Si el juego cambia, el tablero cambia solo. Nadie lo mantiene a mano.

## Vistas (`nomos tablero vistas`)

| Vista | Sirve para | Datos |
|---|---|---|
| `fichas` (catálogo de fichas) | muchas cosas del mismo tipo para comparar | csv: `columnas` = `{grupo?, <id>: columna…}` |
| `calor` (tabla de calor) | números que dependen de dos ejes | csv: `{titulo, sub?, valores: "ColA,ColB", unidad?}` |
| `red` | qué está conectado con qué | csv: `{titulo, sub?, imagen?, enlaces}` con `LMB:X\|RMB:Y\|Q:Z` |
| `galeria` (galería en movimiento) | cada cosa moviéndose, una al lado de otra | json: filas de casillas con `media` (vídeo, tira o imagen) |
| `lienzo` (lienzo de pasos) | algo que se hace por etapas y pide decisiones | json: nodos (`hecho`, `toca`, `pendiente`) y aristas |

Elige tú la vista: el usuario dice qué quiere ver («los enemigos con su vida, su daño y lo que sueltan»), no cómo.
Una fuente `csv` lleva `archivo` (relativo al juego), `columnas` y, si hace falta, `filtro` (`{"Categoria": ["Arma"]}`);
si el tablero avisa «Las filas tienen N campos y la cabecera M», nombra todas las columnas en orden con `cabecera`
(`["Nombre", …]`), que manda sobre la primera línea del archivo. Una `json` trae ya la forma de la vista. Las imágenes y vídeos van relativos a la carpeta del juego.

## Órdenes

- `nomos tablero crear --file def.json`: valida contra el catálogo y la copia a `docs/tableros/`. Si dice que falta un
  archivo o una columna, arréglalo antes de dar el tablero por hecho.
- `nomos tablero listar` y `nomos tablero ver <id>` (el tablero resuelto, con su `aviso` si falta algo).

## Cuándo

- **Cuando lo pidan** desde el Estudio («Pedir un tablero nuevo» llega como mensaje).
- **Sin que lo pidan**, cuando una tarea toca un sistema con más de una docena de elementos (armas, enemigos, recetas,
  pantallas): propón el tablero en el resumen de cierre.
- **Toda tarea que cambie datos de un tablero lo dice en su resumen de cierre**, con el antes y el después en una línea:
  «Armas: Ember Blade pasa de 2 a 3 ataques».

Los reportes de una galería («Enviar N reportes») llegan como **una sola tarea** con todos los errores y su casilla.
