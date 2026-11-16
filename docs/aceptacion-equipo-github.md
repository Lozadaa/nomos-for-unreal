# Aceptación: tablero de equipo en GitHub (fase 1 post-jam)

Rama `equipo-github`. Plan: `docs/superpowers/plans/2026-11-16-equipo-github.md`. Spec: «Fase 1 · Tablero de equipo en GitHub».

**Nada de esto se probó contra GitHub real.** Todas las pruebas usan un `gh` falso (`tests/fakes/gh.ts` en proceso y
`tests/fakes/gh-cli.ts` como programa, vía `NOMOS_GH`) y `git`/`nomos`/`node` falsos para los scripts de alta.

| Punto de la fase 1 | Estado | Prueba |
|---|---|---|
| 1. Cada tarea es un issue: título, descripción corta, asignado, categoría y prioridad | Hecho | `github-sync.test.ts` «una tarea local sin issue crea uno…» |
| 2. En los dos sentidos cada 10–15 s | Hecho (sondeo cada `github.pollSeconds`, 15 s; el servicio mira cada 5 s si toca) | `github-sync.test.ts` reglas y foco 1 |
| 3. Issue nuevo asignado a ti entra en tu Nomos; el director escribe la spec | Hecho: tarea `pendiente`, `team.task_received` y mensaje al director | «un issue asignado a mí entra como pendiente…» |
| 4. Comentario = corrección; `apurar` y `parar` | Hecho | «un comentario de una persona llega al worker…», «apurar sube…» |
| 5. Minutos previstos 30/60/90 al crearla | Parcial: `team tarea --minutes N` los escribe en el issue; Nomos no los guarda en la tarea ni marca las grandes | `cli-equipo.test.ts` «team tarea: crea el issue…» |
| 6. Al cerrar, comentario de qué cambió con captura o vídeo | Parcial: comenta el resumen del worker y cierra el issue; **sin captura ni vídeo** | «cada cambio de estado deja una frase…» |
| 7. Presencia: latido cada 30 s con quién, qué en marcha y cuándo se movió | Hecho (30 s con algo en marcha, 5 min en reposo; `GET /team` da `estado` y `haciendo`) | `presencia.test.ts` |
| 8. Recado = comentario que menciona a la persona; le llega a ella | Hecho: issue «Recados del equipo»; su Nomos lo pasa a su director | `cli-equipo.test.ts` recado, `github-sync.test.ts` recados |
| Alta de una persona con un script (Richard, 2026-11-16) | Hecho: `nomos team invitar` + `scripts/unirse.ps1`/`unirse.sh` | `unirse.test.ts` |
| Foco de revisión 1–5 | Hecho | foco 1–4 en `github-sync.test.ts`; foco 5 en `unirse.test.ts` «ejecutado dos veces…» |

Fuera de esta rama: el panel no muestra aún presencia, tareas ajenas ni el botón de crear tarea a otro (no se tocó
`panel/`); la Decisión «La cerraron en GitHub» no tiene acción automática (la resuelve el director); «Por comprobar
antes de empezar» (capturas en un issue privado desde el móvil) sigue sin comprobar.

## Probarlo a mano en un repo de pruebas

Con dos cuentas de GitHub (A invita, B entra) y un repo **privado de pruebas** con un juego mínimo que lleve Nomos
embebido (`nomos embed <juego> --update` desde esta rama):

1. A: `gh auth login`; en su clon, `nomos team init --name A --frente combate --github <usuarioA>` y `nomos team github on`; `nomos start`.
2. A: `nomos team invitar <usuarioB> --frente UI --nombre B`. Comprobar en GitHub: B invitado con escritura y las
   etiquetas `nomos`, `P1`–`P3`, `apurar`, `parar`, `area:*` creadas. Copiar la línea impresa.
3. B (otra máquina o usuario): `gh auth login` con la cuenta B y pegar la línea. Debe aceptar la invitación, hacer
   `git lfs pull`, unirse y acabar con «En el equipo contigo: A (combate)», la URL del panel y «Ya puedes pedir tu primera tarea».
   Repetir la línea: no cambia nombre ni frente.
4. A: crear una tarea local; en ≤ 15 s aparece un issue con la sección «Qué», `<!-- nomos:<id> -->`, asignado a A y etiquetas.
5. A: `nomos team tarea --para B --title 'Prueba' --file que.md --minutes 30`. B recibe el aviso de GitHub; en ≤ 15 s su
   Nomos crea la tarea `pendiente`, su director recibe el mensaje y la marca del issue se rellena con el id.
6. Desde la app móvil de GitHub, en ese issue: comentar → llega al worker de B (o a su director); etiqueta `apurar` →
   prioridad arriba y la etiqueta desaparece; etiqueta `parar` → tarea en espera.
7. Cerrar el issue a mano → en B, Decisión «La cerraron en GitHub: ¿la doy por hecha?»; la tarea no se cierra.
8. `nomos team recado --para B -- 'hola'` → B recibe la mención de GitHub y su director un «Recado de @A: hola».
9. `GET /team` en A muestra a B como `trabajando` con algo en marcha, `conectado` en reposo y `ausente` a los 10 min con su Nomos parado.
10. Cortar la red de A: un solo `github.unavailable`, lo local sigue; al volver, `github.available` y se pone al día.
11. `nomos team quitar B` → B deja de aparecer; el acceso a GitHub se quita con la orden que imprime.
