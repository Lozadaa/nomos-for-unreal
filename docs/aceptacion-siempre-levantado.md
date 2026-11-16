# Aceptación · Siempre levantado (fase 0)

Spec: `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, «Fase 0 · Siempre levantado».
Plan: `docs/superpowers/plans/2026-11-16-siempre-levantado.md`.

## Por qué se caía (Elsefall, 11–16 nov 2026)

| Disparador visto | Causa en el código | Arreglo |
|---|---|---|
| Copia borrada con un QA dentro | `process-terminal` lanzaba `cmd.exe` con `cwd` en la carpeta borrada; `spawn` emitía `error` sin oyente y Node moría | la terminal queda cerrada y se anota en su log |
| Tarea a `done` por fuera mientras se comprobaba | con `nomos.db` tomada por fuera más de 5 s, `complete()` y `fail()` lanzaban dentro del `catch` del runner; la promesa de `tick()` se rechazaba sin dueño | el resultado se anota con reintento; un cambio ajeno de la orden se descarta |
| Disco lleno | el mismo camino: SQLite no podía escribir el fallo | igual, y el fallo es `environment` |

Red de seguridad: `unhandledRejection` y `uncaughtException` se anotan en `logs/<día>.jsonl` y cuentan en `/health` (`errores`).

## «Hecho cuando» de la fase 0

| Requisito | Prueba que lo cubre | Sin cubrir |
|---|---|---|
| Matar el proceso: el panel vuelve en menos de un minuto | `tests/guardian.test.ts` «guardián de verdad…» (mata el servidor de la prueba; `/health` vuelve con el mismo puerto, ~33 s) | — |
| Borrar una copia con un QA dentro | `tests/robustness.test.ts` «…desaparece el worktree de un run en marcha» | no se probó con Orca real, solo con el lanzador de procesos |
| Reiniciar el PC | — | depende de `nomos autostart on` (hito 22, tarea programada); `doctor` dice si está instalado. No se instaló ni se reinició ningún PC |
| Con tres workers en marcha | — | las pruebas usan uno o ninguno; no se probó la carga de tres workers |
| Un fallo de un paso falla el paso, no el servicio (carpeta borrada, tarea cerrada por fuera, disco lleno) | `tests/robustness.test.ts` (las tres), «un fallo que escapa a todo try…» | — |
| `nomos stop` / `nomos cerrar` baja también el guardián | `tests/cli-stop.test.ts` «start deja un guardián y stop no deja ninguno vivo»; `tests/guardian.test.ts` «no relanza si existe guardian.stop» | `nomos cerrar` de la skill no se tocó: llama a `nomos stop` |
| Dos guardianes sobre la misma carpeta: actúa uno | `tests/guardian.test.ts` «un segundo guardián devuelve 'ocupado'…» | — |
| Al arrancar repara lo que dejó la caída | `tests/recovery.test.ts` «reparar al arrancar…» (dos pruebas) | — |
| Al integrar, la copia de trabajo se borra | `tests/service/finalize.test.ts` «cierre completo…» (ya existía) y «una copia de revisión borrada a mano no impide cerrar» | — |
| La copia de cada revisión se borra al acabar | `tests/service/copias.test.ts` «al terminar una revisión…», `tests/service/arte.test.ts` | copias de Orca real: se retiran con `git worktree remove`, Orca no se entera |
| Nunca se borra trabajo sin registrar | `tests/service/copias.test.ts` «…con cambios sin registrar se queda», `clean.test.ts` | — |
| Rutas con espacios | `copias.test.ts` (`Mis Copias`), `robustness.test.ts` (`Mi Juego`) | — |
| Menos de 20 GB: no arranca tareas y lo dice en el panel | `tests/service/scheduler.test.ts` «con 12 GB libres…», `project-status.test.ts` (`disco` en `/status`) | el panel aún no pinta `disco` (otra rama trabaja en `panel/`) |
| Sin medida de disco no se bloquea; aviso una vez | `scheduler.test.ts` «sin poder medir el disco…» | — |
| `nomos clean` libera de verdad y dice cuánto | `tests/service/clean.test.ts` (dos nuevas y las de antes) | — |
| Diez tareas seguidas y `.nomos` no pasa de 30 GB | — | no medido: hace falta un juego real |
| Cierre en equipo: `main` local atrasado, `origin/main` con el commit | `finalize.test.ts` «equipo: main local atrasado…» y «sin el commit ni en local ni en origin…» | — |

## Queda para después

- El panel muestra `failure_kind` con su propio mapa (`panel/src/lib/tasks.ts`): falta `environment` («Sin disco o sin carpeta»).
- El panel no muestra todavía `disco` ni el estado del guardián.
- `npm run test:panel` no se ejecutó (sin `panel/node_modules` en este worktree; no se tocó `panel/`).
