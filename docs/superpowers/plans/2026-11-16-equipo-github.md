# Tablero de equipo en GitHub y alta fácil de gente — plan de implementación

> **Para quien lo ejecute:** sigue el plan tarea a tarea con superpowers:executing-plans. Cada paso lleva casilla (`- [ ]`).

**Objetivo:** las tareas del equipo viven como issues del repo del juego, cada Nomos ve las de todos y quién está trabajando, uno puede crearle tareas a otro, y añadir a una persona nueva es ejecutar un script.

**Arquitectura:** un adaptador de GitHub sobre la CLI `gh` (ya exigida por el proyecto) sincroniza tareas ↔ issues en los dos sentidos por sondeo. La presencia sale de la ficha de equipo que ya se publica en la rama `nomos/equipo`, con latido más corto. El alta de una persona es una orden para quien invita y un script único para quien entra.

**Tecnología:** Node ≥ 25, `gh` por `execFile` (nunca por shell), `node --test`. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, sección «Fase 1 · Tablero de equipo en GitHub» y «Decisiones tomadas».

## Restricciones globales

- Trabaja solo en este worktree (`nomos-wt/equipo-github`, rama `equipo-github`). No toques main, otros worktrees ni ningún juego.
- **Nunca llames a GitHub de verdad.** Todas las pruebas usan un `gh` falso inyectado. No crees issues, etiquetas, invitaciones ni comentarios reales.
- No arranques servicios sobre datos reales, no cambies ajustes del sistema, no imprimas tokens.
- Sin `git push` ni fusión. Un commit por tarea, en español. `npm test` en verde antes de cada commit.
- Archivos tuyos: `service/src/github.ts`, `service/src/github-sync.ts`, `service/src/presencia.ts`, `service/src/cli-equipo.ts`, `scripts/unirse.ps1`, `scripts/unirse.sh`, `skills/nomos/references/equipo.md`, y sus pruebas. En `team.ts`, `cli.ts`, `config.ts`, `migrations.ts`, `schema.ts`, `routes/team.ts` y `scheduler.ts` toca lo mínimo: otras cinco ramas los están cambiando a la vez. No toques `panel/`.

## Foco de revisión

1. Un issue editado en GitHub y la tarea editada en Nomos en el mismo intervalo: gana lo más reciente y no se pierde ningún comentario.
2. Sin red o con `gh` sin iniciar sesión: Nomos sigue funcionando en local, avisa una vez y reintenta con espera creciente.
3. Un issue asignado a alguien que no está en el equipo: se ignora con una nota, no rompe la sincronización.
4. La misma tarea no genera dos issues si la orden se repite (clave de idempotencia = id de la tarea en el cuerpo del issue).
5. El script de alta ejecutado dos veces no duplica nada ni pisa una configuración existente.

---

### Tarea 1: adaptador de GitHub

**Archivos:** Crea `service/src/github.ts`, `tests/service/github.test.ts`, `tests/fakes/gh.ts`.

**Interfaces — produce:**
```ts
export type Gh = (args: string[], opts?: {input?: string}) => Promise<string>;      // inyectable; el real usa execFile('gh', args)
export type Issue = {number: number; title: string; body: string; state: 'open' | 'closed'; assignees: string[]; labels: string[]; updatedAt: string; url: string};
export function createGitHub(gh: Gh, repo: string): {
  listar(desde?: string): Promise<Issue[]>;                    // gh issue list --json … --state all --search "updated:>=…"
  crear(i: {title: string; body: string; assignees: string[]; labels: string[]}): Promise<Issue>;
  editar(n: number, cambios: Partial<Pick<Issue, 'title' | 'body' | 'state' | 'assignees' | 'labels'>>): Promise<void>;
  comentar(n: number, texto: string): Promise<void>;
  comentarios(n: number, desde?: string): Promise<{id: string; autor: string; texto: string; creado: string}[]>;
  asegurarEtiquetas(etiquetas: {name: string; color: string; description: string}[]): Promise<void>;
  invitar(usuario: string): Promise<'invitado' | 'ya estaba'>;
  repoDe(projectDir: string): Promise<string | null>;         // owner/name del remoto origin
}
```
Etiquetas fijas: `nomos` (toda tarea de Nomos), `P1`, `P2`, `P3`, `apurar`, `parar`, y `area:<área>` por cada área de `lib/tasks`.

- [ ] **Paso 1:** pruebas con el `gh` falso: cada método arma exactamente los argumentos esperados y analiza la salida JSON; `invitar` devuelve `'ya estaba'` cuando `gh` responde que ya es colaborador; un fallo de `gh` se propaga como `Error('github: <primera línea de stderr>')`.
- [ ] **Paso 2:** implementa. Commit `feat(github): adaptador sobre gh`.

### Tarea 2: sincronizar tareas e issues

**Archivos:** Crea `service/src/github-sync.ts`, `tests/service/github-sync.test.ts`. Modifica `migrations.ts`/`schema.ts` (columnas `tasks.issue_number INTEGER`, `tasks.issue_synced_at TEXT`), `config.ts` (`github: {enabled: boolean; pollSeconds: number}`, por defecto apagado y 15), `scheduler.ts` (una llamada al tick).

**Interfaces — produce:** `export async function sincronizar(db: DatabaseSync, gh: ReturnType<typeof createGitHub>, yo: {github: string}, opts?: {now?: Date}): Promise<{creados: number; actualizados: number; entrantes: number; correcciones: number}>`.

Reglas:
- Tarea local sin issue → se crea: título, cuerpo = sección «Qué» de la spec + una línea final `<!-- nomos:<taskId> -->`, asignado = `owner` de la tarea, etiquetas `nomos`, `P<prioridad>`, `area:<área>`.
- Cambio de estado local → comentario de una frase en el issue («En revisión», «Integrada en main») y, al llegar a `done`, comentario con el resumen del run y cierre del issue.
- Issue abierto con etiqueta `nomos` (o asignado a `yo.github`) sin tarea local y asignado a `yo.github` → entra como tarea `pendiente` con evento `team.task_received`, para que el director escriba su spec. Asignado a otra persona → se guarda como tarea ajena de solo lectura (`owner` = esa persona) para que el panel la muestre.
- Comentario nuevo en un issue de una tarea propia, escrito por otra persona → orden `worker.send` con ese texto como corrección.
- Etiqueta `apurar` → prioridad 1 y se quita la etiqueta. Etiqueta `parar` → `hold` de la tarea y se quita.
- Un issue cerrado a mano en GitHub no cierra la tarea: abre una Decisión «La cerraron en GitHub: ¿la doy por hecha?».

- [ ] **Paso 1:** una prueba por regla y una por cada punto 1–4 del foco de revisión.
- [ ] **Paso 2:** implementa; el tick llama a `sincronizar` cada `pollSeconds` solo con `github.enabled`. Commit `feat(equipo): tareas e issues sincronizados en los dos sentidos`.

### Tarea 3: presencia

**Archivos:** Crea `service/src/presencia.ts` con prueba. Modifica `team.ts` (latido) y `routes/team.ts`.

**Interfaces — produce:** la ficha de equipo añade `latido: string` (ISO) y `haciendo: {taskId: string; titulo: string; ahora: string}[]`; se publica cada 30 s mientras haya algo en marcha y cada 5 min en reposo. `export function estado(latido: string, now: Date): 'trabajando' | 'conectado' | 'ausente'` (menos de 90 s con tareas en marcha, menos de 10 min, más). La ruta de equipo devuelve `estado` y `haciendo` por persona.

- [ ] **Paso 1:** pruebas de `estado` en los tres tramos y de que el latido no publica si la ficha no cambió y no han pasado los 30 s.
- [ ] **Paso 2:** implementa. Commit `feat(equipo): presencia por latido`.

### Tarea 4: crear tareas y recados a otra persona

**Archivos:** Crea `service/src/cli-equipo.ts` con prueba en `tests/cli.test.ts`. Modifica `cli.ts` (registro).

**Interfaces — produce:**
- `nomos team tarea --para <persona> --title '<título>' --file <qué.md> [--prioridad 1|2|3] [--area <área>] [--minutes <n>]` → crea el issue asignado a esa persona (entra directo en su cola al sincronizar) e imprime su URL.
- `nomos team recado --para <persona> -- '<texto>'` → comentario que la menciona (`@usuario`) en el issue «Recados del equipo» (se crea si no existe, con etiqueta `nomos`), para que GitHub le avise.
- Los mismos dos por HTTP: `POST /team/tareas`, `POST /team/recados`.

- [ ] **Paso 1:** pruebas con `gh` falso: persona desconocida → error «No conozco a <persona>. Están: …»; la tarea creada lleva asignado, etiquetas y la marca `nomos:` vacía (la rellena el Nomos que la recibe).
- [ ] **Paso 2:** implementa. Commit `feat(equipo): crear tareas y recados para otra persona`.

### Tarea 5: añadir a alguien al equipo con un script

Palabras de Richard (2026-11-16): «que se agregue para agregar alguien al equipo de forma fácil y que lo haga a través de un script todo, para que podamos agregar más gente».

**Archivos:** Crea `scripts/unirse.ps1`, `scripts/unirse.sh`, prueba `tests/unirse.test.ts`. Amplía `service/src/cli-equipo.ts`.

**Interfaces — produce:**
- Quien invita: `nomos team invitar <usuario-github> --frente '<frente>' [--nombre '<nombre>']` → (1) invita al usuario como colaborador del repo con permiso de escritura, (2) asegura las etiquetas, (3) apunta a la persona en la ficha de equipo como «invitada», y (4) imprime **una sola línea** para mandarle, lista para pegar:
  `irm https://raw.githubusercontent.com/<owner>/<repo>/main/Tools/Nomos/scripts/unirse.ps1 | iex` no vale para repos privados; la línea es `gh repo clone <owner>/<repo>; cd <repo>; ./Tools/Nomos/scripts/unirse.ps1 -Nombre '<nombre>' -Frente '<frente>'` (y su equivalente `unirse.sh`).
- Quien entra ejecuta `unirse.ps1`/`unirse.sh`, que sin preguntar nada más: comprueba Git, Git LFS, Node ≥ 25, `gh` con sesión iniciada, Claude Code y Unreal (usa `nomos doctor` y traduce cada falta a «instala X: <orden o enlace>»; si falta algo, para ahí con la lista); acepta la invitación (`gh api -X PATCH /user/repository_invitations/<id>` si hay una pendiente para ese repo); hace `git lfs pull`; ejecuta `nomos team init --name … --frente … --github <su usuario>`; activa `github.enabled`; arranca `nomos start`; y termina con tres líneas: quién más está, la URL del panel y «Ya puedes pedir tu primera tarea».
- `nomos team quitar <persona>` → la marca como fuera en la ficha (no revoca el acceso a GitHub: lo dice y da la orden para hacerlo a mano).

- [ ] **Paso 1:** pruebas con `gh`, `git` y `nomos` falsos en el PATH de la prueba: `invitar` hace las tres cosas y la línea impresa contiene repo, nombre y frente; `unirse` con todo instalado llega al final y deja el equipo iniciado; con Node viejo para y dice qué instalar; ejecutado dos veces no duplica ni pisa el nombre o el frente ya puestos.
- [ ] **Paso 2:** implementa los dos scripts con el mismo comportamiento. Nada de instalar programas por la persona: solo decir qué falta.
- [ ] **Paso 3:** reescribe `skills/nomos/references/equipo.md` en una pantalla: invitar, unirse, crear tareas a otro, recados, qué se ve de cada uno.
- [ ] **Paso 4:** `npm test`. Commit `feat(equipo): añadir a alguien es una orden y un script`.

### Tarea 6: cierre

- [ ] `docs/aceptacion-equipo-github.md`: cada punto de la «Fase 1» de la spec → hecho, parcial o fuera, con su prueba. Deja dicho que nada se probó contra GitHub real y la lista exacta de pasos para probarlo a mano en un repo de pruebas. Commit. No fusiones ni hagas push.
