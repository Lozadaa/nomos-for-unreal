# Talleres

Un taller es una tarea que **para en cada paso hasta que una persona decide**. Es una cadena de tarjetas; cada tarjeta
se ejecuta, guarda una versión con lo que produjo y lo que costó, y espera «Aprobar», «Ajustar» u «Otra opción».

| Plantilla | Tarjetas |
|---|---|
| `3d` | Encargo → Imagen → Vistas (opcional) → Modelo 3D → Ajustes (opcional) → Huesos → Poses → Animación → En el juego → Aprobar. Sin `--huesos` (objetos: espada, cofre) las tres de huesos quedan omitidas. |
| `ui` | Encargo → Maqueta → Estados → En Unreal → Comparar → Ajustes → En partida → Aprobar. |

## Cuándo abrir uno

- **Todo modelo 3D nuevo** (objeto, personaje, enemigo) y **toda pantalla de interfaz nueva**: taller, no tarea normal.
  `nomos taller crear "Guantelete de brasas" [--huesos] [--tarea ID] --data .nomos`.
- Código, reglas, red o arreglos: tarea normal, sin taller.
- El icono de un objeto sale de la tarjeta «En el juego» (render de su modelo con el sombreado del juego); nunca se
  dibuja ni se genera aparte.

## Quién decide

- **Decide la persona**, salvo que el proyecto diga otra cosa (`--decide director`). Con `director`, cada tarjeta que
  termina te llega como mensaje: abre la imagen o el modelo antes de decidir y júzgalo contra `docs/direccion.md`,
  `docs/gdd.md` y `docs/concepto/`.
- La bandeja de lo que espera: `nomos taller pendientes`. Decidir: `nomos taller decidir ID TARJETA aprobar|ajustar|otra [--nota "…"] [--parametros JSON]`.
- La tarjeta Encargo te pide el prompt base por mensaje: contesta con `nomos reply <id> "texto"` y nada más.

## Coste

- **El coste se dice antes de ejecutar.** `POST …/ejecutar` devuelve `coste` y `quedan`; `nomos taller ver ID` y
  `GET /talleres/ID/coste` dan lo gastado y lo que falta. Si no llega el saldo o el presupuesto, la tarjeta falla con
  «Cuesta N créditos y quedan M» sin lanzar nada.
- Nada se ejecuta solo: aprobar no lanza la siguiente y rehacer no lanza las que dependen (quedan «por rehacer»).
- Un reintento reutiliza los trabajos remotos ya pagados.
- Meshy para huesos y animación está apagado salvo `talleres.meshy.huesos: true` en `config.json`.

Detalle de la API para el panel: `docs/api-talleres.md`.
