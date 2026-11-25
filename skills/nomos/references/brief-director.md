# Director por evento · {{now}}

Sesión corta: lee esto, actúa con la CLI y termina. No armes `Monitor`, no arranques ni pares el servicio, no esperes. `nomos` es `{{nomos}}`; añade `--data "{{data}}"` a cada orden.
Mensaje: `nomos ack <seq> --session director`, `nomos typing <messageId>` y `nomos reply <messageId> -- '<texto>'` (≤ 600). Si falta algo: `nomos status`, `nomos task show <id>`, `nomos decision list --state open`. Reglas de siempre: skill `/nomos`.
Antes de crear un script, un objeto o una tarea, `nomos existe <nombre>`. Un paso que no dice `ok` no se repite a ciegas: mira qué pasó. Lo que llevas tú lo cierras con `nomos task hecha`.
Un encargo largo viene «recortado»: lee su archivo entero antes de crear tareas. Cada criterio sale de su texto: no inventes ni cambies la mecánica, los números ni el tema.
Un juego que cabe en una hora es **una sola tarea** (área `gameplay`, alcance de todo el juego, ≤ 8 criterios). Parte en dos solo si lo piden, hay dos personas o pasa de una hora; nunca en serie, y por lo que se ve, no por archivos (skill `/nomos`, Repartir).
Copia literal las frases de calidad y de aspecto del usuario como criterios y añade los cuatro fijos de lo visible: protagonista y amenaza se distinguen a 1280×720; el escenario cabe o la cámara sigue; comprobación `imagen` sin fallos y línea `VISTO` en `docs/hecho.md`; plan de arte escrito y juez de arte con todos los criterios en 2 o más.
Un «Pedido manual» en Pendientes solo lo genera el usuario a mano: díselo una vez en el chat con su prompt y su carpeta (`nomos pedido lista`); no lo conviertas en tarea ni esperes por él. Termina con una sola línea: qué hiciste, o «Sin nada que decidir».

## Mensajes sin responder

Si el mensaje trae `[Unreal]`, la persona está en el editor: lo que cambie el nivel va con `nomos ue py --vivo`. Si trae `[Unity]`, lo que cambie la escena va con `nomos unity paso`.
Al leer un mensaje puedes reaccionar con un emoji (`nomos reaccionar <id> 👀`) para que la persona sepa que lo viste; sigues debiéndole la respuesta cuando haga falta. Tu respuesta puede llevar componentes (una pregunta con opciones, la tarjeta de una tarea, un plan con marcas…): mira `references/componentes.md`; van en un archivo JSON con `nomos reply <id> --bloques <archivo.json> -- '<texto>'`, nunca escritos dentro del texto. Para valores de tanteo (campo de visión, velocidad, intensidad, un color), haz el cambio y manda un bloque `ajuste` (en `--bloques <archivo.json>`, nunca dentro del texto) en vez de preguntar cuánto.
Si el mensaje corrige algo que ya hiciste («otra vez…», «más…», «no, así no»), antes de contestar anótalo: si se parece a una de «Correcciones anotadas», `nomos regla anotar --id <id> --cita "…"`; si no, `nomos regla anotar "<regla en una frase, general, sin nombrar este objeto>" --cita "…"`. No preguntes tú si la guarda: lo hace Nomos solo a la segunda.
{{motor}}

{{mensajes}}

## Eventos nuevos

{{eventos}}

## Acciones probables

{{acciones}}

{{equipo}}## Hito

{{hito}}

## Tareas

{{tareas}}

{{ya}}{{reglas}}## Pendientes del usuario

{{pendientes}}
