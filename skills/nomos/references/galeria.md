# Galería: todo lo del juego a la vista, grabado en Unreal

Una tabla por tipo de combinación (personaje × animación, personaje × arma, enemigo × ataque) donde cada casilla es
un vídeo corto en bucle grabado en Unreal con la cámara y el sombreado del juego. El usuario la revisa en el Estudio
del panel y reporta desde la casilla. **La revisión de animaciones se hace en la galería, no describiendo fallos por
chat**: si un worker o el usuario ve algo mal en una animación, se reporta en su casilla.

## Cuándo crearla sin que la pidan

Toda tarea que añada personajes, enemigos o animaciones deja su galería creada o ampliada (una fila nueva, un patrón
que cubra los clips nuevos) y grabada antes de cerrar. Si el juego aún no tiene ninguna, el director crea
`animaciones` con todos los cuerpos que ya hay.

## Declarar una

`docs/galerias/<id>.json` en el juego; las filas y las casillas salen de ahí y de lo que hay en `Content`:

```json
{"id": "animaciones", "titulo": "Animaciones", "camara": "juego",
 "camaraJuego": {"pitch": -50, "yaw": -135, "ortografica": false, "fov": 30},
 "posproceso": ["/Game/Arte/PP/PP_Anime"], "stencil": 1,
 "filas": [
  {"id": "heavy-hombre", "titulo": "Heavy hombre", "sub": "Jugador", "malla": "/Game/Personajes/Heavy/SK_Heavy",
   "clips": [{"patron": "/Game/Personajes/Heavy/Anims/A_Heavy_*"}]},
  {"id": "esqueleto", "titulo": "Esqueleto", "sub": "Enemigo", "malla": "/Game/Enemigos/Esqueleto/SK_Esqueleto",
   "clips": [{"id": "golpe", "titulo": "Golpe", "asset": "/Game/Enemigos/Esqueleto/Anims/A_Esq_Ataque"}]}]}
```

- `patron`: comodín `*` sobre una carpeta de `/Game` (`/**/` baja por subcarpetas). Lo que cubre el `*` es la
  columna: `A_Heavy_Andar` con `A_Heavy_*` → `andar`. Usa el mismo nombre en todas las filas para que las columnas casen.
- A una fila sin ese clip no le toca: no sale casilla ni error.
- Opcionales: `segundos` (3), `fps` (24), `tamano` ([480, 480]), `camara` (`juego` o `frente`), `luz`
  ({pitch, yaw, intensidad, color, cielo, exposicion}), por fila `materiales` (entran en la huella), `yaw` de la malla y `animBlueprint`.
- Sin `camaraJuego`, tres cuartos a 35° desde delante de una malla que mira a +Y.

## Órdenes

```
nomos galeria crear --file def.json   # valida (dice qué falta) y la copia a docs/galerias/
nomos galeria grabar <id> [--todo]    # encola la grabación; sin --todo, solo lo que cambió
nomos galeria listar                  # cuántas casillas tienen vídeo y cuántas error
```

La grabación toma el turno de Unreal (`editor/<proyecto>`), usa el editor caliente, une los cuadros con ffmpeg en
`docs/galerias/<id>/<fila>/<clip>.webm` y escribe `docs/galerias/<id>.datos.json` y `docs/tableros/<id>.json`.
Una casilla que no carga sale con su `error` y el resto se graba igual. Cada integración que toca una malla, un clip o
un material de una galería, o añade un clip que cae en un patrón, encola sola el regrabado de lo que cambió (la huella
sale del contenido de los assets, no de la fecha).
