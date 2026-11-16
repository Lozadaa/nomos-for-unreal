# Menos vueltas por tarea — plan de implementación

> **Para quien lo ejecute:** sigue el plan tarea a tarea con superpowers:executing-plans. Cada paso lleva casilla (`- [ ]`).

**Objetivo:** una tarea deja de rebotar entre «implementando» y «revisando»: integrar no necesita manos, un worker que termina entrega, y la revisión visual no devuelve tareas por falsos fallos.

**Arquitectura:** tres frentes sobre lo que ya existe: la integración (`handlers/integrate.ts`, `integration/`), la entrega del worker (`handlers/worker-markers.ts`, `worker-deliver.ts`, `worker-send.ts`) y las comprobaciones visuales (`checks/`, `handlers/ui-cycle.ts`, `review-start.ts`).

**Tecnología:** Node ≥ 25, `node --test`, Git por `execFile`. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, sección «Fase 3 · Menos vueltas por tarea».

## Los números que hay que mover (Elsefall, 11–16 nov 2026, 170 tareas)

| Qué | Cifra |
|---|---|
| Runs de implementación: entregados / fallidos / cancelados | 100 / 121 / 27 |
| Fallidos por «El worker terminó 3 turnos sin entregar» / `terminal_handle_stale` | 36 / 34 |
| Workers que acabaron sin marcador (`worker.ended_without_marker`) | 155 |
| `worker.send` fallidos por `invalid_worker_state` | 25 |
| Integraciones: bien / fallidas | 61 / 102 |
| Fallidas por «Commits no recuperables en main» | 46 |
| Fallidas por «Falló la recomprobación sobre la rama objetivo» | 20 |
| Fallidas por cambios locales en la copia de integración | 13 |
| Conflictos en `docs/hecho.md` / en PNG de capturas | 11 / 2 |
| Avisos `review.needs_main` (devolver al worker solo para fusionar main) | 207 en 128 tareas |
| Comprobaciones falladas: `umg` / `imagen` | 108 / 44 |
| Decisiones «Máximo de correcciones» / «QA de UI sin mejora medible» | 128 / 66 |
| Líneas base de captura propuestas / rechazadas | 269 / 252 |
| `review.start` fallidos (`invalid_review_target`, `invalid_review_snapshot`) | 47 |

## Restricciones globales

- Trabaja solo en este worktree (`nomos-wt/menos-vueltas`, rama `menos-vueltas`). No toques main, otros worktrees ni ningún juego.
- No arranques servicios sobre datos reales ni Unreal; usa los temporales y falsos de la suite. No imprimas tokens.
- Sin `git push` ni fusión. Un commit por tarea, en español. `npm test` en verde antes de cada commit.
- No toques `runner.ts`, `recovery.ts`, `retention.ts`, `clean.ts`, `scheduler-admission.ts`, `handlers/finalize.ts`, `handlers/review-finish.ts`, `server.ts`, `guardian.ts` (rama `siempre-levantado`), ni `panel/` (rama `panel-po`), ni `adapters/unreal-*.ts` y `checks/build.ts` (rama `maquina-reglas`). En `config.ts`, `cli.ts`, `migrations.ts` toca lo mínimo.
- Nunca se descarta ni se cancela trabajo hecho por un worker. Ante la duda, se conserva la rama y se abre Decisión.

## Foco de revisión

1. Limpiar la copia de integración jamás toca la copia de trabajo de una tarea ni el checkout principal del juego.
2. «Dar por entregado» sin marcador nunca ocurre si la rama no tiene commits nuevos o no compila.
3. La fusión automática de main se aborta entera (`git merge --abort`) ante cualquier conflicto; no deja la copia a medias.
4. Una comprobación visual repetida que falla dos veces cuenta como un solo fallo, no dos vueltas.
5. Un hallazgo del revisor sin cita de la spec no bloquea, pero queda registrado y visible.

---

### Tarea 1: averiguar «Commits no recuperables en main»

**Archivos:** `docs/investigacion-commits-no-recuperables.md`; prueba que lo reproduzca en `tests/service/` junto a las de integración.

- [ ] **Paso 1:** localiza dónde se emite ese texto y qué condición lo dispara. Reprodúcelo en una prueba con repos temporales. Hipótesis a comprobar (no dadas por ciertas): main avanzó por una integración hecha fuera de Nomos (`git push origin HEAD:main` desde otra copia); la copia de integración está en `detached HEAD` sobre un commit viejo; se compara contra `main` local sin `fetch`.
- [ ] **Paso 2:** escribe la causa en una página, con el arreglo propuesto. Commit `docs: por qué fallaban 46 integraciones`.

### Tarea 2: la integración no necesita manos

**Archivos:** Modifica `service/src/handlers/integrate.ts`, `service/src/integration/workspace.ts`, `service/src/integration/lfs.ts`, `service/src/cli.ts` (registro). Crea `service/src/integration/manual.ts`. Pruebas junto a las existentes.

**Interfaces — produce:**
- `export function limpiarCopiaDeIntegracion(path: string): void` — `git merge --abort` (si procede), `git reset --hard`, `git clean -fd` **solo** dentro de la copia de integración (comprueba que la ruta es la registrada como tal; si no, lanza).
- `export async function fusionarMain(worktree: string, main: string): Promise<{ok: true} | {ok: false; conflictos: string[]}>` — fusiona `origin/<main>` en la rama de la tarea desde el servicio; ante conflicto, aborta y devuelve la lista.
- `nomos task integrar-a-mano <id>` → `integration/manual.ts`: fusiona main en la rama, compila (la comprobación `cpp` existente), empuja a main, marca la tarea `done`, cierra sus runs, reservas y copias por las vías del servicio. Se niega si la tarea tiene un run `running` o una orden de integración o comprobación viva, diciendo cuál.

- [ ] **Paso 1:** pruebas: la copia de integración con cambios locales se limpia antes de fusionar y la integración termina; `review.needs_main` ya no se emite cuando main avanzó sin conflicto (el servicio fusiona y sigue); con conflicto en un `.cpp`, la tarea vuelve al worker con la lista de archivos; el caso de la tarea 1 integra; `integrar-a-mano` con run vivo se niega y sin él deja la tarea `done` sin tocar la base a mano.
- [ ] **Paso 2:** conflictos que no son de código, resueltos por el servicio: `docs/hecho.md` se une conservando las líneas de los dos lados; un PNG bajo `docs/capturas/` en conflicto toma el de la rama de la tarea. Prueba cada uno.
- [ ] **Paso 3:** `docs/hecho.md` deja de chocar a futuro: las plantillas de brief (`brief.ts` y la semilla) piden escribir en `docs/hecho/<id-tarea>.md`, y las capturas en `docs/capturas/<id-tarea>/`. Prueba que el brief lo dice.
- [ ] **Paso 4:** arregla la causa hallada en la tarea 1. `npm test`. Commit `feat(integrar): main se fusiona solo, la copia se limpia y hay camino oficial a mano`.

### Tarea 3: un worker que termina, entrega

**Archivos:** Modifica `service/src/handlers/worker-markers.ts`, `worker-deliver.ts`, `worker-send.ts`, `worker-recover.ts`, `worker-failure.ts`, `stall.ts`, `config.ts`. Pruebas junto a las existentes (`tests/cli-worker.test.ts`, `tests/service/`).

**Interfaces — produce:** `export function entregaImplicita(db, runId): {entrega: boolean; motivo: string}` — verdadero si la rama tiene commits posteriores al `base_commit`, el árbol está limpio y la tarea no toca `Source/` o su última comprobación `cpp` pasó. Config: `limits.taskMinutes` (por defecto 90), `tasks.planned_minutes` si existe manda sobre él.

- [ ] **Paso 1:** pruebas:
  - worker que termina su turno sin `NOMOS_DONE` pero con `entregaImplicita` → el run pasa a `done` con resumen «Entregado sin marcador: <asunto del último commit>» y la tarea sigue a revisión; sin commits nuevos, se le reenvía una vez «Te falta entregar: escribe NOMOS_DONE o di qué te bloquea» antes de contar un turno perdido;
  - `terminal_handle_stale` → se intenta retomar la misma sesión una vez (`worker.recover`) antes de marcar el run `failed`;
  - `worker.send` a un worker en estado no válido → el mensaje queda en cola (tabla o columna nueva) y se entrega cuando el worker vuelve a aceptar entrada; nunca `invalid_worker_state` como fallo final mientras el run viva;
  - al llegar a los minutos previstos, el servicio manda una vez «Entrega ya lo que tengas, sin pulir capturas ni documentos, y anota lo que falta»; al doble, abre Decisión con «Aceptar lo que hay» como primera opción.
- [ ] **Paso 2:** implementa. `npm test`. Commit `feat(worker): quien termina entrega, y los mensajes no se pierden`.

### Tarea 4: la revisión visual no hace dar vueltas

**Archivos:** Modifica `service/src/checks/run.ts`, `checks/imagen.ts`, `checks/umg.ts`, `checks/visual.ts`, `handlers/ui-cycle.ts`, `handlers/review-start.ts`, `approvals.ts`, `decisiones-auto.ts`, `brief.ts` (brief del revisor), `config.ts`. Pruebas junto a las existentes.

**Interfaces — produce:** config `baseline: 'apagada' | 'por-tarea'` (por defecto `'apagada'`); `limits.rounds` (por defecto 1) como único tope de vueltas de corrección o QA por tarea; `checks.retryVisual` (por defecto `true`).

- [ ] **Paso 1:** pruebas:
  - con `baseline: 'apagada'` no se propone ninguna línea base ni se crea aprobación `umg-ui-*`; con `'por-tarea'` el nombre lleva el id de la tarea y la pantalla, y aprobar una no afecta a otra tarea;
  - una comprobación `imagen` o `umg` que falla se repite una vez; si la segunda pasa, cuenta como pasada y se anota «pasó al repetir»;
  - `imagen` mide al actor con la etiqueta `Protagonista` si existe (y cae al pawn poseído si no), y acepta en la spec una línea `## Zonas oscuras` que excluye el criterio de «negro > 35 %»;
  - al llegar a `limits.rounds`, si la última comprobación `cpp` pasa: la tarea se integra, se crea sola una tarea hija «Ajuste: <título>» con los hallazgos pendientes y sus capturas, y no se abre la Decisión «Máximo de correcciones»; si no compila, sí se abre;
  - `review.start` con `invalid_review_snapshot` o `invalid_review_target` reintenta una vez regenerando la instantánea antes de fallar;
  - el brief del revisor incluye la spec de la tarea y las reglas del proyecto (`CLAUDE.md` del juego), y exige que cada hallazgo cite el criterio que incumple; un hallazgo sin cita se registra como «observación» y no devuelve la tarea.
- [ ] **Paso 2:** implementa. Actualiza `skills/nomos/references/` donde se describan vueltas, líneas base y revisor (una pantalla). `npm test`. Commit `feat(revisión): una vuelta, sin líneas base compartidas ni falsos fallos`.

### Tarea 5: cierre

- [ ] `docs/aceptacion-menos-vueltas.md`: cada punto de la «Fase 3» de la spec → hecho, parcial o fuera, con su prueba; y, para cada cifra de la tabla de arriba, qué cambio la ataca. Di claro que el efecto real solo se medirá en el siguiente juego. Commit. No fusiones ni hagas push.
