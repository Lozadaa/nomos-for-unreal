# Componentes en las respuestas de Nomos

Palabras de Richard (2026-11-24): «quiero que el chat de respuesta la IA pueda mandar componentes como respuesta; a veces un mensaje no es suficiente: también un preguntas y respuestas en radio button, un card tipo una tarea seleccionable que te lleve a la tarea, y pueden ser muchos más componentes».

Una respuesta de Nomos deja de ser solo texto: es un texto corto y, si hace falta, una lista de **bloques**. Cada bloque es un componente que la ventana dibuja de forma nativa (Unity ahora, Unreal y el panel web después). El catálogo es cerrado y lo valida el servicio: la IA elige entre lo que existe, no inventa componentes.

## Cómo viaja

- La IA responde con `nomos reply <messageId> --bloques <archivo.json> -- '<texto>'`, o por `POST /messages/<id>/reply {text, bloques}`.
- `text` es obligatorio siempre: una frase que se entiende sola. Es lo que enseña quien todavía no sabe dibujar bloques (el panel web, un plugin viejo) y lo que lee un lector de pantalla.
- `bloques` es una lista de 1 a 6 objetos `{tipo, id, …}`. `id` es corto y único dentro de la respuesta (`"b1"`).
- El servicio rechaza con `400 invalid_bloque` y un mensaje que dice cuál y por qué: tipo que no existe, campo que falta, una tarea o decisión que no existe, más de 6 bloques. La lista de tipos válidos va en el error, para que la IA corrija a la primera.
- `GET /messages` devuelve cada respuesta como `{text, at, bloques}`; un bloque contestado trae además `respuesta`.
- Un bloque que la ventana no conoce se dibuja como una línea en `faint`: «Esta versión no sabe mostrar esto», y debajo el `text` de la respuesta ya lo cubre.

## Cómo se contesta un bloque

Pulsar en un bloque que pide algo (`pregunta`, `opciones`) llama a `POST /messages/<id>/bloques/<bloqueId>/respuesta {elegidas: [ids], texto?}`. El servicio:

1. guarda la respuesta en el bloque (queda contestado y bloqueado; no se contesta dos veces);
2. crea un mensaje de la persona con el texto de lo elegido («Cámara fija») y `respondeA: {messageId, bloqueId, elegidas}`;
3. ese mensaje despierta al director como cualquier otro, por evento.

Nadie espera escuchando: la IA terminó su turno al preguntar y vuelve a arrancar cuando llega la respuesta, con la pregunta y lo elegido en su brief.

## Catálogo, versión 1

| Tipo | Para qué | Campos |
|---|---|---|
| `texto` | Un párrafo más, con Markdown, entre otros bloques | `md` |
| `tarea` | Tarjeta viva de una tarea; un clic lleva a ella | `taskId` |
| `pregunta` | Una pregunta con opciones de botón de radio, o casillas si se puede elegir varias | `pregunta`, `opciones: [{id, etiqueta, detalle?, recomendada?}]` (2 a 6), `varias?`, `libre?` (añade un campo «Otra cosa») |
| `opciones` | Respuestas rápidas en chips: pulsar una la envía como mensaje | `opciones: [{id, etiqueta}]` (2 a 5) |
| `pasos` | Un plan o un avance, como lista con marcas | `titulo?`, `pasos: [{texto, estado: 'hecho' \| 'ahora' \| 'pendiente', id?, taskId?}]` (2 a 8). Un paso con `taskId` (la tarea tiene que existir) sale en `GET /messages` con `estado` al día: tarea `done` → `hecho`; en marcha (`implementando` a `cerrando`) → `ahora`; `pendiente`/`preparada` → el que puso la IA |
| `objeto` | Algo de la escena o del nivel; un clic lo encuadra y lo selecciona | `ruta`, `etiqueta` |
| `imagen` | Una captura o una imagen del proyecto, con pie; un clic la abre grande | `ruta` (dentro del proyecto) o `artifactId`, `pie?` |
| `codigo` | Un trozo de código o un archivo; un clic lo abre en el editor de código | `texto?` y `lenguaje?`, o `ruta` y `linea?` |
| `decision` | Una Decisión de Nomos, contestable ahí mismo | `decisionId` |
| `aprobacion` | Algo listo para aprobar, con Aprobar y Pedir cambios | `approvalId` |
| `prueba` | Algo jugable listo: la ventana dibuja «Probar ahora» y entra en Play (no pide nada al servicio) | `titulo`, `objetivo?` (qué probar), `rutaObjeto?` (lo que encuadra al entrar) |
| `aviso` | Algo que la persona tiene que saber o hacer | `nivel: 'info' \| 'atencion' \| 'error'`, `texto`, `accion?: {etiqueta, orden}` con `orden` entre `iniciar`, `seguir`, `recargar`, `reintentar` |
| `regla` | Lo publica Nomos solo, nunca la IA: a la segunda corrección de lo mismo propone guardarlo como regla del proyecto. `bookmark-plus`, la regla y la cita más reciente; «Guardar regla» (principal) y «No» contestan con `POST /reglas/<reglaId>` sin despertar al director, y la tarjeta se pliega a «Regla guardada» (`circle-check`) o «No se guarda» (`faint`) | `reglaId` (la regla tiene que existir). En `GET /messages` trae `texto`, `estado` (`propuesta`, `activa`, `rechazada`) y `cita` al día |
| `ajuste` | Un valor de tanteo que la persona mueve en vivo: etiqueta y cifra (mono, con su unidad) en una fila, debajo un deslizador a todo el ancho (o un `ColorField`) y el chip del objeto. Escribe en el objeto mientras se arrastra (un arrastre es un solo Ctrl+Z); a los 600 ms del último cambio, `POST /messages/<id>/bloques/<bloqueId>/ajuste {valor}` (evento `message.block_adjusted`), que no crea mensaje ni despierta al director: lo lee en su siguiente brief («La persona dejó Campo de visión en 52»). El valor inicial es el del objeto. Clic derecho: «Volver al valor inicial». Si el objeto o la propiedad no valen, el control sale apagado al 40 % con el motivo | `rutaObjeto`, `parametro` (`camara.campo`, `camara.tamano`, `luz.intensidad`, `luz.alcance`, `luz.color`, `posicion.x`, `posicion.y`, `posicion.z`, `rotacion.y`, `escala`, `audio.volumen`, `material.color`, o `prop:<Componente>.<propiedad>`), `etiqueta`, `min` < `max` si es número, `paso?`, `unidad?`; un color no lleva `min`, `max` ni `paso` (una `prop:` sin rango puede ser un color). En `GET /messages` trae `valorActual` (número o `#RRGGBB`) si la persona lo movió |
| `comparacion` | Antes y después de un cambio: dos capturas con un divisor que se arrastra; un clic abre la de ese lado grande | `titulo?`, `antes: {ruta, pie?}`, `despues: {ruta, pie?}` (rutas dentro del proyecto, como `imagen`) |
| `asset` | Un asset de la Asset Store que Nomos propone (Nomos no entra a la tienda: el clic lo da la persona). `package` en la columna del control, nombre, autor y motivo; «Abrir en la tienda» abre la `url` en el navegador y el clic derecho tiene «Abrir Package Manager». Ya descargado y sin importar, el botón pasa a «Importar», que abre la ventana de importación de Unity con ese paquete (lo confirma la persona); importado, se pliega a «Ya está en el proyecto» | `nombre`, `autor`, `url` (empieza por `https://assetstore.unity.com/packages/`), `motivo`. En `GET /messages` trae `descargado` (está en la caché de Unity, con su `ruta`) e `importado` al día |

Ejemplo, tras «hazme un tetris»:

```json
{
  "text": "Antes de empezar, dime cómo quieres la cámara.",
  "bloques": [
    {"tipo": "pregunta", "id": "b1", "pregunta": "¿Cómo se ve el tablero?",
     "opciones": [
       {"id": "frente", "etiqueta": "De frente", "detalle": "Como el clásico, plano", "recomendada": true},
       {"id": "tres-cuartos", "etiqueta": "En tres cuartos", "detalle": "Se nota que es 3D"},
       {"id": "cenital", "etiqueta": "Desde arriba"}]},
    {"tipo": "pasos", "id": "b2", "titulo": "Lo que voy a hacer",
     "pasos": [{"texto": "Tablero y piezas", "estado": "ahora"}, {"texto": "Caída y giro", "estado": "pendiente"},
               {"texto": "Filas y puntos", "estado": "pendiente"}]}
  ]
}
```

## Cuándo usa la IA cada uno

Va en `skills/nomos/references/componentes.md`, que el director lee:

- Si la respuesta cabe en una frase, solo texto. Un bloque tiene que ahorrarle algo a la persona: leer, escribir o buscar.
- Para elegir entre pocas opciones conocidas, `pregunta`, no una lista escrita a la que hay que contestar tecleando. Una sola pregunta por respuesta.
- Al crear o nombrar una tarea, su bloque `tarea`, no su título entre comillas.
- Al tocar o nombrar algo de la escena, su bloque `objeto`.
- Al proponer un plan de más de dos pasos, `pasos`; y al avanzar, la misma lista con las marcas al día.
- Lo que solo puede resolver la persona (sin sesión, en pausa), `aviso` con su acción.
- Al terminar algo jugable, `prueba`, en vez de escribir «dale a Play».
- Si un paso de Unity trae `capturas` y el cambio se ve, `comparacion` con esas dos rutas.

## Cómo se añade un componente

1. Una fila en la tabla de arriba y su validación en `service/src/vivo/bloques.ts`.
2. Su dibujo en cada ventana (`unity/com.nomos.live/Editor/Bloques/`, `plugin/NomosLive/…/Bloques/`), un archivo por tipo.
3. Una línea en «Cuándo usa la IA cada uno» y un ejemplo en `componentes.md`.
4. Su captura en `docs/capturas/vivo/`.

Candidatos para la versión 2, sin hacer: comparar dos variantes lado a lado, una perilla (deslizador de un valor del juego) y una tabla corta.

## La actividad bajo el mensaje

No es un componente (no lo manda la IA): la ventana la pinta con `actividad` de `GET /messages` (docs/vivo-protocolo.md).
Una línea viva con la última acción; «N cambios» despliega el historial de pasos y tareas.

- **Deshacer:** si el mensaje tiene algún paso `hecho` sin deshacer y ninguno en `ahora`, a la derecha de «N cambios» va
  un botón `undo-2` «Deshacer» (tooltip: «Deshace todo lo que hizo Nomos por este mensaje (N pasos)»). Deshace en el
  editor (`NomosDeshacer`) y luego avisa con `POST /vivo/deshecho`; ninguna IA interviene. Si la persona hizo cambios
  después, no toca nada y la línea viva dice 6 s en `attn` «Hiciste cambios después: deshazlos primero con Ctrl+Z».
- **Deshecho:** en el historial, el paso sale tachado en `faint` con `undo-2`; si se deshizo el pedido entero, la línea
  viva dice «Deshecho · N pasos» (y cuántos archivos fueron a la papelera, si los hubo).
