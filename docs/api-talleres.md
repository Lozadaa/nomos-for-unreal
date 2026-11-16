# API de talleres y fichas de interfaz

Para quien construya el lienzo de tarjetas, la bandeja «Te toca a ti» y el editor de interfaz del panel. Todas las
rutas piden `Authorization: Bearer <token>` y responden JSON. Los errores llegan como `{"error": "<código>"}`:
`400` dato mal formado (`invalid_*`), `404` no existe (`unknown_*`), `409` la tarjeta no está en un estado que admita
eso (`tarjeta_no_espera`, `tarjeta_no_ejecutable`, `tarjeta_ejecutando`).

Nada se ejecuta solo: aprobar una tarjeta no lanza la siguiente y rehacer no lanza las que dependen. El panel enseña
el coste y la persona pulsa «Ejecutar». Los cambios llegan por `/events` (SSE) con los tipos `taller.creado`,
`taller.espera`, `taller.fallo`, `taller.decidido`, `taller.rehacer`, `taller.aprobado` y `ui.ficha.guardada`.

## Talleres

### Estados de una tarjeta

`pendiente` · `ejecutando` · `espera decisión` · `aprobada` · `por rehacer` · `falló` (con `error`, una frase) ·
`omitida`. Las tarjetas `opcional: true` (vistas y ajustes del 3D) se saltan aprobándolas sin haberlas ejecutado.

### `POST /talleres`

```json
{"plantilla": "3d", "titulo": "Guantelete de brasas", "conHuesos": false, "taskId": "opcional", "decide": "persona"}
```
`201` con el taller completo (como `GET /talleres/:id`). `plantilla`: `3d` o `ui`. `decide`: `persona` (por defecto)
o `director`. Sin `conHuesos`, `huesos`, `poses` y `animacion` nacen `omitida`.

### `GET /talleres`

```json
[{"id": "4f…", "plantilla": "3d", "titulo": "Guantelete de brasas", "taskId": null, "decide": "persona", "creado": "2026-11-16T…",
  "tarjetas": [{"id": "encargo", "titulo": "Encargo", "estado": "aprobada"}, {"id": "imagen", "titulo": "Imagen", "estado": "espera decisión"}],
  "esperan": 1}]
```

### `GET /talleres/:id`

```json
{"id": "4f…", "plantilla": "3d", "titulo": "Guantelete de brasas", "decide": "persona", "creado": "…",
 "tarjetas": [
  {"id": "imagen", "tipo": "imagen", "titulo": "Imagen", "dependeDe": ["encargo"], "estado": "espera decisión",
   "parametros": {"cantidad": 4}, "elegida": null, "actualizada": "2026-11-16T…",
   "versiones": [{"n": 1, "creditos": 12, "creada": "…", "remotos": ["0193…", "0193…", "0193…", "0193…"],
     "artefactos": ["talleres/4f…/imagen/v1/0-imagen.png", "…"],
     "urls": ["/talleres/archivos/talleres/4f…/imagen/v1/0-imagen.png", "…"]}]}]}
```
`urls` se piden con el mismo token (sirven lo que hay bajo `<datos>/artifacts`). Mientras corre, la tarjeta lleva `trabajo` con los ids remotos de la tanda.

### `GET /talleres/:id/coste`

```json
{"gastado": 42, "estimado": 30, "estimadoPorTarjeta": {"imagen": 0, "modelo": 30, "ajustes": 0}, "porTarjeta": {"imagen": 12, "modelo": 30}, "quedan": 458}
```
`estimado` es lo que costaría ejecutar ahora lo pendiente; `quedan`, los créditos del presupuesto (de la tarea del
taller o del workspace; `null` si no tiene límite). El saldo del proveedor se consulta al ejecutar.

### `POST /talleres/:id/tarjetas/:tarjeta/ejecutar`

Cuerpo `{}`. `202`:
```json
{"commandId": "9c…", "coste": 12, "quedan": 458}
```
Dos clics sobre el mismo estado devuelven la misma orden. Si el coste pasa del saldo o del presupuesto, la tarjeta
queda `falló` con `"Cuesta 12 créditos y quedan 5"` y no se lanza nada. Un reintento tras un fallo reutiliza los
trabajos remotos ya pagados.

### `POST /talleres/:id/tarjetas/:tarjeta/decidir`

```json
{"accion": "ajustar", "nota": "sin capa, más ancho", "version": 2, "parametros": {"archivo": 1}}
```
- `aprobar`: fija `elegida` (la `version` dada o la última). En «Imagen», `parametros.archivo` dice cuál de las cuatro.
- `ajustar`: vuelve a `pendiente` con la nota y los parámetros nuevos; conserva las versiones. Las que dependen y
  estaban aprobadas pasan a `por rehacer`.
- `otra`: igual que ajustar, sin nota ni parámetros nuevos.

`200` con el taller completo.

Parámetros que entiende cada tarjeta del 3D: `encargo.prompt`; `imagen.cantidad`, `imagen.modelo`, `imagen.archivo`;
`modelo.modelo|textura|resolucion|geometria`; `ajustes.operacion` = `retexturizar` (`prompt`, `resolucion`),
`remallar` (`poligonos`, `topologia`), `redimensionar` (`alto` o `ladoMayor`) o `blender` (`script` entre `escalar`,
`cortar-por-plano`, `alisar-normales`, `centrar-pivote`, `unir-mallas`, y `numeros`: `factor`, `punto`, `normal`,
`angulo`); `huesos.alto`; `poses.poses`; `animacion.acciones` (ids de la biblioteca de Meshy).

### `POST /talleres/:id/tarjetas/:tarjeta/rehacer`

Cuerpo `{}`. Esa tarjeta a `pendiente`; las descendientes aprobadas a `por rehacer`. No ejecuta nada. `200` con el taller.

### `GET /talleres/pendientes`

La bandeja «Te toca a ti»: todas las tarjetas en `espera decisión`, de todos los talleres, la más antigua primero.
```json
[{"tallerId": "4f…", "taller": "Guantelete de brasas", "plantilla": "3d", "decide": "persona", "desde": "2026-11-16T…",
  "tarjeta": {"id": "imagen", "titulo": "Imagen", "versiones": [{"n": 1, "urls": ["/talleres/archivos/…"]}]}}]
```

### CLI

`nomos taller crear "TÍTULO" [--plantilla 3d|ui] [--huesos] [--tarea ID] [--decide persona|director]`,
`ver [ID]`, `ejecutar ID TARJETA`, `decidir ID TARJETA aprobar|ajustar|otra [--version N] [--nota "…"] [--parametros JSON]`,
`rehacer ID TARJETA`, `pendientes`. Imprimen el JSON de la ruta.

## Fichas de interfaz

Una ficha por pantalla en `Content/UI/Fichas/<pantalla>.json` del juego. El juego la aplica sin recompilar
(`<Juego>FichaUI::Aplicar(Raiz, Pantalla)`) y, fuera de Shipping, la vuelve a aplicar al cambiar el archivo.

### `GET /ui/catalogo`

```json
{"fuentes": ["FF_CaveatBrush", "FF_PatrickHand"], "materiales": ["MI_MetalGastado"], "muestras": {"MI_MetalGastado": "docs/ui/muestras/MI_MetalGastado.png"}}
```
Fuentes de `Content/Fuentes`, materiales de `Content/UI/Materiales` (sin subcarpetas) y su muestra capturada, si hay.

### `GET /ui/fichas` · `GET /ui/fichas/:pantalla`

`["Inventario", "Menu"]` y la ficha guardada (`404 unknown_ficha` si no hay).

### `PUT /ui/fichas/:pantalla`

```json
{"pantalla": "Inventario", "version": 3, "base": [1920, 1080], "entrada": {"ms": 200, "curva": "suave"},
 "raiz": {"id": "Panel", "tipo": "caja", "estilo": {"fondo": "#101018", "radio": 12, "borde": {"grosor": 2, "color": "#6b3312"}, "relleno": [16, 16, 16, 16]},
  "hijos": [{"id": "Usar", "tipo": "boton", "estilo": {"ancho": 200, "alto": 48}, "estados": {"encima": {"fondo": "#ff6b17"}},
            "transicion": {"ms": 120, "curva": "suave"}, "nota": "esto va de metal gastado"}]}}
```
`200` con la ficha guardada y `version` subida en uno sobre la que había. Una ficha imposible no se guarda:
```json
{"error": "invalid_ficha", "errores": [{"campo": "raiz.estilo.radio", "motivo": "tiene que ser un número ≥ 0"}]}
```
`id` es el nombre del widget en Unreal. Tipos: `caja`, `texto`, `imagen`, `boton`, `barra`, `lista`, `casilla`.
Estados: `encima`, `pulsado`, `apagado`, `foco`. Curvas: `lineal`, `suave`, `rebote`. Colores `#RGB`, `#RRGGBB` o
`#RRGGBBAA`. La fuente y el material tienen que estar en el catálogo.

Lo que el juego aplica hoy: tamaño (SizeBox o hueco de Canvas), relleno, separación de cajas verticales y horizontales,
fuente y tamaño de letra, color, sombra del texto, fondo, material, radio y borde (caja redondeada), opacidad, y los
estados encima, pulsado y apagado de los botones. Aún no: `peso` de letra, `foco` fuera de botones, sombra de cajas,
transiciones y animaciones de entrada y salida (se guardan en la ficha; el juego las ignora y lo anota en el log).
