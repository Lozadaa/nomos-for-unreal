# Equipo: varios Nomos sobre el mismo juego

Cada persona corre su Nomos sobre su clon. Las tareas del equipo son issues del repo de GitHub (asignado = dueño;
etiquetas `nomos`, `P1`–`P3`, `area:<área>`). Fichas y reservas viven en la rama `nomos/equipo` de `origin`.

| Para | Orden |
|---|---|
| Invitar a alguien | `nomos team invitar <usuario-github> --frente '<frente>' [--nombre '<nombre>']`: lo hace colaborador, crea las etiquetas, lo apunta como invitado e imprime la línea que hay que mandarle |
| Unirse (quien entra) | Pega esa línea: clona y ejecuta `Tools/Nomos/scripts/unirse.ps1` (Windows) o `unirse.sh`. Dice qué falta sin instalar nada; acepta la invitación, `git lfs pull`, `team init --github`, `team github on`, `start`. Repetirlo no pisa nombre ni frente |
| Crearle una tarea a otro | `nomos team tarea --para <persona> --title '<título>' --file qué.md [--prioridad 1\|2\|3] [--area <área>] [--minutes 30\|60\|90]` → issue asignado; entra en su cola al sincronizar y GitHub le avisa. HTTP: `POST /team/tareas` |
| Recado | `nomos team recado --para <persona> -- '<texto>'` → comentario `@usuario` en el issue «Recados del equipo»; le llega a ella y a su director. HTTP: `POST /team/recados` |
| Sacar a alguien | `nomos team quitar <persona>`: fuera de la ficha; el acceso a GitHub se quita a mano (la orden lo dice) |
| Ver el equipo | `nomos equipo` (texto) · `nomos team status` (JSON) · `GET /team`: por persona `estado` y `haciendo` |
| Encender GitHub | `nomos team github on\|off` (`config.json: github {enabled, pollSeconds: 15}`) |

`<persona>` es el nombre o el usuario de GitHub. Si no la conoce: «No conozco a X. Están: …».

## Qué se ve de cada uno

- **Presencia**: `trabajando` (latido de menos de 90 s con tareas en marcha), `conectado` (menos de 10 min), `ausente`.
  La ficha sale cada 30 s con algo en marcha y cada 5 min en reposo; `haciendo` = tareas en marcha y cuándo se movieron.
- **Tareas de otro**: espejo de solo lectura (`owner = github:<usuario>`, «De X en GitHub (solo lectura)»). No se tocan.

## Lo que hace la sincronización (cada `pollSeconds`, sin modelo)

- Tarea mía sin issue → issue con la sección «Qué» y `<!-- nomos:<id> -->` (clave: nunca dos issues por tarea).
- Cambio de estado → comentario de una frase («En revisión», «Integrada en main»); `done` → resumen y cierre.
- Issue nuevo asignado a mí → tarea `pendiente`, evento `team.task_received` y mensaje: **escribe su spec y ponla en cola**.
- Comentario de una persona → corrección al worker en marcha (`worker.send`); sin worker, mensaje al director.
- `apurar` → primera de la cola; `parar` → en espera sin perder trabajo. Nomos quita la etiqueta.
- Cerrado a mano en GitHub → Decisión «La cerraron en GitHub: ¿la doy por hecha?». No se cierra sola.
- Título cambiado en los dos lados → gana el cambio más reciente. Asignado a alguien de fuera → `github.ignored`, se sigue.
- Sin red o sin sesión de `gh` → `github.unavailable` una vez; lo local sigue; reintenta con espera creciente (máx. 10 min).

## Reglas para el director

- Reservas: todo `.umap`/`.uasset` que se vaya a tocar va en `--leases`; si un peer lo tiene, la tarea espera
  («Ana tiene reservado L_Arena hasta 16:40»). Un binario tocado sin reserva se reserva al vuelo o bloquea con su nombre.
- Título casi igual a una tarea abierta de un peer → Decisión «¿duplicar o pedírsela?». Para pedir, `team tarea --para`.
- `main` compartido: antes de integrar trae `origin/main`, después empuja; 3 intentos fallidos → `integration.push_failed`.
- Conflicto en un binario: «Quedarme con la mía» o «con la suya» en «Por aprobar».
- Eventos: `team.joined`, `team.left`, `team.request`, `team.task_received`, `team.main_moved` (no despierta), `github.*`.
