# Aceptación · Máquina y reglas (Fase 4)

Rama `maquina-reglas`. Spec: `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, «Fase 4 · Máquina y reglas».
Plan: `docs/superpowers/plans/2026-11-16-maquina-reglas.md`.

**Nada de esto se ha probado con Unreal real.** Todas las pruebas usan procesos falsos (`tests/fakes/unreal-*.mjs`,
procesos `node` que crea la propia prueba) o funciones puras. No se lanzó Unreal, UnrealBuildTool ni UAT.

| Punto de la Fase 4 | Estado | Prueba |
|---|---|---|
| 1. Toda compilación lleva `-NoHotReloadFromIDE` y cierra antes el editor de su copia | Hecho | `tests/service/unreal-build.test.ts` («máquina: Build.bat…», «RunUAT…», «editoresDe…», «cerrarEditorPropio…») |
| 2a. Empaquetar pasa por una cola de máquina | Hecho (solo la comprobación `build`; `nomos build` no existe) | `tests/service/maquina-turno.test.ts`, `tests/service/build-walkthrough.test.ts` («máquina: el empaquetado espera…») |
| 2b. La captura lee la ventana de su proceso y no borra capturas ajenas | Hecho en los scripts; PrintWindow sin probar sobre un juego | `tests/service/capturas-propias.test.ts`, `tests/service/brief.test.ts`, `tests/service/embed.test.ts` (`.pyc`) |
| 3. Las trampas repetidas pasan a `ue-oficio` | Hecho | `skills/ue-oficio/references/diagnostico.md`, «Varios Unreal en el mismo PC» (documento, sin prueba) |
| 4. Reglas de operación como configuración, preguntadas al crear el proyecto | Hecho (sin tope de minutos) | `tests/service/operacion.test.ts`, `tests/service/decisiones-auto.test.ts`, `tests/service/approvals.test.ts` |
| 5. Lo que abre Decisión sin nada que decidir se hace solo | Hecho (salvo «implementando») | `tests/service/stall.test.ts`, `tests/service/stall-hold.test.ts` |
| 6. Lista de modelos de los workers desde la configuración | Hecho | `tests/service/operacion.test.ts` («los modelos…»), `tests/service/default-provider.test.ts` |

## Fuera o parcial

- **Tope de vueltas y tope de minutos** (punto 4 de la spec): no entran en este plan. El tope de vueltas sigue en
  `limits.corrections`; el tope de 90 minutos por tarea no existe como configuración.
- **«Tarea parada en implementando»** sigue abriendo Decisión: retomarla exige el texto de una corrección.
- **Contenido pesado con `decidePorMi`**: se integra sin LFS y deja el evento `integration.heavy_warning`; el informe de
  cierre no lo muestra porque `handlers/finalize.ts` estaba en la lista de archivos prohibidos.
- **Claves desconocidas**: el error con nombre y valores válidos cubre `operacion`, `integracion` y `modelosPermitidos`,
  no todas las claves de `config.json`.
- **Juegos ya embebidos** con `.pyc` versionados (Elsefall: `Tools/Nomos/service/unreal/__pycache__`) necesitan
  `git rm --cached` en su repo; este repo no tenía ninguno.

## Lo que habría que ejecutar con Unreal real

1. Con un editor abierto en otra copia del mismo juego, la comprobación `cpp` (Build.bat) de una tarea: debe compilar sin
   «Live Coding is active».
2. Con `nomos ue py --tarea X` dejando el editor caliente abierto en la copia, la comprobación `cpp` de esa copia: el log
   debe empezar por «Nomos cerró 1 editor de esta copia» y no dar LNK1104; el editor de la persona sobre el mismo
   proyecto (sin `-unattended`) debe seguir abierto.
3. Dos tareas con comprobación `build` a la vez (o dos servicios de Nomos): la segunda debe dejar `machine.waiting`
   «Empaquetando otra tarea: …» y empaquetar después, sin «ConflictingInstance».
4. `skills/ue-oficio/scripts/captura_empaquetado.ps1 -Exe <Juego.exe>` con otra ventana tapando el juego: la captura
   debe ser el juego (PrintWindow); si sale negra, debe caer a gdigrab con la ventana encima.
5. `Scripts/capturar.ps1 -Demo -Tarea A` y `-Tarea B` a la vez en dos copias: cada una en `docs/capturas/<tarea>/`, sin
   borrar la otra, las dos a velocidad normal y con su propio `juego.log`.
6. Tres workers compilando y capturando una hora sin fallo de bloqueo (el «hecho cuando» de la spec).
