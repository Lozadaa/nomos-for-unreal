# Aceptación: ajustes tras llevar Nomos a Elsefall (2026-11-16)

Plan: `docs/superpowers/plans/2026-11-16-ajustes-elsefall.md`. Rama `ajustes-elsefall`, sin fusionar ni subir.

| # | Lo que se vio en Elsefall | Estado | Prueba |
|---|---|---|---|
| 1 | «7 cerradas hoy» era falso | Arreglado | `tests/recovery.test.ts` («no mueve la fecha de una tarea hecha»), `tests/service/panel-po.test.ts` («GET /tasks trae … closedAt»), `panel/src/lib/cifras.test.ts`, `panel/src/views/Inicio.test.tsx` («cerradas hoy cuenta por la fecha de cierre») |
| 2 | Las fotos de GitHub no salen | Arreglado | `tests/server.test.ts` (política de contenido), `tests/cli-equipo.test.ts` (`team github`, `GET /team` con `team.personas`), `panel/src/components/Avatar.test.tsx`; captura `docs/design/hecho/avatares-1440-oscuro.png` |
| 3 | El tiempo sale como «1561 min» | Arreglado | `panel/src/lib/time.test.ts`, `panel/src/views/Tareas.test.tsx` (tiempo y fila atascada) |
| 4 | Estudio sin tableros no terminó de cargar | No reproducido | `panel/src/views/Estudio.test.tsx`; captura en Chromium sin ventana `docs/design/hecho/estudio-vacio-1440-oscuro.png` |
| 5 | Una tarea «Atascada» no dice por qué | Arreglado | `tests/service/panel-po.test.ts` (`motivo()`), `panel/src/views/Tareas.test.tsx` (fila y modal con «Reintentar») |
| 6 | «Crearle una tarea» y «Dejarle un recado» usan la vía antigua | Arreglado | `panel/src/views/Equipo.test.tsx` (las dos ramas), `tests/cli-equipo.test.ts` (`GET /team` dice `github`) |

Y lo que dijo Richard al ver el panel:

| Frase | Estado | Prueba |
|---|---|---|
| «esto es ilegible, ¡mejóralo!» (tarjeta de Equipo) | Arreglado | `panel/src/views/Equipo.test.tsx` («como en Elsefall…», «En pausa»), `panel/src/views/sin-iso.test.tsx`; captura `docs/design/hecho/equipo-legible-1440-oscuro.png` |
| «cada vez que menciones una tarea que sea un link … en el modal» | Arreglado | `panel/src/views/Inicio.test.tsx`, `Equipo.test.tsx`, `Estudio.enlace.test.tsx` |
| «le hizo un montón y en el dashboard solo me sale que hizo pocas» | Arreglado (en cuanto el Nomos de German publique la ficha nueva) | `tests/service/cerradas.test.ts`, `panel/src/views/Inicio.test.tsx` y `Equipo.test.tsx` (ficha nueva y ficha vieja) |

## Causas encontradas

1. **«7 cerradas hoy».** `repararAlArrancar` (siempre levantado) limpiaba `blocked_reason` de las tareas `done` con
   `updated_at = ahora`, y el panel contaba las cerradas de cada día por `updated_at`. Ninguna migración escribe
   `tasks`. Ahora la reparación no toca `updated_at` y cada tarea lleva `closedAt` (el último `task.moved` a `done`;
   sin evento, su `updated_at`), que es lo único que usan las cifras.
2. **Fotos.** La `Content-Security-Policy` del servicio era `default-src 'self'` sin `img-src`: el navegador bloqueaba
   `github.com/<usuario>.png`. Comprobado en Chromium: con la política vieja la foto de `octocat` mide 0 px; con la nueva,
   64. Para German (ficha sin `github`): `nomos team github German <usuario>` en el Nomos de Richard.
3. **«Trabajando» con el planificador en pausa** y la fecha ISO en la tarjeta: `haciendo()` contaba las tareas por su
   etapa aunque nada corriera, y su `ahora` era `updated_at` en ISO. Ahora cuenta solo tareas con un run vivo, `ahora`
   es la frase de `ahora()` y la ficha lleva `pausado`.
4. **Pocas cerradas del compañero.** La ficha llevaba solo las 5 últimas. Ahora publica `cerradasPorDia` (14 días),
   `cerradasTotal` y las 30 últimas, y no pasa de 64 KB.

## Ejecuciones finales

- `npm test`: 1146 pruebas, 1146 bien, 0 mal; 0 servicios de prueba vivos al acabar.
- `npm run test:panel`: 81 archivos, 429 pruebas, todas bien.
- `npm run build`: compila (`tsc -b` y `vite build`), solo el aviso de siempre del tamaño del bloque.

## Lo que queda

- El cuelgue del Estudio vacío no se reprodujo con la página; no se sabe qué colgó la captura de Elsefall.
- «Reintentar» llama a `/finalize` (cerrando) o a `/reconcile` (pendiente, preparada, implementando); en revisión,
  probando o integrando no hay ruta de reintento y se le pide al director por el chat.
- Un Nomos viejo sigue mandando `haciendo` por etapa: su «Trabajando» puede seguir siendo falso hasta que actualice.
