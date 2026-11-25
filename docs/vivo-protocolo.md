# Protocolo en vivo: servicio ↔ plugins de motor

Referencia única de lo que cumplen el plugin `NomosLive` de Unreal (`plugin/NomosLive/`) y el paquete `com.nomos.live`
de Unity (`unity/com.nomos.live/`). Lo implementado en el servicio está en `service/src/routes/vivo.ts`,
`service/src/vivo/`, `service/src/editor/vivo.ts`, `service/src/unity/vivo.ts` y la rama `/messages` de `service/src/server.ts`.

Regla de fondo: **ninguna IA espera escuchando.** Quien espera es el servicio (Node) o el plugin (C++/C#). El director
corre solo cuando un mensaje lo despierta y termina su turno.

## Encontrar el servicio

- Carpeta de datos: `<proyecto>/.nomos/`. El servicio vive si existe `.nomos/service.json` y `GET /health` responde.
- `service.json`: `{"pid": 1234, "port": 8780, "token": "<48 caracteres>", "startedAt": "<ISO>"}`. El puerto y el token
  cambian al reiniciar el servicio: se releen en cada reintento.
- Arrancarlo: `<proyecto>/nomos.cmd start --data .nomos --no-open` (Windows) o `./nomos.sh start --data .nomos --no-open`.
- Solo escucha en `http://127.0.0.1:<port>`. Toda ruta salvo `/health` lleva `Authorization: Bearer <token>`; sin él, `401 {"error":"unauthorized"}`.
- Cuerpos JSON (`Content-Type: application/json`), 64 KiB como mucho (`413 {"error":"body_too_large"}`).
- Errores: `{"error":"<código>"}`; `400` para `invalid_*`, `404` para `unknown_*`.

## `GET /health`

Sin token. `200 {"ok": true, "pid": 1234, "uptime": 42, "errores": 0}`.

## `GET /status`

`project` dice el motor del proyecto:

```json
{"project": {"name": "Juego", "uproject": "Juego.uproject", "motor": "unreal", "version": "5.9"}}
{"project": {"name": "Juego", "uproject": null, "motor": "unity", "version": "6000.0.32f1"}}
```

`version` es `EngineAssociation` del `.uproject` en Unreal (o `null`) y `m_EditorVersion` de
`ProjectSettings/ProjectVersion.txt` en Unity. Sin proyecto reconocible, `project` es `null`.

## `POST /messages`

Lo que escribe la persona en la ventana de Nomos.

```json
{"text": "bájala 40 cm", "origin": "unreal", "contexto": {"nivel": "/Game/Maps/L_Ring", "seleccion": ["CameraActor", "BP_Trompo"]}}
```

- `text`: obligatorio, no vacío (`400 empty_text`).
- `origin`: `"web"` (por defecto), `"unreal"` o `"unity"`. Otro valor: `400 {"error":"invalid_origin"}`.
- `contexto` (opcional, solo cuenta con `unreal` o `unity`): `nivel` (texto) y `seleccion` (lista de textos). El servicio
  añade al texto guardado una línea:
  - Unreal: `\n[Unreal] nivel: <nivel> · selección: <a, b, c, d, e y 3 más>`
  - Unity: `\n[Unity] escena: <nivel> · selección: <…>`
  Como mucho 5 nombres y la cuenta del resto; la parte que falte (sin nivel o sin selección) no sale; sin ninguna, no hay línea.
- Respuesta: `201 {"messageId": "<uuid>", "seq": 17}`. Genera `message.received` con `payload: {text, origin}`.
- Un mensaje con origen `web`, `unreal` o `unity` despierta al director a los 5 s si no hay ninguna sesión escuchando
  (`status.listener` falso), en cualquier `director.mode`. Mientras corre un director no se lanza otro.

`GET /messages` (ya existía) devuelve la conversación: cada mensaje con `id`, `text`, `origin`, `state`
(`recibido`, `leido`, `respondiendo`, `respondido`), `replies: [{text, at}]` y `links: [{kind, taskId, decisionId?, at}]`
(ver `service/src/chat.ts`). Para Nomos en vivo trae además:

- `contexto`: la línea del motor («escena: Ring · selección: Main Camera») aparte del texto, o `null`.
- `entregado` (booleano): hay un director arrancando o en marcha (run de director viva o despertar en cola) y aún no lo acusó.
- `demora` (booleano): entregado y más de 90 s sin acuse con el director vivo: «Nomos está arrancando, tarda más de lo normal».
- `fallo`: el servicio dejó de intentarlo; la frase en llano con qué hacer (también va en `avisos`), o `null`.
- `avisos: [{tipo, text, at}]`: avisos del servicio en la conversación (`pausa`, `fallo`). No son respuestas del director
  y no cambian `state`. Se pintan como un mensaje de Nomos en `faint` (el de fallo, en `bad`).
- `reaccion`: un emoji que Nomos puso al mensaje, o `null`.
- `actividad`: lo que Nomos hizo por ese mensaje, sin IA, ordenado por `at` (ver «Pasos y actividad»).
- En `replies[].bloques`, un bloque `pasos` cuyos pasos llevan `taskId` trae cada `estado` al día con su tarea.
- `coste: {ms, entrada, salida, cache, turnos}` o `null`: lo que costó el mensaje. Suma las runs de director terminadas
  que lo acusaron (su `readAt` cae entre el inicio y el fin de la run), con los tokens que deja `run.tokens` en `spends`
  (`entrada = input`, `salida = output`, `cache = cacheRead + cacheWrite`, `turnos = turns`, `ms` la suma de
  duraciones). Es `null` si ninguna de esas runs está medida (sin transcripción o aún sin medir: la medición llega unos
  30 s después de cerrar la run). El plugin lo enseña en el tooltip de la hora del mensaje, en dos líneas: «Nomos tardó
  48 s en 3 turnos» y «12,4 k tokens (9,1 k de entrada, 3,3 k de salida) · 210 k de caché».

## `POST /messages/<id>/reaccion`

Nomos reacciona a un mensaje sin escribir respuesta (`nomos reaccionar <id> <emoji>`). Cuerpo `{"emoji": "👀"}`: un solo
emoji (con modificadores o secuencias ZWJ), si no `400 {"error":"invalid_emoji"}`; mensaje desconocido `404`. Genera
`message.reaction {messageId, emoji}`; la última sustituye a la anterior y `GET /messages` la da en `reaccion`.
Respuesta `201 {"seq", "emoji"}`.

## La garantía del director

Tras un mensaje de una persona (origen `web`, `unreal` o `unity`) con el servicio en marcha y sin pausa, hay una run de
director en marcha en 15 s como mucho y el mensaje queda acusado (`acked_at`) en 90 s. Lo garantiza el tick del
planificador (cada 5 s, sin IA), mirando la tabla de mensajes y no el cursor `wake_seq`:

- Primer despertar a los 5 s del mensaje (`director.wake`, clave `director.wake:m:<id>:1`).
- Si ese despertar termina y el mensaje sigue sin acusar (falló al lanzar, la run murió o terminó «bien» sin acusar), es un
  intento fallido: otro a los 10, 30 y 60 s (claves `:2`, `:3`, `:4`). Tras el tercer reintento, `director.wake_abandoned`
  y un aviso `fallo` con el motivo en llano («No encuentro Claude Code en esta máquina: instálalo y vuelve a escribir»).
- Si la salida dice que Claude Code no tiene sesión («Failed to authenticate», «not logged in», «claude auth login»), el
  aviso sale a la primera y no se reintenta: «Claude Code no tiene sesión iniciada en esta máquina. Abre una terminal,
  ejecuta `claude auth login` y vuelve a escribir».
- En pausa, el mensaje recibe al momento el aviso «Nomos está en pausa. Pulsa Seguir y te atiendo» y se atiende al seguir.
  El disco no frena al director: atender a alguien no gasta disco.
- Varios mensajes mientras el director trabaja: al terminar esa run, si queda alguno sin acusar, otro director enseguida.
- Tras un reinicio, la run de director que quedó «en marcha» se sondea en el primer tick; si su terminal ya no existe se
  cierra, y el mensaje sin acusar despierta a otro.
- Con `launcher: "auto"`, cualquier fallo de Orca al abrir el terminal (no conoce el juego, no responde, tiempo agotado,
  error de su CLI) lanza el director como proceso. Solo `launcher: "orca"` explícito respeta el fallo.

Lo que enseña un plugin bajo el mensaje de la persona, con esos campos: `fallo` → el aviso; si no, `state` `respondido`,
`respondiendo` o `leido` → eso; si no, `entregado` → «Nomos está arrancando…» (y con `demora`, «tarda más de lo normal»);
si no → «Enviado».

## `GET /vivo/agentes`

Agentes en marcha (runs con `state = 'running'`), el más reciente primero:

```json
[{"runId": "…", "nombre": "Director", "color": "#F5A623", "rol": "director", "taskId": "director", "titulo": "",
  "ahora": "Atendiendo tus mensajes", "desde": "2026-11-23T11:00:00.000Z", "archivos": []},
 {"runId": "…", "nombre": "Nora", "color": "#4A90E2", "rol": "implementacion", "taskId": "…", "titulo": "Bajar la cámara",
  "ahora": "Implementando", "desde": "…", "archivos": ["Content/Maps/L_Ring.umap"]}]
```

- `nombre` y `color` son fijos por run (hash FNV-1a de `runId`): 24 nombres, 8 colores `#RRGGBB`. El director se llama
  siempre `Director` y lleva el primer color, que nadie más usa.
- `archivos`: sus reservas, como mucho 8. `ahora`: la frase de `service/src/ahora.ts`.
- Pedirla cada 5 s y al llegar un toque de un `runId` que no está en la lista.

## `POST /vivo/toque`

Lo que acaba de tocar un agente. Lo publica **cualquier** editor del juego (el de la persona y los desatendidos de los workers).

```json
{"runId": "…", "nivel": "/Game/Maps/L_Ring", "texto": "bájala 40 cm",
 "actores": [{"ruta": "/Game/Maps/L_Ring.L_Ring:PersistentLevel.CameraActor_1", "etiqueta": "CameraActor",
              "centro": [0, 0, 120], "extension": [20, 20, 20]}], "mas": 0}
```

- `runId`: texto no vacío, si no `400 {"error":"invalid_run"}`.
- `nivel`, `texto`: texto (opcionales). `texto` se recorta a 120 caracteres.
- `actores`: lista; cada uno con `ruta` (texto), `centro` y `extension` (tres números) y `etiqueta` (si falta, la ruta).
  Mal formado: `400 {"error":"invalid_actores"}`. Se guardan 50 como mucho; el resto se suma a `mas`.
- `mas` (opcional): cuántos más tocó el plugin sin enviarlos (el plugin ya corta a 50; el servicio suma lo que sobre).
- Unidades de cada motor, sin convertir: centímetros en Unreal, metros en Unity. Un asset que no es actor va con
  `centro` y `extension` a cero y su ruta de paquete.
- Respuesta: `201 {"n": 42}`.
- Cadencia: cada 250 ms con un paso abierto, solo si hubo cambios, y un último lote al cerrar el paso.

## `GET /vivo/toques?desde=<n>&espera=<s>`

Petición larga del editor de la persona. Respuesta `200 {"n": 45, "toques": [Toque, …]}`, con

```json
{"n": 43, "runId": "…", "nivel": "/Game/Maps/L_Ring", "texto": "bájala 40 cm", "actores": [ActorTocado], "mas": 0, "en": "<ISO>"}
```

- Devuelve al momento los toques con `n > desde`; si no hay, espera hasta el siguiente o hasta `espera` segundos
  (acotado a 25 s; sin `espera`, responde al momento). `desde` mal formado: `400 {"error":"invalid_desde"}`.
- La memoria guarda los últimos 200 toques: un `desde` más viejo devuelve los que quedan.
- `n` de la respuesta es el último publicado: es el `desde` de la siguiente petición. Si el `desde` enviado es mayor que
  el último (el servicio se reinició y la cuenta volvió a 0), cuenta como «desde ahora» y la respuesta trae el `n` nuevo.
- Al parar el servicio (`POST /admin/stop`) las esperas abiertas vuelven vacías al momento.
- Encadenar: al volver una, lanzar la siguiente. Con el servicio caído, reintentar a los 2, 5 y 15 s y luego cada 15 s.
- Un toque cuyo `nivel` no es el abierto no crea cursor; la ficha del agente dice dónde está. El contorno se apaga a los 8 s.

## La cola de archivos (pasos en vivo)

El director ejecuta trabajo en el editor que tiene abierto la persona dejando archivos en una carpeta. Nadie abre ni
cierra ese editor desde Nomos.

| Motor | Carpeta | Orden |
|---|---|---|
| Unreal | `<proyecto>/Saved/NomosVivo/` | `nomos ue py <script.py> --vivo --texto "<qué hace>"` |
| Unity | `<proyecto>/Library/NomosVivo/` | `nomos unity paso <archivo.cs> --texto "<qué hace>"` |

- `latido.json`: lo escribe el plugin **una vez por segundo**, solo en el editor de la persona (Unreal: sin `-unattended`,
  `-RenderOffscreen` ni `-NullRHI`; Unity: sin `Application.isBatchMode`):
  `{"pid": <pid del editor>, "en": <segundos Unix, con decimales>}`. Se puede añadir más campos.
  El servicio da el editor por abierto si `en` tiene menos de 5 s y el proceso `pid` existe.
- `entrada/<id>.json`: lo escribe el servicio (primero `<id>.json.tmp` y luego lo renombra: el plugin solo lee `*.json`).
  El plugin lo lee, lo borra y lo ejecuta, uno a la vez y en orden de nombre.
- `salida/<id>.json`: lo escribe el plugin al terminar (también con `.tmp` y renombrado):
  `{"ok": true, "salida": "<stdout>", "error": null, "ms": 120, "cambios": {"creados": ["Tetris3D"], "modificados": ["Main Camera"], "borrados": []}}`;
  con fallo, `ok: false` y `error` con el texto. `cambios` (opcional): rutas de jerarquía de lo que el paso creó,
  modificó o borró; la CLI lo copia a su línea final y a `vivo.paso`.
- Sin latido, la orden responde `editor_cerrado` al momento y no deja nada en `entrada/`. Si el proceso del editor
  desaparece a mitad del paso, responde `editor_cerrado` en menos de 2 s y borra su trabajo de `entrada/`.
  Sin resultado en el plazo (10 min por defecto, `--timeout S`), `vivo_timeout`.
- El `runId` del paso es la run de quien llama: la de `--tarea <id>` o, sin ella, la del director en marcha; sin
  ninguna, `"director"`.

### Trabajo de Unreal

```json
{"id": "<uuid>", "script": "C:/…/mover.py", "limite": 600, "env": {"NOMOS_PASO_RUN": "<runId>", "NOMOS_PASO_TEXTO": "<texto, ≤ 120>"}}
```

Lo consume `service/unreal/nomos_caliente.py` en modo persona: `init_unreal.py` del plugin pone
`NOMOS_CALIENTE=<Proyecto>/Saved/NomosVivo` y `NOMOS_CALIENTE_PERSONA=1` y lo ejecuta. En ese modo nunca llama a
`quit_editor()` (ni por inactividad ni con un trabajo `{"salir": true}`), y si el trabajo trae `NOMOS_PASO_RUN` y existe
`unreal.NomosPasoLibrary`, llama a `begin_paso(run, texto)` antes del script y a `end_paso()` después, también si falla.
El plugin, entre `BeginPaso` y `EndPaso`, abre una transacción `Nomos · <texto>` y publica los toques.

### Trabajo de Unity

```json
{"id": "<32 hex>", "clase": "Paso_<id>", "runId": "<runId>", "texto": "<texto, ≤ 120>"}
```

- El director escribe un script de editor con `public static class Paso` y `public static void Ejecutar()`; el servicio
  lo rechaza si falta alguno. Lo copia a `Assets/Editor/NomosPasos/Paso_<id>.cs` cambiando `class Paso` por
  `class Paso_<id>` y deja el trabajo en `entrada/`.
- El paquete espera a que Unity compile, abre el paso (`NomosPaso.Begin(runId, texto)`: grupo de Undo `Nomos · <texto>`),
  llama a `Paso_<id>.Ejecutar()` por reflexión, cierra el paso (`NomosPaso.End()`), escribe `salida/<id>.json` y borra el
  `.cs` y su `.meta`. Si no compila: `ok: false` con los errores del compilador de ese archivo, y borra el `.cs`.
- El trabajo en curso va a `Library/NomosVivo/en-curso.json` y se retoma tras la recarga de scripts (`[InitializeOnLoad]`).
- Si el servicio se rinde (`editor_cerrado` o `vivo_timeout`), borra él el `.cs` y su `.meta`.

## Pasos y actividad

### La línea final de un paso

`nomos unity paso` y `nomos ue py --vivo` imprimen primero la salida del script y terminan **siempre** con una línea JSON:

```json
{"ok": true, "paso": "creo el tetris", "ms": 4210, "cambios": {"creados": ["Tetris3D"], "modificados": [], "borrados": []}}
{"ok": false, "error": "editor_cerrado", "paso": "creo el tetris", "ms": 12}
{"ok": false, "error": "paso_repetido", "hace_s": 40, "paso": "creo el tetris", "cambios": {"creados": ["Tetris3D"], "modificados": [], "borrados": []}}
```

Exit 1 si no es `ok`. `paso_repetido`: el mismo script (sha-256 del archivo) terminó bien hace menos de 10 min; no se
ejecuta y stderr lo dice en llano. `--repetir` lo fuerza. Sin servicio no hay registro ni comprobación: el paso se ejecuta.

### `POST /vivo/paso`

Lo llama la CLI al empezar y al acabar cada paso (2 s de plazo; si falla, sigue).

```json
{"id": "<uuid>", "texto": "creo el tetris", "estado": "ahora", "hash": "<sha-256>", "limiteMs": 600000, "tarea": "<id o prefijo>", "repetir": false}
{"id": "<uuid>", "texto": "creo el tetris", "estado": "hecho", "hash": "<sha-256>", "ms": 4210, "cambios": {"creados": ["Tetris3D"], "modificados": [], "borrados": []}}
{"id": "<uuid>", "texto": "creo el tetris", "estado": "error", "hash": "<sha-256>", "ms": 12, "error": "editor_cerrado"}
```

- `estado`: `ahora`, `hecho` o `error`; `id`, `hash` y `texto` obligatorios (`400 invalid_paso`).
- Respuesta `201 {"seq", "messageId"}` y evento `vivo.paso` con `{id, texto, estado, hash, taskId?, ms?, limiteMs?, cambios?, error?}`.
  El inicio se enlaza al mensaje que el director está atendiendo (el último que acusó en 15 min) o, si no hay, al de
  `tarea`; el cierre, al mismo mensaje que su inicio.
- `ahora` con un `hecho` del mismo `hash` en los últimos 10 min y sin `repetir: true`: `200 {"repetido": {"hace_s", "paso", "cambios?"}}`,
  sin registrar nada. Un paso que la persona deshizo (`vivo.deshecho`) no cuenta: repetirlo no da `paso_repetido`.
- `capturas` (Unity): `{"antes": "Library/NomosVivo/capturas/<id>-antes.png", "despues": "…-despues.png"}`, rutas
  relativas al proyecto. Solo si el paso cambió la escena y había cámara (`Camera.main` o la de la vista de escena),
  640×360; el paquete guarda las de los últimos 40 pasos. También va en `salida/<id>.json`, en la línea final de
  `nomos unity paso` y en la `actividad` del paso.
- `cambios.archivos` (Unity): `{"creados": ["Assets/…"], "borrados": ["Assets/…"]}`, los archivos de `Assets/` que el paso
  importó por primera vez o borró (fuera `Assets/Editor/NomosPasos`); Undo no los cubre. `creados`, `modificados` y
  `borrados` siguen siendo rutas de jerarquía.

### `actividad` en `GET /messages`

```json
"actividad": [
  {"at": "2026-11-24T02:10:00.000Z", "tipo": "tarea", "texto": "Tarea «Tetris 3D simple» en marcha", "estado": "hecho", "taskId": "…"},
  {"at": "2026-11-24T02:10:05.000Z", "tipo": "paso", "texto": "creo el tetris", "estado": "hecho", "ms": 4210,
   "cambios": {"creados": ["Tetris3D"], "modificados": [], "borrados": []}},
  {"at": "2026-11-24T02:12:00.000Z", "tipo": "tarea", "texto": "Tarea «Tetris 3D simple» terminada", "estado": "hecho", "taskId": "…"}
]
```

- `tipo: "paso"`: uno por paso enlazado al mensaje, con su último estado; `id` (el del paso), `deshecho` (`true` si un
  `vivo.deshecho` lo nombra) y `ms`, `cambios` y `error` si los hay. Un paso en `ahora` pasado su `limiteMs` (10 min por
  defecto) sale como `error` con `error: "sin_respuesta"`. Las de tipo `tarea` no llevan `id` ni `deshecho`.
- `tipo: "tarea"`: los cambios de las tareas que salieron del mensaje (sus `links`): «Tarea «X» creada» (`hecho`),
  «… en marcha» (`ahora`; `hecho` en cuanto pasa a otra cosa), «… terminada» (`hecho`), «… atascada: motivo» (`error`).
- `estado`: `ahora` (en curso), `hecho` (marca) o `error` (en `bad`). Los eventos nuevos (`vivo.paso`, `task.moved`,
  `message.notice`) salen por `GET /events` (SSE) como los demás: al llegar uno, volver a pedir `GET /messages`.
- `avisos` puede traer `tipo: "sin_cerrar"` («Nomos dejó «X» sin cerrar.»): el director terminó y dejó abierta una tarea
  directa sin nombrarla en una respuesta. Sale una vez por tarea, en el mensaje del que salió.

### Deshacer un pedido: `POST /vivo/deshecho`

La ventana deshace todos los pasos de un mensaje sin ninguna IA: el Undo del motor es una pila y solo se deshace si arriba
están los grupos `Nomos · <texto>` de esos pasos, del último al primero (Unity: `NomosDeshacer.Deshacer`). Si la persona
hizo algo después, no se toca nada (`cambios_despues`) y la línea viva lo dice 6 s. Los `cambios.archivos.creados` de
cada paso deshecho van a la papelera del sistema. Rehacer queda en el Ctrl+Y del motor. Después, la ventana avisa:

```json
{"messageId": "<id>", "pasos": ["<id de paso>", "…"]}
```

- Respuesta `201 {"seq"}` y evento `vivo.deshecho {messageId, pasos}` en ese mensaje. No despierta al director: se entera
  en su siguiente turno, porque el brief lista esos pasos en «Lo que ya hay» como «(deshecho por la persona)».
- `404 unknown_message`; `400 invalid_deshecho` si `pasos` está vacío o trae un id que no es un paso `hecho` de ese mensaje.

### Probar lo que hizo: `nomos unity probar`

`nomos unity probar [--segundos N] [--objeto RUTA]… [--tarea ID] [--proyecto CARPETA]` (`N` de 2 a 30, 5 por defecto)
encola un trabajo sin `clase`: `{"id", "tipo": "prueba", "segundos", "objetos": [rutas], "runId", "texto": "Pruebo el juego N s"}`.
El paquete (`NomosProbar`) entra en Play, recoge de la consola los `Error`, `Exception` y `Assert`, al cumplirse el
tiempo mira cada objeto, captura (`<id>-prueba.png`) y sale. Su estado va en `en-curso.json` (sobrevive a la recarga
al entrar en Play); si la persona sale antes, cierra con lo recogido. Termina siempre con una línea JSON (exit 1 si no es `ok`):

```json
{"ok": false, "prueba": true, "ms": 5100, "errores": ["NullReferenceException: x"], "objetos": {"Tablero": true}, "captura": "Library/NomosVivo/capturas/<id>-prueba.png"}
{"ok": false, "error": "ya_en_play"}
```

- `error`: `ya_en_play` (la persona ya está en Play: no se la saca), `no_compila`, `editor_cerrado` o `vivo_timeout`.
- `ok` es `false` si hay algún error de consola o falta algún objeto.
- Se registra como un paso con `prueba: true` y hash `sha-256("prueba:" + id)` (nunca `paso_repetido`); al cerrarse
  lleva `ok`, `errores` (como mucho 10, de 300 caracteres) y `objetos`, y la `actividad` los devuelve.
- `POST /tasks/<id>/hecha` responde además `aviso: "sin_probar"` si la tarea es directa, el proyecto es de Unity y
  después del último paso `hecho` de esa tarea que cambió algo no hay ninguna prueba con `ok: true`. No bloquea:
  `nomos task hecha` lo dice en stderr («Sin probar: no hay ninguna prueba después del último cambio»).

## Tareas directas

En un proyecto sin workers (Unity) toda tarea es **directa** (`directa: 1` en `GET /tasks`; `0` en las demás): nace
**en cola** (`pendiente`) y la lleva su turno de tarea cuando alguien pulsa Empezar (ver «El chat de una tarea»); el
planificador no la toca. En Unreal, `nomos task create --directa` la deja al director y nace en `implementando` («La lleva
Nomos»). Al arrancar en Unity, las que esperaban worker (`pendiente`, `preparada`) pasan a directas en cola, y una directa
en `implementando` sin ninguna run en marcha vuelve a la cola («Vuelve a la cola: nadie la está llevando ahora»). Nada se
cierra solo.

- `nomos task create` no crea una tarea si hay otra abierta con título parecido (mismas palabras, o unas contenidas en las
  otras, sin acentos ni palabras vacías): exit 1 y `{"ok": false, "error": "tarea_parecida", "tarea": {"id", "title", "state"}}`;
  `--aunque-exista` la crea igual. Si la parecida está hecha, la crea y añade `aviso` a su salida.
- `nomos task hecha <id> --resumen "<qué quedó hecho y qué no se probó>"` la cierra.

### `POST /tasks/<id>/hecha`

«Marcar como hecha» del clic derecho. Cuerpo `{"resumen": "…", "por": "persona"}` (los dos opcionales). Vale para una
tarea directa y, en Unity, para cualquiera que no esté hecha ni tenga una run en marcha. Pasa por `cerrando` a `done`
(dos `task.moved`, con `reason` = el resumen o «Marcada como hecha (persona)», enlazados al mensaje del que salió).
Respuesta `200` con la tarea. Ya hecha, de worker en Unreal o con una run viva: `409 {"error": "invalid_transition"}`.

## El chat de una tarea

Plan y palabras de Richard en `docs/plan-tarea-chat.md`: el chat general orquesta y cada tarea es un chat. Lo implementa
`service/src/tarea-turno.ts`.

### El turno de tarea

- Una tarea directa la lleva un **turno de tarea**: una run con `role: "tarea"` y `taskId` de la tarea, lanzada con el mismo
  lanzador que el director (`terminalCreate` en la raíz del juego, `claude --session-id <uuid> "Eres el agente de una tarea
  de Nomos: lee .nomos/tareas/<id>.md y haz lo que dice"`) y sondeada con el mismo bucle (`sondearTurno` en `director.ts`,
  cada 2,5 s). Su encargo sale de `skills/nomos/references/brief-tarea.md`: la spec, los criterios, lo ya hecho en esa tarea
  (pasos, pruebas, archivos) y su chat.
- **Uno a la vez**: hay un editor y una carpeta `Assets/`. Pedir otro con uno en marcha lo deja «siguiente»
  (`tasks.siguiente_at`) y arranca al cerrarse el que está (el tick del planificador, sin IA). En pausa no arranca ninguno.
- **Ninguna IA espera**: el agente termina su turno; un mensaje a su chat o Empezar lo relanzan.
- **Tope propio**: `config.tarea.maxMinutos` (120 por defecto), no los 20 min del director. Al pasarlo, la run queda
  `failed` y la tarea vuelve a la cola con «Se le acabó el tiempo de su turno (N min); iba por: …».
- Al cerrarse sin `nomos task hecha`, la tarea vuelve a `pendiente` con una línea de por qué: «Parada por la persona; iba
  por: …», «Terminó su turno sin cerrarla: <lo último que dijo>», y «. Dejó a medias en el editor: «paso»» si un paso suyo
  quedó en `ahora`. Si lo último que dijo acaba en «?», la tarea **te espera**: `wait_reason` «Te pregunta: …», cuenta en
  `teEsperan.preguntas` y `teEspera: true`; escribirle lo quita.
- El chat general lo anuncia en el mensaje del que salió la tarea, con `avisos[].taskId`: `tarea_hecha` (««X» está
  hecha.»), `tarea_pregunta` (««X» te pregunta algo en su chat.») y `tarea_cola` (««X» volvió a la cola: …»). Parar a mano
  no avisa. `run.finished` de un turno de tarea lleva `rol: "tarea"` y no despierta al director.

### Rutas

| Ruta | Qué hace |
|---|---|
| `POST /tasks/<id>/empezar` `{por?}` | Pide su turno: `200 {"turno": "arrancando" \| "trabajando" \| "siguiente"}`. Hecha o no directa: `409 invalid_transition`. |
| `POST /tasks/<id>/parar` `{por?}` | Trabajando: el siguiente sondeo (al momento) cierra su terminal; `200 {"turno": "trabajando", "parando": true}`. Siguiente: deja de esperar, `{"turno": null, "parando": false}`. |
| `GET /tasks/<id>/chat` | `{taskId, turno, agente: {runId, nombre, color, desde} \| null, ahora, items}` |
| `POST /tasks/<id>/mensajes` `{text, origin?}` | `201 {messageId, seq, turno}`. Con su agente trabajando, el siguiente sondeo se lo escribe en el terminal («Mensaje de la persona en el chat de esta tarea: …») y lo da por leído; si no, pide su turno. `origin`: `web`, `unreal`, `unity` o `director` (el orquestador reenvía). |

- `GET /tasks` y `GET /tasks/<id>` traen `turno` (`trabajando`, `arrancando`, `siguiente` o `null`). Con su agente
  trabajando, `ahora` es su línea viva; en cola, por qué volvió («Parada por la persona; iba por: …») o «En cola».
- Los mensajes de una tarea van en `messages.task_id` (migración suave, `migrateTareaChat`): `GET /messages` no los trae,
  no despiertan al director ni cuentan como pendientes.
- CLI: `nomos task empezar <id>`, `nomos task parar <id>`, `nomos task escribir <id> --text "…"` (o `--file`).

### `items` del chat, en orden

```json
{"at": "…", "tipo": "mensaje", "texto": "Más grande el título", "id": "…", "de": "persona", "leido": true}
{"at": "…", "tipo": "agente", "texto": "Hago el menú con Loro Kit.", "nombre": "Nora", "color": "#4A90E2"}
{"at": "…", "tipo": "archivo", "texto": "Nora escribió Assets/UI/Menu.cs", "archivo": "Assets/UI/Menu.cs", "nombre": "Nora", "color": "#4A90E2"}
{"at": "…", "tipo": "paso", "texto": "coloco el menú", "paso": {Actividad: la misma de `actividad`, con capturas, prueba y errores}}
{"at": "…", "tipo": "estado", "texto": "Parada por la persona; iba por: Leyendo Menu.cs"}
```

### La línea viva sale del servicio

Cada sondeo lee lo nuevo de la **transcripción** de su sesión (`~/.claude/projects/<raíz del juego>/<sessionId>.jsonl`, la
misma que da los tokens; `CLAUDE_CONFIG_DIR` la mueve), solo líneas completas y desde el último byte leído (`tByte`):

- cada texto del agente → evento `tarea.dice {taskId, runId, texto}` (sale en su chat como `agente`);
- cada `Write`/`Edit`/`MultiEdit` → `tarea.toca {taskId, runId, archivo, accion}`;
- cada herramienta → la línea viva: «Leyendo X.cs», «Mirando la captura X.png», «Dando un paso en el editor: <texto>»,
  «Probando el juego en Play», «Buscando «x» en el código», «Ejecutando: …»; al llegar su resultado o un bloque de
  pensamiento, «Pensando · lo último: <lo anterior>».
- Más de 10 s sin nada nuevo, la línea lleva su cuenta («Pensando · lo último: Leyendo X.cs · 14 s»; «Arrancando Claude
  Code · 12 s» antes de la primera línea): nunca un «pensando» mudo. `GET /vivo/agentes` da esa misma línea en `ahora`.

Por qué la transcripción y no el terminal: es JSON por líneas con cada texto y cada herramienta con sus argumentos, igual
con Orca que con el lanzador por proceso; el terminal es una TUI con colores y marcos que habría que adivinar. Así el
agente no tiene que narrar con órdenes extra.

## Te esperan

Un solo sitio cuenta lo que espera a la persona (`teEsperan` en `service/src/ahora.ts`):

- `GET /status` → `"teEsperan": {"total": 3, "decisiones": 1, "aprobaciones": 1, "preguntas": 1}`: Decisiones abiertas,
  aprobaciones `pending` y bloques `pregunta` sin contestar de la última respuesta de cada mensaje.
- `GET /tasks` → cada tarea con `teEspera: true` si tiene una Decisión abierta o una aprobación pendiente: va en «Te esperan»,
  no en «En revisión». El contador de la ventana es `teEsperan.total`.

## `nomos existe <palabras…>`

Qué hay ya con ese nombre. Compara sin espacios, signos ni acentos («Tetris 3D» = «Tetris3D»). Una línea JSON, 20 por lista como mucho:

```json
{"q": "tetris3d", "hay": true,
 "archivos": [{"ruta": "Assets/Scripts/Tetris3D.cs"}, {"ruta": "Assets/Scripts/Juego.cs", "clase": "Tetris3DPieza"}],
 "escena": {"mirada": true, "escena": "Assets/Scenes/Main.unity", "en": 1763950000.5, "objetos": [{"ruta": "Juego/Tetris3D", "componentes": ["Tetris3D"]}]},
 "tareas": [{"id": "…", "titulo": "Tetris 3D simple", "estado": "done", "directa": true}],
 "pasos": [{"at": "…", "texto": "creo el tetris", "cambios": {"creados": ["Tetris3D"], "modificados": [], "borrados": []}}]}
```

- Archivos: `Assets/` en Unity, `Source/` y `Content/` en Unreal, sin `Library`, `Temp`, `Intermediate`, `Saved`, `obj`,
  `Logs`, `Binaries`; por nombre o por `class`/`struct` declarada en `.cs`, `.h`, `.hpp`, `.cpp`.
- Escena (solo Unity): de `Library/NomosVivo/escena.json`, que escribe el paquete al abrir o cambiar la escena y tras cada paso:

  ```json
  {"escena": "Assets/Scenes/Main.unity", "objetos": [{"ruta": "Padre/Hijo", "componentes": ["Tetris3D"]}], "en": 1763950000.5}
  ```

  `ruta`: jerarquía con `/`; `componentes`: nombres de tipo (sin `Transform`); `en`: segundos Unix. Sin archivo:
  `{"mirada": false, "motivo": "…"}`.
- Tareas abiertas y cerradas por título; pasos hechos en las últimas 24 h por texto o cambios, sin los que la persona
  deshizo (`vivo.deshecho`).
- `hay`: algún archivo, tarea u objeto de la escena. Con la escena mirada, los pasos no cuentan: son historia (el objeto
  pudo deshacerse o borrarse a mano) y manda lo que hay ahora en ella.

## Reglas de la persona

Nomos aprende lo que la persona le corrige dos veces (`service/src/reglas.ts`, tabla `reglas`). El director anota cada
corrección en su turno; reconocer que dos son «lo mismo» lo hace él, con la sección «Correcciones anotadas» del brief. El
servicio solo cuenta y pregunta. Estados: `anotada` → (segunda vez) `propuesta` → `activa` o `rechazada`.

- `POST /reglas/correccion {texto?, reglaId?, cita, messageId?}` → `201 {id, veces, estado, propuesta}`. Sin `reglaId`
  crea una `anotada`; con él suma una vez. La segunda vez de una `anotada` la pasa a `propuesta` y publica en el mensaje
  (`messageId`, o el último leído en 15 min) un `reply.published` con «Esto me lo has corregido dos veces. ¿Lo guardo
  como regla del proyecto?» y un bloque `regla`. Una `propuesta`, `activa` o `rechazada` solo suma veces.
- `POST /reglas/<id> {estado: "activa" | "rechazada"}` → `200 {id, estado}`: lo que contesta la persona. No crea mensaje ni
  despierta al director. Reescribe `<juego>/docs/nomos-reglas.md` (una viñeta por regla activa con su cita más reciente;
  sin ninguna, el archivo no existe). Los workers lo leen (brief de worker) y el brief del director lleva «Reglas de esta
  persona».
- `DELETE /reglas/<id>` → `200 {id, estado: "rechazada"}`: quitar una regla es rechazarla (no se vuelve a proponer).
- `GET /reglas` → `{activas: [{id, texto, veces, cita}], propuestas: [...]}`. La ventana de Equipo pinta las activas al
  final, con «Quitar regla» en el clic derecho.
- Errores: `invalid_cita`, `invalid_regla` (falta `texto`), `invalid_estado` (400); `unknown_regla`, `unknown_message` (404).
- CLI: `nomos regla anotar "<la regla en una frase>" --cita "<palabras de la persona>" [--mensaje ID]`,
  `nomos regla anotar --id <reglaId> --cita "…"`, `nomos regla lista`, `nomos regla quitar <id>`.

## Los assets que ya tiene la persona (Unity)

Nomos no entra a la Asset Store (sus términos, §3.3, prohíben el acceso automatizado): ni busca, ni añade a la cuenta, ni
descarga. Solo lee la caché local de Unity, `%APPDATA%/Unity/Asset Store-5.x/<autor>/<categoría>/<nombre>.unitypackage`
(`NOMOS_ASSET_STORE` la cambia), y propone con un enlace que abre la persona (`service/src/unity/assets.ts`).

- `nomos unity assets [--json]`: `[{nombre, autor, categoria, mb, ruta, importado, nota?}]`, del más reciente al más
  viejo. `importado`: un `vivo.asset_importado` con ese nombre, o existe `Assets/<nombre>`. `nota`: la ruta de
  `skills/nomos/references/assets/<nombre>.md` si existe.
- `nomos unity importar "<nombre>" [--si] [--tarea ID] [--repetir]`: busca el paquete (sin mayúsculas ni signos; si no hay
  igual, el único que lo contiene) e importa como un paso (texto «Importo <nombre>», hash `importar:<nombre>`, así que
  repetirlo enseguida da `paso_repetido`). Más de 50 MB sin `--si`: `{"ok":false,"error":"pide_permiso","mb":N}` sin tocar
  nada. Otros errores: `asset_desconocido`, `editor_cerrado`, `vivo_timeout`, o el de Unity. Bien:
  `{"ok":true,"importado":"Feel","ms":…,"cambios":{…,"archivos":{"creados":[…]}}}`.
- Cola: trabajo `{id, tipo:"importar", ruta, nombre, runId, texto}`. Unity lo lleva con `NomosImportar` dentro de un paso
  (grupo de Undo, `cambios.archivos` y «Deshacer», que manda lo importado a la papelera) y con el estado en `en-curso.json`
  (importar puede recargar el dominio). Si la recarga corta el paso, el resultado sale sin `cambios`.
- El cierre del paso lleva `asset: {nombre, ruta}`; `POST /vivo/paso` en `hecho` añade el evento
  `vivo.asset_importado {nombre, ruta}`.
- Paquetes gratis de GitHub (`service/src/unity/paquetes.ts`, catálogo curado en `skills/nomos/references/paquetes-unity.md`):
  esto sí se automatiza, porque es el Package Manager con una URL de git. `nomos unity paquetes [--json]` lista el catálogo
  (`{nombre, para, paquete, url, licencia, cambio, estado, instalable, instalado}`; `instalado` = el paquete está en
  `Packages/manifest.json`). `nomos unity paquete "<nombre>" [--si] [--quitar]` añade (o quita) su línea en
  `dependencies` como un paso. Sin `--si`: `{"ok":false,"error":"pide_permiso"}` (instalar código de terceros siempre se
  pregunta). Solo las filas `instalable`; las demás dan `no_instalable` con su `estado`. Otros errores:
  `paquete_desconocido`, `sin_manifest`. Ya instalado: `{"ok":true,"ya":true}`. «Deshacer» del chat no lo cubre: se
  deshace con `--quitar`. Octava columna opcional `Requiere` (nombres de otras filas): se instalan en el mismo paso y la línea
  lleva `requiere: [...]`; `--quitar` no las arrastra. Cada fila trae además `requiere` y `propia` («Para qué» acaba en
  «; propia»); con filas propias el brief añade «Bibliotecas propias: Loro Kit · Fuentes (instalada | sin instalar), …» y manda leer
  `references/biblioteca-<nombre>.md`. `NOMOS_PAQUETES` cambia el archivo del catálogo (pruebas).
- Brief del director (Unity): una sola línea «Assets y paquetes: N assets descargados (importados: …), M paquetes
  instalables en el catálogo (instalados: …); `nomos unity assets` / `nomos unity paquetes`. Úsalos antes de escribir a
  mano lo que ya hacen; para instalar, pregunta».

## Qué tiene que hacer un plugin de motor

1. Encontrar el servicio por `.nomos/service.json`; estados `SinNomos` (no hay `Tools/Nomos`), `Parado`, `Arrancando`, `Listo`.
2. Todas las llamadas asíncronas; con el servicio caído, reintentos a los 2, 5 y 15 s y luego cada 15 s.
3. En el editor de la persona: escribir `latido.json`, consumir `entrada/` y escribir `salida/`; mandar lo que se
   escribe en la ventana con `POST /messages` (`origin` y `contexto`); pedir `GET /vivo/agentes` cada 5 s y encadenar
   `GET /vivo/toques` para dibujar cursores y contornos.
4. En cualquier editor del juego: entre el inicio y el fin de un paso, publicar `POST /vivo/toque` cada 250 ms con lo tocado.
5. Un editor desatendido no escribe latido, no consume la cola y no abre ventana.
