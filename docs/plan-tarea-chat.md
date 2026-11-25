# Plan: cada tarea es un chat (Nomos en Unity)

Fecha: 2026-11-25. Pedido por Richard tras usar la ventana `Window > Nomos` en PowerAndChaos (Unity 6000.6).

## Lo que dijo Richard

> «Aún no siento la utilidad en la pantalla de tareas, es como simplona: no me deja parar un worker o mandar un worker a trabajar en ella ni ver sus avances por allí. Estaría cool que cada tarea fuese un chat y que me fuese enviando cada cosa que está viendo y yo pueda ir observándolo. Tampoco veo su cursor ni qué está haciendo cuando está pensando; estaría bueno saber qué hace cuando piensa. El chat está siendo súper meh: intento decirle que empiece y me pide confirmaciones.»

> «Si tiene el título largo se rompe el status y se va abajo en vez de recortar el texto (pantalla de tareas).»

Y al ver este plan (2026-11-25): «Orquestado el chat principal y luego cada tarea un chat».

## La forma: un orquestador y un chat por tarea

- **Chat principal = orquestador.** Es con quien habla Richard para pedir, preguntar y decidir. No programa ni toca la escena: convierte lo que le piden en tareas, decide el orden, arranca y para los turnos de tarea, y contesta en corto qué puso en marcha. Cuando una tarea termina, se atasca o necesita a Richard, es el orquestador quien lo dice en el chat principal, con el chip de esa tarea para saltar a su chat.
- **Cada tarea = su chat.** Ahí vive el agente que hace el trabajo y ahí se ve todo lo suyo. Lo que Richard escribe en el chat de una tarea va a ese agente, no al orquestador.
- **Dónde contesta cada cosa.** Una pregunta de un agente de tarea se hace en su chat y además cuenta en «Te esperan»; el chat principal solo la anuncia en una línea. Lo que Richard pide en el chat principal sobre una tarea concreta («en la del personaje, que corra más») el orquestador lo reenvía a esa tarea y lo dice.

## Lo que pasó de verdad (chat del 2026-11-25 en PowerAndChaos)

Richard escribió «Lo vi cool, sigue entonces», «ya», «Dale go con todo» y «Empieza la del personaje». Tres veces la respuesta fue «escribe "empieza TH.5" y la arranco». Una respuesta tardó 9 minutos y marcó `TIMEOUT`. Entre mensaje y respuesta no vio nada.

Causas, comprobadas en el código:

1. `skills/nomos/references/brief-director.md` abre con «Sesión corta: lee esto, actúa con la CLI y termina». En Unity no hay workers (`sinWorkers` en `service/src/directa.ts`) y `renderDirectorBrief` añade «las tareas las llevas tú». El director recibe las dos órdenes y elige no empezar.
2. El turno del director tiene un tope de 20 min (`maxMinutes` en `service/src/director.ts`) y al pasarlo se cierra como fallido. Una tarea de juego real no cabe.
3. El turno corre en un terminal que nadie ve. `directorPoll` ya lee su salida (`orca.terminalRead`, `lastLines`) pero solo para saber si terminó.
4. `unity/com.nomos.live/Editor/NomosTareas.cs` es una lista con un detalle de solo lectura y «Marcar como hecha». No hay ruta ni botón para empezar o parar.
5. La presencia existe a medias (`/vivo/agentes`, `/vivo/toques`, `NomosVivo.cs`, `NomosPresencia.cs`) pero Richard no vio ningún cursor: averigua por qué antes de construir encima.

Ya hecho en main, no lo repitas: el título de la fila se recorta con «…», y el encargo de Unity dice que no pida confirmación para empezar. Lo segundo es un parche de texto; este plan lo sustituye por un turno de tarea de verdad.

## Qué tiene que poder hacer Richard al acabar

1. En la pantalla de tareas, sobre una tarea en cola: **Empezar**. Arranca un agente para esa tarea y la fila lo muestra trabajando en menos de 5 s.
2. Sobre una tarea en marcha: **Parar**. El agente se detiene en menos de 10 s, la tarea vuelve a la cola con una línea de por dónde iba, y nada queda a medias sin decirlo.
3. Abrir una tarea es abrir **su chat**: arriba qué pide y cuándo está hecha (plegado), debajo la conversación de esa tarea. Ahí van, en orden y según ocurren: lo que el agente dice, cada paso que da (`nomos unity paso`, con su captura antes/después), cada prueba, cada archivo que toca y lo que Richard le escribe. Richard puede escribirle a esa tarea sin pasar por el chat general.
4. Mientras el agente trabaja, el chat de la tarea enseña **qué está haciendo ahora** en una línea viva («Leyendo PersonajeRed.cs», «Corriendo las pruebas PlayMode», «Mirando la captura»), actualizada como mucho cada 3 s. Nunca un «pensando…» mudo de más de 10 s.
5. En la escena y la jerarquía se ve **dónde está tocando**: el objeto que crea, mueve o cambia queda marcado con el nombre del agente mientras lo toca y unos segundos después.
6. En el chat general, «sigue», «dale» o «empieza X» arrancan la tarea y contestan en menos de 1 min qué se empezó. El chat general ya no hace el trabajo: reparte y responde.
7. Una tarea larga no muere a los 20 min: el turno de tarea tiene su propio tope, generoso y configurable, y si se agota deja la tarea en cola con lo hecho anotado.

## Cómo (decisiones ya tomadas)

- **Un turno por tarea.** Un run con `role` propio (elige el nombre; hoy solo hay `director`) lanzado con el mismo lanzador que el director (`orca.terminalCreate` + `launchCommand`), con un encargo de tarea: la spec, lo ya hecho en esa tarea y los mensajes de su chat. Reutiliza todo lo que puedas de `director.ts` y `directa.ts`; no dupliques el sondeo.
- **Un solo agente escribiendo a la vez en Unity.** Hay un editor y una carpeta `Assets/`. Empezar una segunda tarea con otra en marcha la deja «Siguiente» y arranca al terminar la primera. No montes worktrees ni copias del proyecto.
- **Ninguna IA esperando.** El agente no sondea ni se queda vivo esperando a Richard: termina su turno y el servicio lo relanza cuando llega un mensaje a esa tarea. Quien espera es el servicio.
- **La salida en directo sale del servicio, no del modelo.** Saca la actividad de lo que ya produce la sesión (la salida del terminal que lee `directorPoll`, o el modo de salida por eventos de Claude Code si es más limpio: decide tú y explica por qué) y de los pasos que ya registra `/vivo/paso`. No pidas al agente que narre con órdenes extra salvo que no haya otra forma.
- **Mensajes por tarea.** `messages` hoy no tiene tarea. Añade la relación (columna o tabla, con migración que no rompa bases existentes) y las rutas para leer y escribir el chat de una tarea. El chat general sigue igual.
- **Interfaz nativa.** Todo en UI Toolkit dentro de `unity/com.nomos.live`, con `NomosUI` y los bloques que ya existen (`Editor/Bloques/`): el chat de tarea reutiliza el render de `NomosConversacion.cs`, no lo copia. Nada de web embebida. Reglas de `docs/vivo-ui.md`: mano en lo pulsable, iconos Lucide, halos suaves, acciones en el menú de clic derecho además del botón.
- **Unreal no se rompe.** Allí siguen los workers de worktree. Si el chat por tarea sale gratis para Unreal en el servicio, bien; la ventana de Unreal no entra en este plan.

## Orden de trabajo

1. Servicio: turno de tarea (empezar, parar, tope, relanzar con mensaje), mensajes por tarea y flujo de actividad. Con pruebas en `tests/service/` junto a las del director.
2. Encargo: plantilla del turno de tarea en `skills/nomos/references/`, y el del director de Unity pasa a repartir («empieza X» → arranca el turno de X y contesta).
3. Ventana de Unity: chat dentro del detalle de la tarea, Empezar/Parar en fila, detalle y menú, línea de actividad viva.
4. Presencia: por qué no se ve hoy y arreglo, marcando el objeto tocado en escena y jerarquía.
5. Prueba de punta a punta en un proyecto de Unity de verdad.

## Cómo se comprueba

- `npm test` en verde, con pruebas nuevas para: empezar y parar un turno, una segunda tarea que espera, un mensaje a una tarea parada que la relanza, el tope de tiempo, y la migración sobre una base antigua.
- Prueba real con ratón en la ventana de Unity (no solo eventos por código): empezar una tarea pequeña, ver pasos y actividad llegar, escribirle a mitad, pararla, volver a empezarla. Capturas en `docs/aceptacion-tarea-chat.md`, con lo que no se pudo probar dicho en llano.
- La ventana a 400 px y a 900 px de ancho: nada se parte ni se monta.

## No tocar

- `Tools/Nomos/` de ningún juego: se renueva con `nomos embed <juego> --update` cuando esto esté en main.
- El proyecto PowerAndChaos está en uso: para probar usa una copia o un proyecto de prueba, no su `.nomos` ni su escena.
- El flujo de workers de Unreal, salvo lo imprescindible para compartir código.
- Iconos dibujados a mano: solo Lucide.
