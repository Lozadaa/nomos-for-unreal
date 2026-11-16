# Máquina y reglas — plan de implementación

> **Para quien lo ejecute:** sigue el plan tarea a tarea con superpowers:executing-plans. Cada paso lleva casilla (`- [ ]`).

**Objetivo:** varios Unreal conviven en la misma máquina sin bloquearse, y las reglas de operación que hoy se escriben a mano en el `CLAUDE.md` de cada juego pasan a ser configuración de Nomos.

**Arquitectura:** los adaptadores de Unreal (`adapters/unreal-build.ts`, `adapters/unreal-cmd.ts`, `editor/caliente.ts`, `unreal-turn.ts`) ganan cierre previo del editor propio, bandera anti Live Coding y una cola de máquina para empaquetar. Las reglas viven en `config.json` con valores por defecto y se preguntan al crear el proyecto.

**Tecnología:** Node ≥ 25, PowerShell y Python de Unreal ya presentes en `service/unreal` y `skills/ue-oficio/scripts`. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, sección «Fase 4 · Máquina y reglas».

## Lo que pasó (de `docs/aprendido.md` de Elsefall; la misma trampa, más de diez veces)

- `Build.bat` falla con «Unable to build while Live Coding is active» mientras corre cualquier `UnrealEditor` del mismo motor, también de otra copia de trabajo. `-NoHotReloadFromIDE` lo salta.
- `LNK1104` sobre `UnrealEditor-<Juego>.dll`: el editor caliente de `nomos ue py` / `ue test` / `ue captura` de la propia copia sigue vivo.
- UAT es único por máquina: «ConflictingInstance» si otra copia empaqueta; `RunUAT` con `-ubtargs=-NoHotReloadFromIDE`.
- La captura de una ventana `-game` con `CopyFromScreen` fotografía lo que haya delante; `PrintWindow(hwnd, hdc, 3)` sobre el pid propio no.
- `capturar.ps1 -Demo` borraba capturas ajenas de `docs/capturas` y tocaba un `.pyc` de `Tools/`.
- Dos `-game` a la vez: el de fondo va a ~1 fps sin `bThrottleCPUWhenNotForeground=False`; y cada uno necesita su `-abslog`.

## Restricciones globales

- Trabaja solo en este worktree (`nomos-wt/maquina-reglas`, rama `maquina-reglas`). No toques main, otros worktrees ni ningún juego.
- **No lances Unreal, UBT ni UAT.** Las pruebas usan procesos falsos y comprueban los argumentos que Nomos pasaría. No mates procesos del sistema: las pruebas matan solo los que ellas crean.
- No cambies ajustes del sistema, no imprimas tokens. Sin `git push` ni fusión. Un commit por tarea. `npm test` en verde antes de cada commit.
- No toques `runner.ts`, `recovery.ts`, `retention.ts`, `clean.ts`, `handlers/finalize.ts`, `handlers/integrate.ts`, `handlers/worker-*.ts`, `checks/imagen.ts`, `checks/umg.ts`, `checks/run.ts`, `panel/`, `team.ts`. En `config.ts` y `cli.ts` toca lo mínimo: los cambian otras cinco ramas.

## Foco de revisión

1. Cerrar «el editor de la propia copia» nunca cierra el de otra copia ni el que tiene abierto la persona: se identifica por la ruta del `.uproject` en la línea de órdenes.
2. La cola de empaquetado no se queda bloqueada si quien la tenía muere: el turno caduca por latido.
3. Un `config.json` antiguo, sin las claves nuevas, se comporta igual que antes.
4. Una clave desconocida o un valor imposible en `config.json` da un error que dice cuál y qué valores valen.
5. `__pycache__` fuera de Git no borra los `.pyc` ya versionados sin decirlo.

---

### Tarea 1: compilar sin tropezar con otro Unreal

**Archivos:** Modifica `service/src/adapters/unreal-build.ts`, `service/src/adapters/unreal-cmd.ts`, `service/src/editor/caliente.ts`, `service/src/checks/build.ts`. Pruebas en `tests/service/`.

**Interfaces — produce:** `export function editoresDe(uproject: string, lista: {pid: number; commandLine: string}[]): number[]` (los pids cuyo `commandLine` contiene esa ruta de `.uproject`, sin distinguir mayúsculas ni barras) y `export async function cerrarEditorPropio(uproject: string, deps): Promise<number>` (cierra esos y espera a que suelten la DLL, hasta 20 s).

- [ ] **Paso 1:** pruebas con lanzador falso: toda invocación de `Build.bat` lleva `-NoHotReloadFromIDE`; antes de compilar se llama a `cerrarEditorPropio` con el `.uproject` de la copia; `editoresDe` no devuelve el editor de otra copia con el mismo nombre de juego ni uno con la ruta como prefijo de otra; `RunUAT` lleva `-ubtargs=-NoHotReloadFromIDE`; un `-game` lanzado por Nomos lleva siempre `-abslog=<ruta propia>` y la bandera de no frenar la CPU en segundo plano.
- [ ] **Paso 2:** implementa. Commit `fix(unreal): compilar y empaquetar ya no chocan con otro editor`.

### Tarea 2: cola de máquina para empaquetar

**Archivos:** Modifica `service/src/unreal-turn.ts` (o `machine.ts`, donde viva el turno de editor). Prueba junto a las de turno.

**Interfaces — produce:** un segundo recurso de máquina, `uat`, con la misma mecánica que el turno de editor: `pedirTurno('uat', quien)`, latido, caducidad a los 90 s sin latido. La comprobación `build` y `nomos build` lo piden antes de lanzar UAT; el motivo de espera es «Empaquetando otra tarea: <título>».

- [ ] **Paso 1:** pruebas: dos peticiones → la segunda espera; al soltar la primera entra la segunda; sin latido 90 s, el turno se libera solo; el turno `uat` y el de editor son independientes.
- [ ] **Paso 2:** implementa. Commit `feat(máquina): empaquetar pasa por una cola`.

### Tarea 3: capturas que no pisan a nadie

**Archivos:** Modifica los scripts de captura de `service/unreal/` y `skills/ue-oficio/scripts/` que copian ventana o vacían carpetas (búscalos: `CopyFromScreen`, `Remove-Item`, `rmtree`, `docs/capturas`). Añade `__pycache__/` y `*.pyc` al `.gitignore` del repo y al que escribe `embed.ts` en los juegos. Pruebas donde el script sea comprobable sin Unreal (funciones puras de rutas y de selección de ventana).

- [ ] **Paso 1:** pruebas: la ruta de salida de una captura es `docs/capturas/<id-tarea>/…` cuando hay tarea y nunca se borra nada fuera de esa carpeta; la selección de ventana elige por pid, no por título.
- [ ] **Paso 2:** implementa: `PrintWindow` con `PW_RENDERFULLCONTENT` sobre la ventana del pid propio; ningún script vacía `docs/capturas`. Si hay `.pyc` versionados, quítalos del índice (`git rm --cached`) y dilo en el commit. Commit `fix(capturas): cada captura lee su propia ventana y no borra las de otros`.

### Tarea 4: las reglas de operación son configuración

**Archivos:** Modifica `service/src/config.ts`, `service/src/nuevo.ts`, el alta de proyecto (`jam init` y `start` en un juego sin `config.json`), `service/src/decisiones-auto.ts`, `service/src/approvals.ts`, `service/src/doctor.ts`, `skills/nomos/SKILL.md` y sus referencias. Prueba en `tests/cli.test.ts` y `tests/service/`.

**Interfaces — produce:** bloque nuevo en `config.json`, todo opcional:
```json
"operacion": {
  "presente": true,
  "decidePorMi": false,
  "juezDeArte": "worker",
  "nuncaSin": ["gastar dinero", "borrar trabajo", "publicar fuera del repo"]
}
```
- `presente: false` + `decidePorMi: true` equivale a lo que Richard escribió a mano en Elsefall: `approval.areas = []`, las Decisiones con opción que «sigue adelante» se resuelven solas al momento (nunca «Descartar» ni «Cancelar»), y las aprobaciones con imágenes pasan al director con la instrucción de abrirlas y juzgarlas contra `docs/gdd.md`, `docs/direccion.md` y `docs/concepto/`.
- `juezDeArte`: `"worker"` (como hoy), `"director"` (el director juzga las capturas; `limits.arte` = 0) o `"nadie"`.
- `nuncaSin`: lo que siempre abre Decisión para la persona, diga lo que diga lo demás.
- `nomos operacion` muestra el bloque en frases; `nomos operacion --presente no --decide-por-mi si --juez director` lo cambia.
- La lista de modelos válidos para los workers deja de estar fija en el código: `config.modelosPermitidos` (por defecto `['sonnet','opus','haiku']`), y un modelo fuera de la lista da el error con la lista.
- Umbral de «Contenido pesado» configurable: `integracion.pesadoMb` (por defecto el valor actual); por encima, se avisa en el cierre en vez de abrir Decisión si `operacion.decidePorMi`.

- [ ] **Paso 1:** pruebas: sin el bloque, el comportamiento es el de hoy; con `presente:false, decidePorMi:true`, una Decisión «Reconciliar worker existente» se resuelve sola y una con solo «Descartar»/«Cancelar» queda abierta; una Decisión de `nuncaSin` (presupuesto agotado) queda siempre abierta; `juezDeArte:"director"` no lanza runs de arte; clave desconocida → error que la nombra; `nomos operacion` imprime frases, no JSON.
- [ ] **Paso 2:** lo que abría Decisión sin nada que decidir se hace solo siempre, con o sin el bloque: «Revisión aprobada: falta pedir la integración», «Lista para integrar: falta pedir la integración» y «Tarea parada en «X» sin ningún paso en marcha» lanzan su orden y dejan un evento. Prueba cada una.
- [ ] **Paso 3:** al crear un proyecto (`nomos nuevo`, `jam init`, o el primer `start` interactivo), Nomos pregunta «¿Vas a estar delante mientras trabaja?» y, si no, «¿Decido yo lo que se pueda decidir?»; escribe el bloque. Sin terminal interactiva no pregunta y deja los valores por defecto.
- [ ] **Paso 4:** actualiza `SKILL.md` (tabla de argumentos y una línea) y la referencia de aprobación. `npm test`. Commit `feat(operación): delegar, juez de arte y modelos pasan a la configuración`.

### Tarea 5: las trampas pasan al oficio

**Archivos:** `skills/ue-oficio/references/` (el archivo de trampas o crashes que ya exista) y `skills/ue-oficio/SKILL.md` si hace falta una línea.

- [ ] Añade, una línea por trampa y sin historia, las seis de «Lo que pasó» que Nomos no puede evitar por sí solo y cómo se evitan. No dupliques las que ya estén. Commit `docs(oficio): convivir con varios Unreal`.

### Tarea 6: cierre

- [ ] `docs/aceptacion-maquina-reglas.md`: cada punto de la «Fase 4» de la spec → hecho, parcial o fuera, con su prueba. Di claro que nada se probó con Unreal real y qué habría que ejecutar para probarlo. Commit. No fusiones ni hagas push.
