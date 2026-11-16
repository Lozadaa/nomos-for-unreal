# Siempre levantado — plan de implementación

> **Para quien lo ejecute:** sigue el plan tarea a tarea con superpowers:executing-plans. Cada paso lleva casilla (`- [ ]`).

**Objetivo:** el servicio de Nomos no se cae por un fallo dentro de un paso; si muere, vuelve solo; y no llena el disco.

**Arquitectura:** un guardián pequeño, proceso aparte, vigila `/health` y relanza el servidor. Los fallos de un paso se
convierten en órdenes fallidas, nunca en una excepción sin capturar. Las copias de trabajo se retiran en cuanto dejan
de hacer falta y el planificador mira el espacio libre antes de arrancar nada.

**Tecnología:** Node ≥ 25 con TypeScript sin compilar (`node x.ts`), `node:sqlite`, `node --test`. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, sección «Fase 0 · Siempre levantado».

## Restricciones globales

- Trabaja solo en este worktree (`nomos-wt/siempre-levantado`, rama `siempre-levantado`). No toques `Documents/nomos`
  (main), otros worktrees ni ningún juego de `Documents/Unreal Projects`.
- No arranques un servicio de Nomos sobre datos reales. Las pruebas usan sus temporales (`tests/helpers.ts`, `tests/fakes`).
- No registres tareas programadas de Windows, no cambies ajustes del sistema y no mates procesos que no lanzó tu prueba.
- No imprimas el contenido de `service.json` ni ningún token.
- Sin `git push`. Un commit por tarea, mensaje en español como los del repo (`feat(guardian): …`).
- `npm test` (la suite entera) en verde antes de cada commit. Una prueba que ya fallaba en `main` se anota, no se «arregla» a ciegas.
- Textos que ve la persona: español, cortos, sin jerga (tabla «Escribir corto» de `skills/nomos/SKILL.md`).
- `Tools/Nomos` de los juegos no se edita: se renueva después con `nomos embed`.

## Qué pasó (para reproducir primero)

En Elsefall (11–16 nov 2026) el servicio murió al menos 6 veces. Tres disparadores vistos desde fuera, sin confirmar en código:
1. Se borró el worktree de una tarea con un run `qa` en marcha.
2. Una tarea pasó a `done` por fuera (UPDATE en la base) mientras el servicio la tenía en `revisando`/`probando` con una orden de comprobación o integración viva.
3. Disco lleno (menos de 2 GB): `git` y Unreal fallan con errores de escritura.

Tras cada caída quedaron runs `running` sin terminal y tareas con `blocked_reason` «orca: cli_error: Terminal proc … cerrado»,
y tareas `done` con `blocked_reason` que bloqueaban a las que dependían de ellas.

## Foco de revisión

1. El guardián no debe relanzar un servicio que la persona paró con `nomos stop`.
2. Dos guardianes sobre la misma carpeta de datos: solo uno actúa.
3. Retirar una copia con cambios sin registrar nunca borra trabajo: se deja y se avisa.
4. Una ruta con espacios (`Unreal Projects`) en todas las llamadas a `git` y al borrar carpetas.
5. Disco: si no se puede medir el espacio libre, no se bloquea el arranque; se avisa una vez.

---

### Tarea 1: reproducir las tres caídas

**Archivos:** Prueba: `tests/robustness.test.ts` (ya existe: añade al final).

- [ ] **Paso 1:** tres pruebas que hoy deben fallar o colgar, con el servidor de prueba de `tests/helpers.ts`:
  - `el servicio sigue vivo si desaparece el worktree de un run en marcha`: crea tarea y run `running` con worktree, borra la carpeta, deja pasar dos ciclos del runner; `GET /health` responde 200 y el run acaba `failed`.
  - `el servicio sigue vivo si la tarea pasa a done por fuera`: tarea en `probando` con orden `checks.run` pendiente, `UPDATE tasks SET state='done'`; `/health` 200 y la orden acaba `failed` o `done`, nunca `running` para siempre.
  - `el servicio sigue vivo si un adaptador lanza ENOSPC`: adaptador falso que lanza `Object.assign(new Error('write'), {code:'ENOSPC'})`; `/health` 200 y la orden `failed` con `failure_kind` `execution`.
- [ ] **Paso 2:** ejecuta `node tests/run.ts tests/robustness.test.ts` y anota en el commit cuál de las tres tumba de verdad el proceso y por dónde (traza). Si ninguna lo tumba, busca en `service/src/server.ts`, `runner.ts` y `handlers/` promesas sin `catch`, `execFileSync` sin `try` y accesos a filas que pueden ser `undefined`, y escribe la prueba que sí lo reproduce.
- [ ] **Paso 3:** commit `test(robustez): reproduce las caídas de Elsefall`.

### Tarea 2: un paso que falla no tumba el servicio

**Archivos:** Modifica `service/src/runner.ts`, `service/src/server.ts` y los handlers que señale la tarea 1.

**Interfaces — produce:** en `service/src/failure-kind.ts`, el tipo de fallo `'environment'` para disco lleno y carpeta desaparecida (además de los que ya hay).

- [ ] **Paso 1:** cada ejecución de una orden va en `try/catch`; lo capturado marca la orden `failed` con `error` de una frase y `failure_kind`, emite `command.failed` y sigue con la siguiente.
- [ ] **Paso 2:** en `server.ts`, `process.on('unhandledRejection')` y `process.on('uncaughtException')` escriben una línea en el log del día (`log.ts`) con la traza y **no** terminan el proceso; cuentan en `GET /health` como `errores: n`.
- [ ] **Paso 3:** las tres pruebas de la tarea 1 pasan. `npm test` en verde.
- [ ] **Paso 4:** commit `fix(servicio): un fallo dentro de un paso ya no tumba el servicio`.

### Tarea 3: guardián

**Archivos:** Crea `service/src/guardian.ts`, `tests/guardian.test.ts`. Modifica `service/src/cli.ts` (start, stop, status), `service/src/doctor.ts`.

**Interfaces — produce:**
```ts
export type Guardian = {dataDir: string; intervalMs?: number; fails?: number;
  isAlive: () => Promise<boolean>; start: () => Promise<void>; log?: (line: string) => void; sleep?: (ms: number) => Promise<void>};
/** Vuelve cuando existe `<dataDir>/guardian.stop` o cuando otro guardián tiene el cerrojo. */
export async function watch(g: Guardian): Promise<'parado' | 'ocupado'>;
export const stopFile: (dataDir: string) => string;   // <dataDir>/guardian.stop
export const lockFile: (dataDir: string) => string;   // <dataDir>/guardian.lock, con el pid
```
Valores por defecto: `intervalMs` 10 000, `fails` 3.

- [ ] **Paso 1:** pruebas con `isAlive`, `start` y `sleep` falsos:
  - `relanza tras tres fallos seguidos`: `isAlive` da false, false, false, true → `start` se llama una vez.
  - `dos fallos y una respuesta no relanzan`: false, false, true → `start` cero veces.
  - `no relanza si existe guardian.stop`: devuelve `'parado'` y `start` cero veces.
  - `un segundo guardián devuelve 'ocupado'` mientras el pid del cerrojo vive; si el pid ya no existe, toma el cerrojo.
  - `si start falla, vuelve a intentarlo con espera creciente` (10 s, 20 s, 40 s, tope 5 min) y escribe una línea de log por intento.
- [ ] **Paso 2:** implementa `watch`. Sin dependencias; el cerrojo es un archivo con el pid y se comprueba con `process.kill(pid, 0)`.
- [ ] **Paso 3:** `nomos start` lanza el guardián desacoplado (`node guardian.ts --data <dir> --port <n>`, `detached`, `windowsHide`) salvo con `--no-guardian`; borra `guardian.stop` al arrancar. `nomos stop` escribe `guardian.stop` antes de parar el servidor. `nomos status` añade «Guardián: vigilando» o «Guardián: no está». `tests/cli-helpers.ts` pasa `--no-guardian` por defecto para que la suite no deje procesos.
- [ ] **Paso 4:** prueba de CLI en `tests/cli-stop.test.ts`: tras `start` (con guardián) y `stop`, no queda ningún proceso `guardian.ts` con ese `--data` (usa `listServers`/`orphans.ts` como hace `tests/run.ts`; amplía `orphans.ts` para listar guardianes).
- [ ] **Paso 5:** `doctor` dice si el arranque con Windows está instalado (ya existe `autostart.ts`, hito 22) y, si no, la orden para instalarlo. No lo instales.
- [ ] **Paso 6:** `npm test` en verde. Commit `feat(guardian): el servicio se relanza solo si deja de responder`.

### Tarea 4: reparación al arrancar

**Archivos:** Modifica `service/src/recovery.ts`. Prueba: `tests/recovery.test.ts`.

**Interfaces — produce:** `export function repararAlArrancar(db: DatabaseSync, opts?: {now?: Date}): {runs: number; bloqueos: number; reservas: number}` llamada desde el arranque del servidor, después de `recoverCommands`.

- [ ] **Paso 1:** pruebas:
  - un run `running` de una orden que ya no existe o está `failed` pasa a `failed` con resumen «El servicio se reinició»;
  - una tarea con `blocked_reason` que empieza por `orca: cli_error: Terminal proc` y sin runs vivos queda con `blocked_reason` nulo y vuelve a ser elegible para `worker.recover`;
  - una tarea `done` nunca conserva `blocked_reason`;
  - una reserva (`leases`) de un run que no está `running` se libera;
  - una tarea `done` con dependientes: tras reparar, el dependiente deja de mostrar «Depende de … (bloqueada)».
- [ ] **Paso 2:** implementa y emite un solo evento `service.repaired` con los tres recuentos cuando alguno no es cero.
- [ ] **Paso 3:** `npm test` en verde. Commit `feat(arranque): repara lo que dejó la caída`.

### Tarea 5: las copias se retiran solas

**Archivos:** Modifica `service/src/handlers/finalize.ts`, `service/src/handlers/review-finish.ts`, `service/src/retention.ts`, `service/src/config.ts`. Pruebas en `tests/service/` junto a las de cierre y revisión que ya existan.

**Interfaces — produce:** en `retention.ts`,
`export function retirarCopia(projectDir: string, path: string): {retirada: boolean; motivo?: 'cambios sin registrar' | 'no existe' | 'en uso'}`
(usa `git worktree remove` **sin** `--force` y después `git worktree prune`; nunca borra una copia con cambios).
Config nueva: `disk.trimOnReview` (por defecto `true`).

- [ ] **Paso 1:** pruebas con repos temporales:
  - al completar `finalize.run`, el worktree de la tarea ya no está en `git worktree list` y su fila en `worktrees` queda `closed`; la rama sigue existiendo;
  - si la copia tiene cambios sin registrar, no se retira, la tarea llega igual a `done` y se emite `worktree.kept` con el motivo;
  - al terminar una revisión (aprobada o rechazada), su copia `*-review-*` se retira;
  - al pasar una tarea a `revisando` con `disk.trimOnReview`, se borran `Intermediate` y `Binaries` de su copia y nada más;
  - retirar la copia de revisión de una tarea que aún no está `done` no impide cerrarla después (pasó con R98 en Elsefall).
- [ ] **Paso 2:** implementa. El cierre nunca falla por no poder retirar una copia.
- [ ] **Paso 3:** `npm test` en verde. Commit `feat(disco): las copias de trabajo y de revisión se retiran al acabar`.

### Tarea 6: el planificador mira el disco y `nomos clean` libera de verdad

**Archivos:** Modifica `service/src/scheduler-admission.ts`, `service/src/clean.ts`, `service/src/config.ts`, `service/src/routes/index.ts` (o la ruta de estado que alimenta al panel), `skills/nomos/references/cierre.md`.

**Interfaces — produce:** `export function espacioLibreGb(path: string): number | null` en `retention.ts` (usa `fs.statfsSync`; `null` si falla).
Config: `disk.minFreeGb` (por defecto `20`). `GET` de estado añade `disco: {libreGb: number | null, minimoGb: number, frena: boolean}`.

- [ ] **Paso 1:** pruebas con `espacioLibreGb` inyectado:
  - con 12 GB libres y mínimo 20, ninguna tarea `preparada` arranca y su `wait_reason` es «Disco: quedan 12 GB y hacen falta 20»; lo que ya corre sigue;
  - con `null`, arranca con normalidad y se emite una sola vez `disk.unknown`;
  - `nomos clean --dry-run` lista qué retiraría (copias de tareas `done`, copias de revisión sin revisor vivo, `Intermediate` y `Binaries` de tareas que no están `implementando`) con sus GB y no borra nada;
  - `nomos clean` lo retira e imprime «Liberados N GB»; no toca copias con cambios sin registrar ni tareas con runs `running`.
- [ ] **Paso 2:** implementa. Actualiza `cierre.md` (sección de disco) en una pantalla.
- [ ] **Paso 3:** `npm test` en verde. Commit `feat(disco): no arranca sin espacio y nomos clean libera de verdad`.

### Tarea 7: comprobación final

- [ ] **Paso 1:** en un proyecto temporal de la suite (no un juego real): arranca con guardián, mata el proceso del servidor de esa prueba y comprueba que `/health` vuelve en menos de 60 s; escribe ese caso como prueba en `tests/guardian.test.ts` si no lo cubre ya otra.
- [ ] **Paso 2:** `npm test` y `npm run test:panel` en verde. Escribe `docs/aceptacion-siempre-levantado.md`: una tabla con cada «Hecho cuando» de la fase 0 de la spec, qué prueba lo cubre y qué queda sin cubrir.
- [ ] **Paso 3:** commit `docs: aceptación de siempre levantado`. No fusiones en main ni hagas push: el director lo revisa.
