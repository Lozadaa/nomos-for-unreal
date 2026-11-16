# Aceptación: galería grabada en Unreal

Plan: `docs/superpowers/plans/2026-11-16-galeria-unreal.md`. Spec: `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`,
sección «Galería: todo lo del juego a la vista».

**No se grabó nada en un Unreal real.** Todo lo que necesita el editor se probó con un lanzador falso que lee el
trabajo y deja cuadros e informe como lo haría `nomos_galeria.py`. ffmpeg sí se ejecutó de verdad, solo sobre cuadros
que genera la propia prueba. Las funciones puras del script de Python se probaron con `python -I` sin Unreal.

## Puntos de la spec

| Punto de «Galería» | Estado | Prueba |
|---|---|---|
| 1. Una tabla por tipo de combinación; filas y columnas salen solas de lo que hay | Hecho para personaje × animación y enemigo × ataque (malla × clip). Personaje × arma y × pieza de equipo: **fuera** (no hay forma de colgar un arma de un hueso en la definición todavía) | `galeria.test.ts`: dos filas y un patrón dan las casillas ordenadas; la fila sin clips no tiene casillas |
| 2. Cada casilla es un vídeo corto en bucle grabado en Unreal, con la cámara y el sombreado del juego | **Parcial.** Hecho: VP9 sin audio, bucle limpio (número entero de vueltas del clip), cámara de la definición o tres cuartos a 35°, posproceso y stencil del juego en la captura, encuadre por los límites de todo el clip. Sin verificar en Unreal. «Desde dos ángulos»: **fuera** | `galeria-grabar.test.ts`: argumentos de ffmpeg, WebM real < 400 KB, plan de cuadros y encuadre en Python |
| 3. Clic en la casilla la abre grande (pausa, cuadro a cuadro, huesos) | Fuera: es del panel (otra rama). Los huesos encima necesitarían otra grabación | — |
| 4. Clic derecho → «Reportar error» | Fuera: panel y estado de casilla (otra rama) | — |
| 5. Los reportes se juntan en una tarea | Fuera: otra rama | — |
| 6. Cada casilla lleva su estado y vuelve a «sin revisar» cuando llega el arreglo | Parcial: aquí solo la `huella` por casilla (cambia cuando cambia malla, clip o material); el estado lo guarda el servicio en otra rama | `galeria.test.ts`: la huella sale del contenido, no de la fecha |
| 7. Se ve cuánto falta por revisar | Fuera (panel); `nomos galeria listar` dice cuántas tienen vídeo y cuántas error | `cli-galeria.test.ts` |
| 8. Los vídeos se regeneran solos cuando cambia el personaje o la animación, y solo esas casillas | Hecho: tras `integration.completed` que toca malla, clip, material o añade un clip que cae en un patrón, se encola `galeria.grabar` con `soloPendientes` (una orden por galería) | `cli-galeria.test.ts`: una integración que toca un clip encola una sola orden; una que no toca nada no encola. `galeria-grabar.test.ts`: `soloPendientes` graba solo la huella distinta |
| La grabación en una sola pasada por lote | Hecho: un único script por orden con todas las casillas pendientes | `galeria-grabar.test.ts` |

Foco de revisión del plan:

1. Personaje sin esa animación: no genera casilla ni error (`galeria.test.ts`).
2. Animación que no carga: `media: null` y `error`, el resto se graba (`galeria-grabar.test.ts`). Si Unreal entero falla,
   todas las del lote dicen «Unreal no la grabó: …» y el turno se suelta.
3. Regrabar solo lo que cambió: huella del contenido de `.uasset`/`.uexp` de malla, clip, materiales declarados y Anim
   Blueprint, más los ajustes de grabación. Los materiales que la malla trae dentro no se ven sin Unreal: si cambian sin
   declararse en `materiales`, la casilla no se regraba.
4. Rutas con espacios y tildes: proyecto «Mi Juego Ñandú», fila «Araña grande», clip «caída»; ffmpeg real escribe ahí.
5. Escritura atómica del `.datos.json` y del tablero (`writeAtomic`): una grabación cortada deja el anterior entero.

## Probarlo en Elsefall

1. Copiar el ejemplo de abajo a `docs/galerias/animaciones.json` y **ajustar las rutas**: están sacadas de un vistazo a
   `Content` y no se comprobaron. Validar con `.\nomos.cmd galeria crear --file docs/galerias/animaciones.json`.
2. Con el servicio en marcha (`.\nomos.cmd start --data .nomos`) y sin otro Unreal abierto:
   `.\nomos.cmd galeria grabar animaciones --todo --data .nomos`. La orden va al carril largo y toma `editor/Elsefall`.
3. Mirar `docs/galerias/animaciones/<fila>/<clip>.webm` y `docs/galerias/animaciones.datos.json`; el log del editor
   caliente está en `Saved/NomosCaliente`.

Lo más probable que falle allí, por orden:

- **El clip no avanza en el mundo del editor** (todos los cuadros iguales): el script congela la pose con
  `set_position` y la lee en el tick siguiente con `set_update_animation_in_editor(True)`. Si el editor sin viewport no
  refresca los huesos, hará falta forzar el refresco (o grabar en `-game` como `nomos_anim_capture.py`).
- **`new_blank_map` o volver al nivel anterior** pidiendo guardar o no existiendo con ese nombre en 5.8/5.9.
- **Luz y exposición**: exposición manual fija y tres direccionales propias; con el posproceso cel de Elsefall
  (`PP_Anime` usa Custom Depth) puede salir quemado u oscuro. Ajustar `luz.exposicion`, `luz.intensidad` y `stencil`.
- **Cámara**: la del juego se declara a mano en `camaraJuego` (pitch, yaw, ortográfica); no se lee de la clase de cámara
  del juego. El yaw por defecto supone mallas que miran a +Y; si salen de espaldas, `yaw` de la fila a 180.
- **Rutas de assets**: patrones que no casan dan filas vacías sin error; revisar `nomos galeria listar`.
- **Anim Blueprint**: se ignora al reproducir (el clip va en nodo único); IK o físicas del ABP no se ven.

## Ejemplo para Elsefall (por ajustar a las rutas reales)

```json
{
  "id": "animaciones",
  "titulo": "Animaciones",
  "camara": "juego",
  "camaraJuego": {"pitch": -50, "yaw": -135, "ortografica": false, "fov": 30},
  "posproceso": ["/Game/Aspecto/PP_Anime"],
  "stencil": 1,
  "filas": [
    {"id": "heavy-hombre", "titulo": "Heavy hombre", "sub": "Jugador", "malla": "/Game/Personajes/Heavy/Hombre/SKM_Heavy_Hombre",
     "clips": [{"patron": "/Game/Personajes/Heavy/Hombre/Anim/MF_Unarmed_*_SKM_Heavy_Hombre"}]},
    {"id": "heavy-mujer", "titulo": "Heavy mujer", "sub": "Jugador", "malla": "/Game/Personajes/Heavy/Mujer/SKM_Heavy_Mujer",
     "clips": [{"patron": "/Game/Personajes/Heavy/Mujer/Anim/MF_Unarmed_*_SKM_Heavy_Mujer"}]},
    {"id": "light-hombre", "titulo": "Light hombre", "sub": "Jugador", "malla": "/Game/Personajes/Light/Hombre/SKM_Light_Hombre",
     "clips": [{"patron": "/Game/Personajes/Light/Hombre/Anim/MF_Unarmed_*_SKM_Light_Hombre"}]},
    {"id": "light-mujer", "titulo": "Light mujer", "sub": "Jugador", "malla": "/Game/Personajes/Light/Mujer/SKM_Light_Mujer",
     "clips": [{"patron": "/Game/Personajes/Light/Mujer/Anim/MF_Unarmed_*_SKM_Light_Mujer"}]},
    {"id": "esqueleto", "titulo": "Esqueleto", "sub": "Enemigo", "malla": "/Game/Enemigos/Esqueleto/SK_Esqueleto",
     "clips": [{"patron": "/Game/Enemigos/Esqueleto/**/A_Esqueleto_*"}]},
    {"id": "arana", "titulo": "Araña", "sub": "Enemigo", "malla": "/Game/Enemigos/Arana/SK_Arana",
     "clips": [{"patron": "/Game/Enemigos/Arana/A_Arana_*"}]}
  ]
}
```

Los clips de la Araña darían las columnas `death`, `hit`, `idle`, `land`, `leap`, `walk`, `walk-vivo` y `windup`; los de
los personajes, `jog-fwd`, `walk-bwd-left`, etc. Para que Heavy y Light casen en la misma columna, el `*` tiene que
cubrir lo mismo en las dos filas. La ruta de `PP_Anime` y la carpeta de clips del Esqueleto son suposiciones.
