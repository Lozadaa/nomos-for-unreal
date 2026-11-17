# Ajustes tras llevar Nomos a Elsefall — plan de implementación

> **Para quien lo ejecute:** sigue el plan tarea a tarea con superpowers:executing-plans. Cada paso lleva casilla (`- [ ]`).

**Objetivo:** corregir lo que falló la primera vez que el Nomos nuevo corrió sobre un juego real con 170 tareas, y que las fotos de GitHub se vean.

**Spec:** `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md` (fase 2 y «Tableros del juego»).

## Lo que se vio en Elsefall (2026-11-16, servicio nuevo sobre la base de la jam)

1. **«7 cerradas hoy» era falso.** Tras el primer arranque, siete tareas `done` antiguas tenían `updated_at` de ese minuto. El panel cuenta cerradas por día y «Lo último hecho» con `updated_at`. Sospecha, sin confirmar: la reparación al arrancar (`repararAlArrancar`, que limpia `blocked_reason` de tareas `done`) o una migración escriben la fila y mueven la fecha.
2. **Las fotos de GitHub no salen.** Richard dijo: «no salen mi foto de perfil». Sale la inicial. Su ficha ya tiene `github: "Lozadaa"` (puesto después con `team init --github`); la de German no lo tiene porque su Nomos es antiguo. No se ha comprobado si, con el usuario puesto, la imagen llega a cargar en el panel.
3. **El tiempo sale como «1561 min»** en tareas sin minutos previstos y con más de un día.
4. **La página Estudio sin ningún tablero** no terminó de cargar en una captura sin ventana (se colgó a los 3 minutos). Sin confirmar si es la página o la captura.
5. **Una tarea «Atascada» no dice por qué** en la lista; el motivo real era «orca: cli_error: git worktree add: Preparing worktree…».
6. **«Crearle una tarea» y «Dejarle un recado»** del panel usan la vía antigua (`/team/ask`), no las rutas nuevas.

## Restricciones globales

- Trabaja solo en este worktree (`nomos-wt/ajustes-elsefall`, rama `ajustes-elsefall`, parte de `main` en add6671). No toques `Documents/nomos` (main), otros worktrees, ni `Documents/Unreal Projects`.
- No arranques servicios sobre datos reales, no llames a GitHub de verdad salvo **descargar una imagen pública de avatar para comprobar que carga** (`https://github.com/<usuario>.png`), no lances Unreal. No cambies ajustes del sistema, no imprimas tokens.
- Sin `git push` ni fusión. Un commit por tarea, en español, con `Co-Authored-By: Claude Opus <noreply@anthropic.com>`.
- `npm test`, `npm run test:panel` y `npm run build` en verde antes del último commit; por tarea, las pruebas de lo tocado.
- Regla de producto: quien mira el panel es product owner; nada de rutas, órdenes ni mensajes internos a la vista.

---

### Tarea 1: la fecha de cierre no se mueve

**Archivos:** `service/src/recovery.ts`, `service/src/repo/tasks.ts` (o donde se escriba `updated_at`), la ruta que sirve tareas, `panel/src/lib/tasks.ts`, `panel/src/lib/cifras.ts`, `panel/src/views/Inicio.tsx`. Pruebas junto a las existentes.

**Interfaces — produce:** `Task.closedAt?: string` = fecha del evento `task.moved` que la llevó a `done` (si no hay evento, `updated_at`). `cerradasPorDia` y «Lo último hecho» usan `closedAt`, nunca `updatedAt`.

- [ ] **Paso 1:** reproduce: base con una tarea `done` de hace tres días con `blocked_reason`; tras `repararAlArrancar` (y tras abrir la base con las migraciones) su `updated_at` no cambia. Busca cualquier otro `UPDATE tasks` masivo del arranque que lo mueva.
- [ ] **Paso 2:** arregla (la reparación no toca `updated_at`), añade `closedAt` y pásalo al panel. Prueba de `cifras`: una tarea cerrada hace tres días y «tocada» hoy cuenta en su día.
- [ ] **Paso 3:** commit `fix(tareas): la fecha de cierre sale del cierre, no del último cambio`.

### Tarea 2: las fotos de GitHub se ven

**Archivos:** `panel/src/components/Avatar.tsx`, `panel/src/lib/avatar.ts`, `panel/src/shell/Header.tsx`, `service/src/team.ts`, `service/src/config.ts`, `service/src/cli-equipo.ts`, `service/src/routes/team.ts`, `panel/index.html` o donde se fije la política de contenido. Pruebas.

**Interfaces — produce:**
- Config `team.personas: Record<string, string>` (nombre → usuario de GitHub) para compañeros cuya ficha no lo trae. `nomos team github <nombre> <usuario>` lo escribe; `nomos team github` sin argumentos lista quién tiene y quién no.
- La ruta de equipo devuelve `github` para cada persona resolviendo: su ficha, si no `team.personas`, si no `null`.
- Las tareas ajenas y propias llevan `ownerGithub` resuelto igual, para que la fila no tenga que cruzar datos.

- [ ] **Paso 1:** comprueba de verdad si la imagen carga: revisa si el servidor manda alguna cabecera `Content-Security-Policy` o el HTML una `<meta>` que bloquee `img-src` de `github.com` y `avatars.githubusercontent.com` (github.com redirige allí). Si bloquea, permítelos. Escribe una prueba del servidor que fije esa política.
- [ ] **Paso 2:** el avatar propio de la barra superior, los de las filas, los filtros y Equipo usan la misma pieza `Avatar`. Con usuario: `<img>` con `referrerPolicy="no-referrer"`, tamaño fijo y, si la imagen falla (`onError`), cae a la inicial sin salto. Sin usuario: inicial.
- [ ] **Paso 3:** pruebas: con `team.personas` un compañero sin `github` en su ficha sale con foto; `nomos team github German gerillanes7` lo guarda; `onError` deja la inicial.
- [ ] **Paso 4:** con Playwright y un servidor local de datos falsos (como `panel/scripts/capturas-po.ts`), pero **dejando pasar** las peticiones a `github.com` y `avatars.githubusercontent.com`, captura Tareas con un usuario real público (`octocat`) y abre la captura: la foto tiene que verse. Guarda la captura en `docs/design/hecho/avatares-1440-oscuro.png`.
- [ ] **Paso 5:** commit `fix(panel): las fotos de GitHub se ven, también las de quien no ha actualizado`.

### Tarea 3: tiempo y atascos que se entienden

**Archivos:** `panel/src/lib/time.ts`, `panel/src/components/FilaTarea.tsx`, `panel/src/views/TareaModal.tsx`, `service/src/ahora.ts`. Pruebas.

**Interfaces — produce:** `duracion(min: number): string` → «40 min», «2 h 10 min», «26 h», «3 días». `motivo(blockedReason: string | null): string | null` en `service/src/ahora.ts`, que traduce los motivos internos a una frase: `git worktree add` → «No pudo preparar su copia de trabajo»; `Terminal proc … cerrado` → «Se cortó al caerse Nomos»; «Commits no recuperables en main» → «Falta poner al día tu main para cerrarla»; `Máximo de … correcciones` → «Llegó al tope de vueltas»; disco → «Sin espacio en disco»; cualquier otro → «Se quedó parada» (y el texto original solo en «Detalle técnico»).

- [ ] **Paso 1:** pruebas de `duracion` en sus cuatro tramos y de `motivo` con cada patrón.
- [ ] **Paso 2:** la fila usa `duracion`; sin minutos previstos no dibuja barra. Una tarea atascada enseña su `motivo` en la segunda línea de la fila y en el modal, con la acción que toca («Reintentar», que llama a la recuperación existente) como botón principal del modal.
- [ ] **Paso 3:** commit `fix(panel): tiempos en horas y atascos con su motivo`.

### Tarea 4: Estudio vacío y recados por la vía nueva

- [ ] **Paso 1:** reproduce la página Estudio con cero tableros contra las rutas reales (prueba de panel con `/tableros` → `[]` y `/tableros/vistas` normal): tiene que pintar el estado vacío y no dejar ninguna petición sin resolver ni un bucle de re-render. Si encuentras el cuelgue, arréglalo; si no lo reproduces, dilo.
- [ ] **Paso 2:** «Crearle una tarea» y «Dejarle un recado» en Equipo: con `github.enabled` usan `POST /team/tareas` y `POST /team/recados`; sin él, siguen por `/team/ask`. Prueba de las dos ramas.
- [ ] **Paso 3:** commit `fix(panel): estudio vacío y recados por GitHub cuando está activo`.

### Tarea 5: Equipo legible y toda tarea mencionada es un enlace

Richard, al ver la tarjeta de Equipo en Elsefall (2026-11-16): «esto es ilegible, ¡mejóralo! y cada vez que menciones una tarea que sea un link para que se abra la tarea, el detalle», «en el modal».

Lo que vio: bajo «Estás aquí ahora. Esta semana ha cerrado 162 tareas.» salía una lista apretada en negrita, cada línea «R116 Munición y cargas… · 2026-11-15T22:42:03.467Z», con la fecha en crudo; el chip decía «Trabajando» con el planificador en pausa y nada en marcha; y debajo la lista de tareas repetía las mismas con «1568 min».

**Archivos:** crea `panel/src/components/EnlaceTarea.tsx` y `panel/src/hooks/useTareaAbierta.ts`; modifica `panel/src/views/Equipo.tsx`, `Inicio.tsx`, `Tareas.tsx`, `TareaModal.tsx`, `FilaTarea.tsx`, `panel/src/shell/Layout.tsx`, las tarjetas de «Te toca a ti» y cualquier vista que nombre una tarea. Pruebas.

**Interfaces — produce:**
- `useTareaAbierta(): [id: string | null, abrir: (id: string) => void, cerrar: () => void]` sobre el parámetro `?tarea=<id>` de la URL. El `TareaModal` se monta una sola vez en `Layout` y se abre desde cualquier sección sin cambiar de página; cerrar quita el parámetro; el botón atrás del navegador lo cierra.
- `<EnlaceTarea id titulo />`: un enlace de verdad (`<a href="?tarea=…">`, foco visible, subrayado al pasar) que abre ese modal. Si la tarea no está en este Nomos (es de otra persona y solo se conoce su título), abre el modal en modo lectura con lo que se sepa.

- [ ] **Paso 1:** pruebas:
  - clic en un `EnlaceTarea` desde Inicio, Equipo y Estudio abre el modal de esa tarea sin salir de la sección, y la URL lleva `?tarea=`; recargar con ese parámetro lo abre;
  - dentro del modal, «Depende de R109 …» y cualquier otra tarea nombrada son `EnlaceTarea` y saltan a esa tarea en el mismo modal;
  - busca en `panel/src` todo sitio que pinte el título de una tarea como texto (lo último hecho, qué hace cada persona, motivos de espera, decisiones, avisos y toasts con tarea) y cúbrelo con una prueba que exija el enlace.
- [ ] **Paso 2:** tarjeta de persona en Equipo, rehecha para leerse de un vistazo:
  - cabecera: foto, nombre, frente y un estado verdadero: «Trabajando» solo si tiene algo ejecutándose ahora; «En pausa» si su planificador está parado; «Conectado» o «Visto hace 2 horas» si no;
  - una frase: «Ha cerrado 162 tareas esta semana»; debajo, la línea por día;
  - **una sola lista** de sus tareas abiertas (no dos): cada fila con el enlace de la tarea, su estado en palabras («En revisión», «Atascada: no pudo preparar su copia») y el tiempo con `duracion()`; nada en negrita salvo el título; separación suficiente entre filas;
  - ninguna fecha en formato ISO en todo el panel: `hace 5 min`, `hoy 14:02`, `ayer 22:42`, `sáb 15 nov`. Añade una prueba que recorra las vistas con datos de ejemplo y falle si aparece el patrón `\d{4}-\d{2}-\d{2}T`.
- [ ] **Paso 3:** captura Equipo con Playwright y datos como los de Elsefall (cinco tareas abiertas de una persona, una de otra), ábrela y compárala con la queja: guarda en `docs/design/hecho/equipo-legible-1440-oscuro.png`.
- [ ] **Paso 4:** commit `fix(panel): equipo legible y cada tarea nombrada abre su detalle`.

### Tarea 6: las tareas de los demás, enteras

Richard (2026-11-16): «¿Las tareas de él se sincronizan bien? porque le hizo un montón y en el dashboard solo me sale que hizo pocas».

Causa conocida: las tareas viven en la base de cada persona. La ficha que cada Nomos publica en la rama de equipo lleva solo sus tareas abiertas y sus cinco últimas cerradas. El gráfico «Cerradas por día» y el total de la semana de un compañero salen de esas cinco.

**Archivos:** `service/src/team.ts`, `service/src/routes/team.ts`, `panel/src/lib/cifras.ts`, `panel/src/views/Inicio.tsx`, `Equipo.tsx`. Pruebas.

**Interfaces — produce:** la ficha añade `cerradasPorDia: {dia: string; n: number}[]` (últimos 14 días, por fecha de cierre real, ver tarea 1), `cerradasTotal: number` y `cerradas: {id, titulo, cerrada, resumen}[]` con las 30 últimas (hoy 5). La ruta de equipo las devuelve por persona. El panel usa `cerradasPorDia` del compañero para su serie del gráfico y su total; para la propia, sus tareas locales.

- [ ] **Paso 1:** pruebas: la ficha de una base con 40 tareas cerradas en 4 días da los cuatro recuentos correctos y 30 últimas; el gráfico con un compañero cuya ficha trae `cerradasPorDia` pinta sus cifras; con una ficha antigua (sin el campo) el panel **no pinta ceros como si fueran dato**: marca a esa persona como «sin datos: su Nomos aún no los publica» en la leyenda del gráfico y en su tarjeta.
- [ ] **Paso 2:** el tamaño de la ficha publicada no pasa de 64 KB (recorta resúmenes); prueba.
- [ ] **Paso 3:** commit `feat(equipo): cada Nomos publica cuánto cerró cada día`.

### Tarea 7: cierre

- [ ] `npm test`, `npm run test:panel`, `npm run build`. Escribe `docs/aceptacion-ajustes-elsefall.md`: cada uno de los seis puntos de arriba → arreglado, parcial o no reproducido, con su prueba. Commit. No fusiones ni hagas push.
