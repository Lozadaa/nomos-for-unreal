# Aceptación: cada tarea es un chat (Unity)

Fecha: 2026-11-25. Rama `tarea-chat`. Plan: `docs/plan-tarea-chat.md`. Protocolo: `docs/vivo-protocolo.md`, «El chat de una tarea».

## Lo que quedó hecho

- **Servicio** (`service/src/tarea-turno.ts`): turno de tarea (run con `role: "tarea"`), uno a la vez, con el mismo lanzador
  y el mismo bucle de sondeo que el director (`sondearTurno`, extraído de `director.ts`). Empezar, Parar, «siguiente», tope
  propio (`tarea.maxMinutos`, 120), relanzar con un mensaje a su chat, pregunta final → «Te esperan». Mensajes por tarea
  (`messages.task_id`, migración suave) que el chat general no ve y no despiertan al director. La actividad sale de la
  transcripción jsonl de la sesión (no del terminal ni de órdenes extra al modelo).
- **Encargo**: `skills/nomos/references/brief-tarea.md` (nuevo) y el director de Unity pasa a orquestar
  (`nomos task empezar | parar | escribir`). Las tareas de Unity nacen en cola.
- **Ventana de Unity**: Empezar/Parar en la fila, en la cabecera del chat y en el clic derecho; el detalle es el chat de la
  tarea (la misma `NomosConversacion`, con otra fuente), con «Qué pide y cuándo está hecha» plegado, lo que dice su agente,
  cada paso con su antes/después, cada prueba, cada archivo, tus mensajes y la línea viva. El chat general anuncia lo de
  una tarea con un chip que lleva a su chat.
- **Presencia**: por qué Richard no veía el cursor, y arreglo (abajo). Marca en la jerarquía con el nombre del agente.

## Por qué no se veía el cursor

Cada paso de Unity termina borrando su script (`Assets/Editor/NomosPasos/Paso_<id>.cs`); eso recompila y recarga el
dominio, y la recarga vaciaba `NomosVivo.Agentes` (memoria estática). El cursor y las cajas desaparecían uno o dos segundos
después del toque, casi siempre antes de que el editor volviera a pintar. Además el director de antes casi no daba pasos
(pedía confirmación). Arreglo: el último toque de cada agente se guarda en `SessionState` y vuelve tras la recarga, con
sus segundos de visibilidad empezando otra vez. El mismo problema cerraba el chat de la tarea abierta: ahora también se
reabre solo.

## Prueba de punta a punta (Unity 6000.6.10f1 con ventana, proyecto nuevo `Documents/Unity Projects/PruebaTareaChat`)

Servicio arrancado desde el worktree (sin `nomos embed`), lanzador por proceso, agentes reales de Claude Code (sonnet).
La ventana se manejó con un mando de prueba (`Tests/Editor/MandoPrueba.cs`) que pulsa los botones llamando a lo mismo que su
clic, abre el chat, escribe y captura.

| Qué | Resultado |
|---|---|
| Chat general: «dale, empieza la del cubo» (punto 6) | El director arrancó la tarea sin pedir confirmación: en marcha a los **29 s**; contestó «Empecé «Cubo rojo en el centro»…». |
| Línea viva (punto 4) | Cambió sola cada pocos segundos: «Mirando qué hay ya en el proyecto», «Dando un paso en el editor: Creo un cubo rojo en (0, 1, 0)», «Probando el juego en Play», «Pensando · lo último: …», «Escribiéndote en el chat». |
| Chat de la tarea (punto 3) | Pasos con capturas y el objeto creado, la prueba («Probé el juego 5 s: sin errores»), lo que dijo el agente y el cierre con `nomos task hecha`. |
| Empezar desde la fila (punto 1) | Trabajando a los **3 s**. |
| Escribirle a mitad y Parar (puntos 2 y 3) | Parada en **1 s**; volvió a la cola con «Parada por la persona; iba por: Probando el juego en Play». |
| Volver a empezarla | Arrancó en 4 s; el agente leyó en su encargo el mensaje de antes («Hazla un poco más grande, de 1,5 m») y lo hizo. |
| Presencia (punto 5) | El toque de un paso real llega al editor y se pinta ~5 s; tras una recarga de dominio forzada vuelve (`SessionState`). |

Capturas en `docs/capturas/tarea-chat/`:

- `01-lista-400.png`: lista a 400 px; título largo recortado con «…», estado y Empezar sin moverse.
- `02-hallazgo-chat-cerrado-tras-recarga-400.png`: el fallo que encontró la prueba (el chat abierto se cerraba tras un paso); arreglado.
- `03-fila-arrancando-400.png`, `04-fila-trabajando-400.png`: la fila tras pulsar Empezar.
- `05-chat-trabajando-400.png`: el chat con su agente pensando y lo último que hizo.
- `07-chat-parada-400.png`: tras Parar: por qué está en cola, Empezar en la cabecera, el historial.
- `08-chat-tras-recarga-400.png`: el chat sigue abierto tras la recarga de scripts.
- `10-chat-hecha-900.png`: a 900 px, la tarea entera (dos turnos, tu mensaje, pasos, pruebas, cierre).
- `11-lista-900.png`, `12-conversacion-general-900.png`: lista y chat general a 900 px.
- `14-escena-cursor.png`: cursor con etiqueta y lo que hace, y la caja sobre el objeto tocado.

## Pruebas

- `npm test`: 1248 de 1250. Los 2 que fallan cambian en cada tanda (esta vez `stall-review` y `worker-opencode`; en la
  anterior, `cli-worker` y `robustness`), son de plazos bajo carga y pasan corridos solos. Nuevas en `tests/service/tarea-turno.test.ts` (10): empezar y parar,
  segunda tarea «siguiente», mensaje a una tarea parada que la relanza y mensaje a mitad, mensaje entregado que no llegó a
  leer (lanzador por proceso), tope de tiempo, transcripción → chat y línea viva, pregunta → te espera, pausa, migración sobre
  una base antigua, y paso enlazado al mensaje de su tarea. `tests/vivo-directa.test.ts` actualizado (nacen en cola).
- Unity (`-runTests` EditMode en el proyecto de prueba): 70 pruebas; 5 nuevas en `Tests/Editor/TareaChatTests.cs`.

## Lo que no se pudo probar, dicho en llano

- **No se probó con el ratón de verdad.** Esta sesión no tiene control del escritorio: los botones se pulsaron llamando a
  su acción (lo mismo que hace el clic), no moviendo el ratón. La mano en lo pulsable sí la comprueba la prueba de siempre.
- **La marca de la jerarquía no se vio en una captura.** El mando no encontró la ventana de jerarquía de 6000.6 para
  capturarla; la marca está cubierta solo por la prueba unitaria (`Presencia_ElToqueSobreviveALaRecargaYMarcaLaJerarquia`).
- **La captura del cursor es con un toque publicado a mano** (por eso el agente sale como «Agente», en gris): con el paso
  real el editor está compilando justo esos segundos y el mando no puede capturar mientras compila. Con el paso real se
  comprobó por su estado (el agente activo sobre `CuboRojo` unos 5 s), no por imagen.
- **Ventana a 400 px y 900 px**: comprobado en capturas y midiendo la fila (el lado derecho no se sale); no se probó con
  el agente trabajando a 900 px.
- **Orca**: solo se probó el lanzador por proceso. Con Orca, un mensaje a mitad se escribe en el terminal de Claude Code y lo
  coge al momento; con el proceso espera a que acabe el `claude -p` en curso (si el turno se cierra antes, el mensaje
  vuelve a «sin leer» y relanza la tarea).
- **Tarea sin mensaje de origen**: si una tarea no salió de un mensaje del chat (en la prueba las creé por la API), el chat
  general no tiene dónde anunciar «está hecha»; en uso normal el director la crea desde un mensaje.
- **Unreal**: el servicio comparte el código, pero la ventana de Unreal no entra en este plan y no se tocó ni se probó.

## Decisiones tomadas por el camino

- Rol del turno: `tarea`. Tope por defecto: 120 min.
- La actividad sale de la transcripción jsonl de Claude Code y no del terminal: es JSON por líneas con cada texto y cada
  herramienta con sus argumentos, igual con Orca que con proceso; el terminal es una TUI con colores y marcos.
- Un paso con `--tarea` se enlaza al mensaje del que salió esa tarea (no al último que leyó el director): el chat general
  enseña una línea por pedido y el detalle va al chat de la tarea.
- Deshacer un pedido entero sigue en el chat general (por mensaje); en el chat de la tarea no hay botón Deshacer (Ctrl+Z
  del editor sigue valiendo).
