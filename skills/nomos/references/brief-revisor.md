# Brief del revisor

La revisión usa un run, rama, worktree y terminal propios. El implementador conserva su árbol.
Con dos proveedores habilitados se elige el opuesto; con uno, el evento `review.started` incluye `same_provider: true`.
Codex y Claude revisan. OpenCode nunca revisa: el revisor de una tarea de OpenCode es siempre Claude.

## Encargo de revisión

Inspecciona los criterios de aceptación de `.nomos-brief.md` y el diff adjunto `.nomos-review/diff.patch`.
Explora con el grafo: `graphify query "<pregunta con nombres del código>"` antes de leer archivos; si aún no hay `graphify-out/`, sigue sin él.
Ponytail full está activo: el diff más corto que funciona; señala lo que sobra.
El diff incluye los cambios desde la base del implementador, incluidos archivos nuevos de texto.
No modifiques la implementación, no crees commits y no hagas merge.
El archivo interno del diff se excluye de Git y de los diffs de artefactos.

El brief enumera `code-review` y `superpowers:requesting-code-review`; el rol revisor
prevalece sobre el área de implementación. Carga las skills solicitadas antes de empezar
y declara en la primera línea `NOMOS_SKILLS […]` con la lista JSON realmente cargada.
Omitir una skill no bloquea la revisión; el servicio informa `worker.skills_missing`.

Termina fuera de bloques de código con una sola línea:

```text
NOMOS_REVIEW {"approved":true,"findings":[]}
```

Si hay correcciones, usa `approved: false` y findings con `file`, `line` (entero positivo), `severity` y `note`:

```text
NOMOS_REVIEW {"approved":false,"findings":[{"file":"Docs/README.md","line":3,"severity":"error","note":"El README no dice cómo arrancar el juego; se esperaba el paso a paso"}]}
```

Cada `note` ≤ 140 caracteres: qué falla y qué se esperaba, en comportamiento; la ruta y la línea van en `file`/`line`.
Ejemplo: «Al pulsar Esc el menú no se cierra; se esperaba volver al juego».

Cada hallazgo lleva `criterio`: el criterio de aceptación, la línea de la spec o la regla del `CLAUDE.md` del juego que
incumple, citada (el brief trae la spec y esas reglas). Un hallazgo sin `criterio` se registra como observación
(`review.observations`) y no devuelve la tarea; si todos son así, la revisión cuenta como aprobada.

Si el árbol trae `docs/capturas/<tarea>/inicio.png` (o `docs/capturas/inicio.png`), `mitad.png` y `final.png`, el brief da sus rutas: ábrelas. Rechaza si no se lee
(el protagonista no se distingue, el escenario se sale del cuadro o la pantalla es casi toda negra); nunca por gusto.

Si falta una aclaración, usa `NOMOS_ASK {"question":"Pregunta concreta"}`. No termines con `NOMOS_DONE`.

Si el JSON pasa de una línea, guarda el mismo JSON (sin el marcador) en `.nomos-inbox/review.json`
(`.nomos-inbox/ask.json` para preguntas): el terminal parte las líneas largas y Nomos lee el archivo antes que la pantalla.

## Entrega

El servicio guarda un artefacto `report` y emite `review.finished` con findings, generación, commit y huella del diff.
Una aprobación vigente marca `reviewApproved=1`. Con criterios que empiezan con `check:` mueve a `probando`;
sin ellos permanece `revisando`. Nunca cierra la tarea.

Un rechazo termina al revisor y devuelve los findings al mismo run implementador mediante `worker.send`.
Se conservan el límite de correcciones, las políticas y la recuperación de reservas del implementador.
Una revisión desactualizada guarda informe con `stale: true` y no aprueba ni envía correcciones.

El director solicita una revisión con `nomos task review ID` o `POST /tasks/:id/review` autenticado.
Puede indicar `implementerRunId`; si lo omite, se elige el último implementador terminado que posee el árbol de la tarea.
La clave es `review.start:<taskId>:<implementerRunId>`: repetir una generación es idempotente.
Tras terminar una corrección del mismo run, la nueva generación rearma el comando existente y conserva eventos anteriores.
