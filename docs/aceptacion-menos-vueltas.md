# Aceptación · menos vueltas por tarea

Rama `menos-vueltas`. Spec: `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, «Fase 3 · Menos vueltas por
tarea». Plan: `docs/superpowers/plans/2026-11-16-menos-vueltas.md`.

**El efecto real solo se medirá en el siguiente juego.** Todo lo de abajo está probado con repos temporales y dobles de
Orca y Unreal; ninguna cifra de Elsefall se ha vuelto a medir con este código. El «Hecho cuando» de la spec (veinte tareas
sin integración a mano, menos de una implementación fallida de cada diez, menos de dos entradas en «implementando» por
tarea) está por comprobar.

## Puntos de la Fase 3

| Punto | Estado | Prueba |
|---|---|---|
| Integrar 1 · la copia de integración se limpia antes de cada fusión | Hecho | `integrar-sin-manos.test.ts`: «la copia de integración con cambios locales…», «limpiarCopiaDeIntegracion solo actúa…» |
| Integrar 2 · fusionar main lo hace el servicio; al worker solo si choca código | Hecho | `main-base.test.ts` (sin conflicto arranca la revisión; con conflicto vuelve con la lista y la rama intacta); `integrar-sin-manos.test.ts` «fusionarMain…» |
| Integrar 3 · `docs/hecho.md` deja de chocar; capturas en la carpeta de su tarea | Hecho | `integrar-sin-manos.test.ts`: unión de `docs/hecho.md`, PNG de la tarea, brief con `docs/hecho/<id>.md` y `docs/capturas/<id>/` |
| Integrar 4 · qué es «Commits no recuperables en main» | Hecho | `docs/investigacion-commits-no-recuperables.md`; `commits-no-recuperables.test.ts` |
| Integrar 5 · camino oficial para integrar a mano | Hecho | `integrar-sin-manos.test.ts`: se niega con run u orden viva; sin ellas fusiona, compila, integra y encola el cierre |
| Entregar 1 · para sin avisar con commits y compila → entregado | Hecho | `entrega.test.ts`: `entregaImplicita`, entrega sin marcador, «te falta entregar» |
| Entregar 2 · terminal perdido: misma sesión; mensajes en cola | Hecho (solo Claude) | `worker-recover.test.ts` (retoma con `--resume`; si no, relanza); `entrega.test.ts` (send en cola y al sucesor) |
| Entregar 3 · a los minutos previstos, «entrega ya» | Hecho | `entrega.test.ts` «plazo…» |
| Revisar 1 · línea base por tarea y pantalla, o apagada | Hecho | `revision-sin-vueltas.test.ts`: apagada no propone nada; por tarea, nombre con el id y aprobaciones separadas |
| Revisar 2 · comprobación visual repetida una vez | Hecho | `revision-sin-vueltas.test.ts`: «pasó al repetir»; dos fallos = un fallo y una corrección |
| Revisar 3 · `imagen` mide al protagonista y admite zonas oscuras | Hecho, sin probar en Unreal | `oficio/revisar_imagen.test.ts` (protagonista etiquetado, `--zonas-oscuras`); `revision-sin-vueltas.test.ts` (la spec pasa la bandera). `nomos_escena.py` escribe `protagonista` pero no se ejecutó en Unreal |
| Revisar 4 · al tope, si compila, se integra y nace «Ajuste: …» | Hecho | `revision-sin-vueltas.test.ts`: con cpp en verde, sin Decisión y con la hija; sin compilar, Decisión |
| Revisar 5 · el revisor recibe spec y reglas; un hallazgo sin cita no devuelve | Hecho | `revision-sin-vueltas.test.ts`: reglas del `CLAUDE.md`, `citaCriterio`, `splitFindings`; `review.start` reintenta una vez |

Fuera de esta rama: `finalize.ts` (rama `siempre-levantado`) debería aceptar el commit en `origin/<rama>` cuando la
integración fue en equipo (`integration.completed` ya lleva `remote: true`). Sin eso, si el usuario tiene cambios
seguidos en lo que llega o commits sin publicar, el cierre sigue diciendo «Commits no recuperables» (ahora con el aviso
`integration.local_behind`).

## Qué ataca cada cifra de Elsefall

| Cifra | Cambio que la ataca |
|---|---|
| Runs de implementación 100 / 121 / 27 | Entrega implícita, «te falta entregar» antes de contar turnos, sesión retomada, plazo con «Aceptar lo que hay» |
| «3 turnos sin entregar» 36 / `terminal_handle_stale` 34 | Entrega implícita y aviso que no cuenta (36); `--resume` en la misma run antes de fallar (34) |
| 155 `worker.ended_without_marker` | Entrega implícita: con commits, limpio y compilado ya no hace falta la marca |
| 25 `worker.send` con `invalid_worker_state` | El mensaje va a la run sucesora o espera en cola mientras se retoma |
| Integraciones 61 / 102 | Las cuatro filas siguientes |
| 46 «Commits no recuperables en main» | `advanceLocal` ya no se para por archivos sin seguir; `integration.local_behind` cuando sí se para |
| 20 «Falló la recomprobación sobre la rama objetivo» | Nada directo: main se fusiona en la rama antes de revisar, así la recomprobación ve menos sorpresas. Sin medir |
| 13 por cambios locales en la copia de integración | `limpiarCopiaDeIntegracion` antes de cada fusión |
| 11 conflictos en `docs/hecho.md` / 2 en PNG | Unión de `hecho.md`, PNG de la tarea, y a futuro un archivo y una carpeta por tarea |
| 207 `review.needs_main` en 128 tareas | `fusionarMain` desde el servicio; solo vuelve al worker si choca código |
| Comprobaciones falladas `umg` 108 / `imagen` 44 | Repetir una vez; protagonista etiquetado; `## Zonas oscuras`; líneas base apagadas |
| 128 «Máximo de correcciones» / 66 «QA de UI sin mejora medible» | Al tope con cpp en verde: integrar y «Ajuste: …» sin Decisión |
| 269 líneas base propuestas / 252 rechazadas | `baseline: apagada` por defecto; `por-tarea` con el id de la tarea |
| 47 `review.start` fallidos | Reintento único regenerando la instantánea |

## Valores por defecto y la suite

Los valores nuevos por defecto (líneas base apagadas, repetir lo visual, hallazgos con cita) tienen su prueba. Para que el
resto de la suite siga midiendo lo de antes, `tests/registry-env.ts` fija `NOMOS_BASELINE_DEFAULT=compartida`,
`NOMOS_RETRY_VISUAL_DEFAULT=off` y `NOMOS_CITAS_DEFAULT=off`, igual que ya hacía con `NOMOS_RAPIDO_DEFAULT`.
`limits.rounds` no tiene un valor propio: vale lo que `limits.corrections` (1 en modo rápido, que es el modo por defecto).
