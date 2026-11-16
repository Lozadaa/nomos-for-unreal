# Nomos después de Elsefall: plan de trabajo

## Para qué

Palabras de Richard (2026-11-16): «No hay más jams, tenemos que seguir mejorando el juego y creando otros nuevos» y
«no tener que estar gastando tokens escribiendo tanto por aquí». «Yo soy product owner, no me interesan tus cosas
internas y código no voy a tocar tampoco».

Nomos pasa de herramienta de carrera corta a herramienta de trabajo diario. Hecho cuando Richard dirige un día entero
sin preguntar «cómo va» y sin hacer de mensajero por chat.

## De dónde sale

- La base de Nomos de Richard en Elsefall, del 11 al 16 de noviembre: 162 tareas cerradas.
- Sus 1.260 mensajes de chat de esos días. Por el chat del panel no escribió ninguno.
- Lo que pidió el 16 de noviembre sobre el panel y el equipo.
- No incluye el Nomos de German: sus datos están en su máquina.

| Lo que Richard tuvo que hacer por chat | Veces |
|---|---|
| Crear tareas, corregir una en marcha, elegir modelo, apurar o parar | unas 55 |
| Preguntar cómo va | 32 |
| Preguntar por German o pasarle recados | 17 |
| Pedir ver una captura, un vídeo o una build | 15 |
| Preguntar si algo ya tenía tarea o dónde quedó | 9 |
| Preguntar por gasto | 8 |
| Preguntar por plazos | 5 |

| Lo que falló por dentro | Cifra |
|---|---|
| Runs de implementación: entregados / fallidos / cancelados | 100 / 121 / 27 |
| Integraciones: bien / fallidas | 61 / 102 |
| Veces que una tarea volvió a «implementando» | 926, unas 5,4 por tarea |
| Decisiones abiertas | 299; 194 por tope de correcciones o QA de UI |
| Líneas base de captura propuestas / rechazadas | 269 / 252 |
| Caídas del servicio anotadas | al menos 6 |
| Disco C: a 2 GB o menos | cuatro veces |

## Decisiones tomadas (del director; Richard puede cambiarlas)

1. **Las tareas del equipo son issues del repo de GitHub.** Dueño = asignado, con su avatar. Categoría y prioridad =
   etiquetas. Crearle una tarea a German = asignarle un issue; GitHub le avisa al móvil. Sin servidor nuevo y sin coste.
2. **Desde el móvil se dirige con la app de GitHub.** Issue nuevo = tarea nueva. Comentario = corrección a esa tarea.
   Etiquetas `apurar` y `parar` = lo que dicen. El panel de Nomos en el PC es la vista cómoda de lo mismo.
3. **Una tarea que Nomos le crea a otra persona entra directa en su cola.** Esa persona recibe el aviso y puede rechazarla.
4. **Nomos lee los issues él solo, sin modelo.** El director solo entra a escribir la spec de una tarea nueva y a
   decidir lo que de verdad pide decisión. Ahí está el ahorro de tokens.

Las causas de los fallos internos son lo que se vio desde fuera. Cada fase empieza por reproducir el fallo en un
proyecto de prueba, no en Elsefall.

## Fase 0 · Siempre levantado

Sin esto lo demás no se puede usar.

1. Nomos arranca con Windows y un guardián lo relanza si deja de responder. Solo se baja con `nomos cerrar`.
2. Un fallo dentro de un paso falla ese paso, no el servicio: carpeta borrada, tarea cerrada por fuera, disco lleno.
3. Al arrancar repara solo lo que dejó la caída: workers sin terminal, bloqueos de tareas ya cerradas, reservas sueltas.
4. Al integrar una tarea, su copia de trabajo se borra. La copia de cada revisión se borra al acabar la revisión.
5. Con menos de 20 GB libres no arranca tareas nuevas y lo dice en el panel. `nomos clean` libera de verdad y dice cuánto.

**Hecho cuando.** Con tres workers en marcha: reiniciar el PC, matar el proceso y borrar una copia con un QA dentro. En
los tres casos el panel vuelve en menos de un minuto sin tocar nada a mano. Diez tareas seguidas y `.nomos` no pasa de 30 GB.

## Fase 1 · Tablero de equipo en GitHub

1. Cada tarea de Nomos es un issue: título, descripción corta, asignado, etiqueta de categoría y de prioridad (P1 a P3).
2. Va en los dos sentidos cada 10 a 15 segundos: lo que cambia en Nomos se ve en el issue y al revés.
3. Un issue nuevo asignado a ti entra en tu Nomos. El director escribe la spec y lo pone en cola.
4. Un comentario en el issue llega al worker como corrección. `apurar` la sube a la primera de la cola; `parar` la detiene sin perder el trabajo.
5. Cada tarea lleva minutos previstos, puestos al crearla: 30, 60 o 90; las grandes se marcan aparte.
6. Al cerrar, Nomos comenta en el issue qué cambió para quien juega, con su captura o vídeo.
7. Presencia: cada Nomos publica un latido cada 30 segundos con quién está, qué tareas tiene en marcha y cuándo se movió la última.
8. Un recado al Nomos de otra persona es un comentario que la menciona: le llega a ella, no solo a su director.

**Hecho cuando.** Richard le crea una tarea a German desde el móvil, German recibe el aviso, su Nomos la arranca y
Richard ve el avance y la captura final sin escribir en ningún chat.

**Por comprobar antes de empezar.** Que las capturas se vean en un issue de un repo privado desde la app del móvil.
Si no, la captura queda como enlace.

## Fase 2 · Panel de product owner

Lo que se ve al abrir:

```
ELSEFALL   en marcha 3 · en cola 5 · hoy cerradas 7     a este ritmo, lo abierto termina ~19:40
Meshy 1.240 créditos · hoy 3,1 M tokens                 build: hoy 14:02, al día con main  [Empaquetar]

[todos] [(R) Richard ● trabajando] [(G) German ● hace 4 min]    buscar…        prioridad ▼

P1 (R) El botín se elige también en cofres       [Botín]  implementando · 40 de 90 min
P1 (G) ADVENTURER no se cae al cambiar cuerpo    [Red]    en revisión · 130 de 90 min ⚠
P2 (R) El aviso de equipo sale al entrar         [UI]     espera a la de arriba

Lo último hecho
14:02 (R) Los drones se pueden golpear           ▶ vídeo
13:20 (G) Heavy y Light con animación de caída   ▣ 3 capturas
```

1. Lista en texto, ordenada por prioridad. Avatar de GitHub del dueño, descripción corta, chip de categoría y de prioridad.
2. Filtro por persona con su avatar, y junto a él si está conectada y cuándo se movió por última vez.
3. Cada fila dice cuánto lleva y cuánto estaba previsto; se marca si se pasa.
4. La tarea se abre en un modal: qué se pidió, cómo va en una frase, sus capturas y vídeos, y lo que queda. Nada de
   herramientas llamadas ni código; eso queda tras un «Detalle técnico» plegado.
5. En el modal y en la fila: apurar, parar, mover antes de otra, añadir una corrección, elegir quién la hace.
6. Buscador de tareas, abiertas y cerradas. Al crear una, aviso si ya hay otra parecida.
7. «Lo último hecho»: cada tarea cerrada deja una línea con su captura o vídeo.
8. Gasto a la vista, de todos los proveedores y no solo Meshy (Richard, 2026-11-16: «tiene que salir todos los
   adaptadores… con una barrita de progreso… de los disponibles y de lo que teníamos al inicio»). Cada uno con su
   barra de lo que queda sobre lo que había, y si se renueva (cada mes, cada semana) o es un saldo que no vuelve.
9. Plazo: a qué hora termina lo abierto al ritmo actual.
   Y dos gráficos por persona (Richard, 2026-11-16: «cuántas ha resuelto Germán ayer o cuántas lleva hoy en
   marcha»): cerradas por día de los últimos siete días, una barra por persona; y en marcha ahora por persona,
   partido por punto (implementando, en revisión, espera decisión), con la tarea más antigua señalada.
10. Botón de empaquetar, con la hora de la última build y si está al día con main.
11. Sin franjas fijas de ayuda ni filas fijas de botones: la información sale al pasar el ratón y las acciones en el clic derecho.

**Forma del panel.** Palabras de Richard (2026-11-16): «quisimos ser muy únicos y estaría bueno que sea más
intuitivo todo… tener un sidebar quizás, expandible… como un panel administrativo con todo», «usar elementos más
comunes y no tan disruptivos… quisimos hacer un mix de todo y al final terminó siendo muy complicada». Esto sustituye
a «dejarlo en una página» (2026-11-07).

```
┌ ELSEFALL ▾ ─────┬──────────────────────────────────────────────┐
│ ⌂ Inicio        │  (la sección elegida)                        │
│ ☰ Tareas      3 │                                              │
│ ◔ Equipo        │                                              │
│ ◆ Estudio       │                                              │
│                 │                                              │
│ ▶  $  ⚙   «     │  servicio ● · 3 workers · 120 GB libres      │
└─────────────────┴──────────────────────────────────────────────┘
```

Richard (2026-11-16), sobre la primera versión con diez opciones: «más bonito, y… más compacto, eso de las opciones».

- Cuatro entradas y ninguna más. **Tareas** lleva el número de lo que espera decisión y dentro tiene las pestañas
  «Todas» y «Te toca a ti». **Estudio** reúne Galería, Taller de UI y Taller 3D como pestañas.
- Builds, Gasto y Ajustes son tres iconos abajo; lo importante de builds y gasto ya se ve en Inicio.
- La barra se pliega a iconos. Arriba, el juego en el que estás; se cambia de juego ahí mismo.
- El aspecto se decide sobre una maqueta que se pueda abrir, no sobre texto: va antes de construir la fase 2.
- Piezas corrientes y ninguna inventada: tabla, pestañas, modal, menú de clic derecho, chips, buscador. El panel ya
  trae shadcn; se usan sus piezas tal cual, incluida la barra lateral.
- Cada cosa tiene un solo sitio. Nada de la misma información repartida en tres vistas.

**En vivo.** Palabras de Richard (2026-11-16): «tener visibilidad en tiempo real de estas cosas y también
monitorear… para saber todo tenía que literalmente escribirte por aquí».

12. El panel se actualiza solo, sin recargar: el servicio ya emite sus cambios en directo y el panel los pinta.
13. Cada tarea en marcha dice qué hace ahora en una frase de persona: «compilando», «capturando el lobby»,
    «esperando turno de Unreal», «corrigiendo lo que pidió el revisor». Sale de lo que el worker ya registra, sin modelo.
14. Franja de salud siempre visible: servicio levantado, workers vivos, disco libre, quién tiene Unreal y la última
    caída si la hubo. Si algo está mal, se pone en rojo y avisa.
15. Atascos a la vista: una tarea sin movimiento en 15 minutos se marca sola y dice por qué, si se sabe.
16. Línea de tiempo del día: qué se cerró, qué falló y qué se reintentó, para mirar atrás sin preguntar.

**Hecho cuando.** Richard pasa un día de trabajo sin pedir una tabla de estado, sin preguntar por German y sin
preguntar si algo ya tiene tarea.

**Decisión abierta: el panel en vivo desde el móvil.** Hoy el panel solo se abre en el PC donde corre Nomos. Con
GitHub el móvil ve tareas, avisos y resultados, con segundos de retraso, pero no el panel en vivo. Para abrir el
panel real desde el móvil hace falta una red privada entre el móvil y el PC (Tailscale tiene plan gratuito). Es
instalar un programa y crear una cuenta, así que lo decide y lo hace Richard.

## Fase 3 · Menos vueltas por tarea

**Integrar**
1. La copia de integración se limpia antes de cada fusión.
2. Fusionar main lo hace el servicio; al worker solo vuelve si hay conflicto en código (pasó 207 veces sin hacer falta).
3. `docs/hecho.md` deja de chocar: un archivo por tarea. Las capturas, en la carpeta de su tarea.
4. Averiguar qué es «Commits no recuperables en main»: 46 casos, el motivo más repetido.
5. Un camino oficial para integrar a mano, sin tocar la base.

**Entregar**
1. Si el worker para sin avisar pero su rama tiene commits y compila, se da por entregado.
2. Terminal perdido: se retoma la misma sesión. Los mensajes al worker se encolan hasta que pueda leerlos.
3. Al llegar a los minutos previstos, Nomos pide «entrega ya lo que tengas».

**Revisar**
1. Línea base de captura por tarea y pantalla, o apagada.
2. Una comprobación visual que falla se repite una vez antes de contar.
3. `imagen` mide al protagonista y admite zonas oscuras a propósito.
4. Al tope de vueltas, si compila: se integra y se crea sola la tarea «Ajuste: …».
5. El revisor recibe la spec y las reglas del proyecto; un hallazgo que las contradice no devuelve la tarea.

**Hecho cuando.** Veinte tareas del proyecto de prueba: ninguna integrada a mano, menos de una de cada diez
implementaciones fallida, y menos de dos entradas en «implementando» por tarea de media.

## Fase 4 · Máquina y reglas

1. Toda compilación de Nomos lleva `-NoHotReloadFromIDE` y cierra antes el editor de su copia.
2. Empaquetar pasa por una cola de máquina. La captura lee la ventana de su propio proceso y no borra capturas ajenas.
3. Las trampas repetidas de `docs/aprendido.md` pasan a la skill `ue-oficio`.
4. Las reglas de operación de `CLAUDE.md` (delegar aprobaciones, tope de vueltas, tope de minutos, director como juez
   de arte) pasan a la configuración de Nomos, que las pregunta al crear el proyecto.
5. Lo que hoy abre Decisión sin nada que decidir (pedir integración, tarea parada) se hace solo.
6. La lista de modelos de los workers sale de la configuración.

**Hecho cuando.** Tres workers compilando y capturando una hora sin un fallo de bloqueo, y un juego nuevo arranca sin
escribir reglas de operación en `CLAUDE.md`.

## Taller 3D (tarea aparte)

Palabras de Richard (2026-11-16): «el 3D era muy abstracto hasta el punto en el que lo podía ver en el juego», «poder
hacerle ajustes o pequeñas modificaciones sin tener que regenerar todo de cero», «todo a través del panel», «que sea
intuitivo» y «no lo hagas a mano, usa librerías».

Un lienzo en el panel con tarjetas conectadas, una por paso. Cada tarjeta enseña su resultado, guarda sus versiones y
se puede volver a ejecutar sola; las que dependen de ella quedan marcadas «por rehacer», no se rehacen solas.

```
[Encargo] → [Imagen] → [Vistas] → [Modelo 3D] → [Ajustes] → [Huesos] → [Poses] → [Animación] → [En el juego] → [Aprobar]
  prompt     4 opciones  frente,    visor         textura,    visor con   poses de   clips en      giro con la     entra en
  editable   y retoque   lado,      giratorio     polígonos,  esqueleto   prueba     bucle sobre   cámara y el     Content
                         espalda                  tamaño,                            el modelo     sombreado del
                                                  Blender                                          juego, e icono
```

Un objeto sin huesos (una espada, un cofre) salta de «Ajustes» a «En el juego». Las tarjetas de huesos, poses y
animación solo aparecen en personajes y enemigos.

| Tarjeta | Qué hace Richard en ella | Con qué |
|---|---|---|
| Encargo | Lee el prompt que propone la IA, lo edita o le pide por chat que lo cambie | Director de Nomos, con `docs/direccion.md` del juego |
| Imagen | Elige una de cuatro; pide retoques («sin capa», «más ancho») | Meshy texto a imagen e imagen a imagen |
| Vistas | Opcional: frente, lado y espalda de la elegida | Meshy imagen a imagen |
| Modelo 3D | Lo gira, ve la malla, los triángulos y el tamaño | Meshy imagen a 3D y varias imágenes a 3D |
| Ajustes | Cambia textura, polígonos o tamaño; corta, escala o alisa una parte | Meshy retexturizar, remallar, redimensionar; Blender sin ventana |
| Huesos | Ve el esqueleto sobre el modelo; marca un hueso mal puesto con un pin | Meshy rig; Blender para corregir pesos |
| Poses | Lo ve en varias poses de prueba (brazos arriba, agachado, golpe) para cazar mallas que se rompen | Visor del panel con poses guardadas |
| Animación | Elige clips de la biblioteca o pide uno nuevo; los ve en bucle sobre su modelo; ajusta velocidad y recorte | Biblioteca de animaciones de Meshy, retarget de Nomos, Cascadeur si falta el clip |
| En el juego | Lo ve con la cámara y el sombreado del juego; sale su icono | `nomos ue captura` |
| Aprobar | Entra en `Content`; si es un objeto, pide su fila de botín | Nomos |

**Librerías, para no hacerlo de cero**
- Lienzo de tarjetas: React Flow (`@xyflow/react`). El panel ya es React 19 con shadcn y Tailwind.
- Visor 3D: `@google/model-viewer`, que el panel ya usa. Para ver huesos y malla, three.js con
  `@react-three/fiber` y `drei` (`SkeletonHelper`, modo alambre).
- Proveedores: el adaptador de Meshy que Nomos ya tiene (texto, imagen, remallar) se amplía; cada proveedor nuevo es
  otro adaptador con las mismas operaciones.
- Ejecución: la cola de órdenes que Nomos ya tiene. Cada tarjeta ejecutada es una orden y su resultado un archivo guardado.

**Lo que no se puede prometer.** Cambiar la forma de un modelo ya generado («el brazo más largo») no lo hace ningún
proveedor sin regenerar. Los ajustes sin regenerar son textura, polígonos, tamaño y operaciones de Blender. Para la
forma, se retoca la imagen y se regenera solo desde la tarjeta «Modelo 3D».

**Reglas**
- Cada tarjeta dice cuántos créditos cuesta antes de ejecutarla, y el saldo se ve siempre.
- El adaptador de Nomos hoy prohíbe rig y animación en Meshy por una decisión del 2026-10-23; Elsefall ya la cambió.
  Pasa a ser un ajuste por proyecto.
- El lienzo es para el PC. En el móvil solo se ve el resultado de cada tarjeta.

**Hecho cuando.** Richard lleva un objeto de Elsefall de encargo a `Content` sin escribir en el chat, cambia su
textura y su tamaño sin regenerarlo, y lo ve con el sombreado del juego antes de aprobarlo.

**Va después de la fase 2**, porque vive dentro del panel nuevo. No depende de las fases 3 y 4.

## Tableros del juego: que el product owner sepa lo que hay (tarea aparte)

Palabras de Richard (2026-11-16): «no sé cuántas armas hay en el juego y no sé cuáles son las variedades», «no sé la
economía del juego, no sé qué rareza… los enemigos tienen, no sé muchas cosas. Y la IA tiene que poder representarme
eso y ahora mismo no lo está haciendo. Ahora tiene todo el ownership y yo no sé nada». Y sobre el Estudio de la
maqueta: «es muy estático… pudiésemos tener canvas para otra cosa. Tiene que ser más dinámico… disponibilizarle tools
para que sepa que existen esas formas de visualización y cuál es la más recomendada para cada caso».

El Estudio deja de ser tres pestañas fijas. Es una lista de **tableros**, uno por cosa del juego que Richard quiere
tener a la vista. La galería y los talleres son tableros como los demás.

1. **Un catálogo de vistas que la IA conoce como herramientas.** Cada vista dice para qué sirve y qué datos necesita:

   | Vista | Sirve para | Ejemplo en Elsefall |
   |---|---|---|
   | Catálogo de fichas | muchas cosas del mismo tipo para comparar | armas con sus ataques, rarezas y peso |
   | Tabla de calor | números que dependen de dos ejes | rareza por fuente y profundidad |
   | Matriz | todas las combinaciones de dos cosas | personaje × animación |
   | Lienzo de pasos | algo que se hace por etapas y pide decisiones | un modelo 3D, una pantalla |
   | Árbol | cosas que cuelgan unas de otras | recetas, materiales, mejoras |
   | Mapa | dónde está cada cosa | salas, cofres, enemigos por zona |
   | Línea de tiempo | lo que pasa en orden | fases del colapso, una partida |

2. **La IA elige la vista.** Richard pide «quiero ver los enemigos con su vida, su daño y lo que sueltan» y el director
   decide qué vista lo enseña mejor, la rellena y la deja en el Estudio. Si una tarea es compleja, propone el tablero sola.
3. **Los tableros leen los datos del juego, no los copian.** Salen de los archivos que el juego usa (`Objetos.csv`,
   `Rareza.csv`, recetas, tablas de enemigos). Si el juego cambia, el tablero cambia. Nadie lo mantiene a mano.
4. **Una tarea que cambia un sistema dice qué tablero cambió.** Al cerrarse muestra el antes y el después: «Armas:
   Ember Blade pasa de 2 a 3 ataques». Así el ownership vuelve a Richard sin leer código.
5. **Un tablero también avisa de lo que se ve al juntarlo todo.** Ejemplo real, sacado hoy de `Objetos.csv`: el
   juego tiene 40 objetos, 7 armas y 7 habilidades, y cuatro de las siete armas comparten los mismos tres ataques.
6. **Desde un tablero se pide el cambio:** clic derecho en una ficha o una celda → «Cambiar esto», y sale la tarea
   con ese contexto.
7. **Tableros de partida para cualquier juego:** objetos y armas, enemigos, botín y rarezas, economía (qué entra y
   qué sale), progresión por profundidad, personajes y animaciones, pantallas.

**Con qué.** Richard (2026-11-16): «un canvas con d3 para muchas cosas, esto resuelve mucho». Las vistas se dibujan
con D3 (`d3js.org`): los lienzos con zoom y arrastre, las redes, los gráficos. La maqueta ya lo usa. Hay una skill
de D3 para Claude (`chrisvoncsefalvay/claude-d3js-skill`, 253 estrellas, sin licencia declarada) que se puede dar a
los workers que construyan vistas; no está instalada. Las vistas son piezas del panel; cada una recibe una ficha de
datos con forma fija, igual que el editor de UI.

**Las animaciones se ven moviéndose.** Richard (2026-11-16): «que directamente te ponga la animación de cada uno».
Cada casilla de la galería reproduce la animación en bucle; el estado va como sello encima, no como símbolo suelto. El director las crea con una orden de Nomos, no escribiendo páginas. Un juego necesita que sus reglas estén en
datos; Elsefall ya lo cumple en el botín.

**Hecho cuando.** Richard contesta desde el panel, sin preguntar a nadie, cuántas armas hay, qué ataques tiene cada
una, qué suelta cada enemigo y con qué rareza, y qué cambió en esos números la última semana.

**Orden.** Va el primero de las piezas aparte, antes que la galería: es lo que devuelve el control del juego.

## Galería: todo lo del juego a la vista (tarea aparte)

Palabras de Richard (2026-11-16): «no pude ordenar y ver cada animación con cada personaje, y eso desembocó en
muchos errores. Básicamente yo ignoré errores para evitar seguir iterando», «si hubiese tenido cada tipo de personaje
con cada animación posible, con un preview en vivo ahí en el panel, yo hubiese dicho: este está mal, clic derecho,
reportar errores en esta animación» y «es muy difícil probar todo desde el mismo juego».

El taller sirve para hacer una cosa nueva. La galería sirve para revisar todo lo que ya hay, combinado.

```
ANIMACIONES        andar   correr  golpe   esquiva  caer    morir
Heavy hombre        ✓       ✓       ✗ 2     ✓        ·       ✓
Heavy mujer         ✓       ✓       ✓       ·        ·       ✗ 1
Light hombre        ✓       ⟳       ✓       ✓        ✓       ✓
Esqueleto           ✓       —       ✓       —        ✓       ✓

✓ revisada y bien   ✗ con errores reportados   ⟳ arreglándose   · sin revisar   — no le toca
```

1. **Una tabla por tipo de combinación:** personaje × animación, personaje × arma en la mano, personaje × pieza de
   equipo, enemigo × ataque. Las filas y columnas salen solas de lo que hay en el juego.
2. **Cada casilla es un vídeo corto en bucle grabado en Unreal**, con la cámara y el sombreado del juego, desde dos
   ángulos. Así se ve lo mismo que en la partida, incluidos los fallos que solo aparecen en Unreal.
3. **Clic en la casilla la abre grande:** se pausa, se avanza cuadro a cuadro y se ven los huesos encima.
4. **Clic derecho → «Reportar error».** Se marca el cuadro, se señala con un pin dónde está el fallo y se escribe o
   se dicta. No hace falta decir de qué personaje ni de qué animación se habla: la casilla ya lo sabe.
5. **Los reportes se juntan.** Richard revisa una fila entera, marca todo lo que ve y pulsa «Enviar»: sale una sola
   tarea con todos los reportes, cada uno con su vídeo y su cuadro. Nada de una ida y vuelta por fallo.
6. **Cada casilla lleva su estado** y vuelve sola a «sin revisar» cuando el arreglo llega, con el antes y el después.
7. **Se ve cuánto falta por revisar:** «Animaciones: 41 de 60 revisadas, 5 con errores». Nada entra en una build
   como bueno sin haber pasado por los ojos de alguien, o queda dicho que no pasó.
8. **Los vídeos se regeneran solos** cuando cambia el personaje o la animación, y solo esas casillas.

**Con qué.** La grabación la hace Unreal en una sola pasada por lote, con las capturas que Nomos ya tiene. La tabla y
el visor son del panel. Más adelante, si hace falta girar el modelo a mano en la casilla, se exporta a glTF y se usa
el visor 3D del taller; sin comprobar todavía que las animaciones retargeteadas se exporten bien.

**Sirve igual para la UI:** una tabla de pantalla × estado × tamaño (inventario vacío, lleno, con foco, a 1280×720…),
con el mismo clic derecho.

**Hecho cuando.** Richard revisa todas las animaciones de todos los cuerpos de Elsefall desde el panel, reporta lo
que ve sin abrir el juego ni escribir en el chat, y cada arreglo vuelve a su casilla para darle el visto bueno.

**Orden.** Va antes que los talleres: es más corta de hacer, no gasta créditos y ataca los errores que ya están en
Elsefall.

## Talleres: la base común

Palabras de Richard (2026-11-16): «que el 3D sea lo que más lleva intervención humana porque necesita tomar
decisiones» y «podemos hacer lo mismo para la UI… un workflow bastante visual donde la persona tiene que ir aprobando
y haciéndole pequeños ajustes».

Hay dos clases de tarea. Las **automáticas** (código, reglas, red) siguen solas como hoy. Las de **taller** (3D y UI)
paran en cada tarjeta hasta que una persona decide. El lienzo es el mismo para todos los talleres; cambia la plantilla
de tarjetas. Más adelante caben otras plantillas (efectos, sonido, mapa) sin rehacer nada.

1. Cada tarjeta tiene tres acciones y ninguna más: **Aprobar**, **Ajustar** y **Otra opción**.
2. **Ajustar se hace señalando.** Se pincha el punto de la imagen o del modelo y se escribe o se dicta ahí mismo:
   «esto más grande», «este borde sobra». El pin viaja con la captura al worker. Librería: Annotorious.
3. **Antes y después siempre a la vista**, con un deslizador entre las dos versiones. Librería: `react-compare-slider`.
4. **Bandeja «Te toca a ti».** Todas las tarjetas que esperan decisión, de todos los talleres, una detrás de otra:
   imagen grande y los tres botones. Esto sí funciona en el móvil, aunque el lienzo sea del PC.
5. Una tarjeta que espera no frena a las demás tareas. En la lista aparece como «espera tu decisión» con el tiempo que lleva.
6. Quién decide se elige por proyecto y por taller: la persona, o el director cuando la persona no está.

**Saber cuándo intervenir.** Palabras de Richard (2026-11-16): «en una tarea no tienes visibilidad. Yo nunca sé
cuándo intervenir, tampoco avisa, y al final termino escribiendo por el chat de Claude Code».

7. **El lienzo es solo para los talleres: 3D (con huesos, poses y animación) y UI.** Palabras de Richard
   (2026-11-16): «El lienzo no tiene que ser para el código, no me interesa». Una tarea de código no tiene lienzo:
   en la lista y en su modal dice qué hace ahora, cuánto lleva y su resultado.
8. **Los puntos donde puedes intervenir están marcados antes de llegar.** Cada tarjeta dice si va a parar a
   preguntarte o si sigue sola. En cualquier tarjeta, también en las que siguen solas, puedes pulsar «Parar aquí».
9. **Nomos avisa cuando te toca.** Aviso de Windows en el PC y aviso en el móvil, con la imagen y una frase: «El
   guantelete ya tiene modelo: ¿lo apruebas?». El aviso abre esa tarjeta. En el móvil llega por la mención en el issue
   de GitHub, sin montar nada más.
10. **Solo avisa de lo que pide decisión**, y de una tarea que lleva el doble de lo previsto. Nada de avisos de progreso.
11. **El chat va dentro de la tarjeta.** Lo que escribes o dictas ahí va al director con esa tarjeta y su imagen como
    contexto, no con toda la conversación: no hay que explicar de qué tarea hablas y gasta muchos menos tokens que el
    chat de Claude Code.

## Taller de UI (tarea aparte)

```
[Encargo] → [Maqueta] → [Estados] → [En Unreal] → [Comparar] → [Ajustes] → [En partida] → [Aprobar]
  qué        3 opciones   vacío,      la pantalla   maqueta      valores     vídeo corto    entra
  pantalla   navegables   lleno,      real a tres   contra       y pines     jugando        en main
  y para qué              foco,       tamaños       real
                          mando
```

| Tarjeta | Qué hace Richard en ella | Con qué |
|---|---|---|
| Encargo | Dice qué pantalla es y para qué; puede adjuntar una imagen de referencia | Director, con `docs/ui-direction.md` y `docs/concepto/` |
| Maqueta | Parte de la base de la IA y la edita a mano: tamaños, letra, bordes, radios, materiales | Editor en vivo dentro del panel, con las fuentes y el kit del juego |
| Estados | Repasa vacío, lleno, al pasar el ratón, con mando | La misma maqueta |
| En Unreal | Ve la pantalla real a 1280×720, 1920×1080 y 2560×1080 | Worker de UI y las capturas que Nomos ya hace |
| Comparar | Desliza entre maqueta y real; lo que no coincide sale marcado | `react-compare-slider` y una resta de imágenes |
| Ajustes | Abre el mismo editor sobre la pantalla real y corrige a mano, o señala con un pin | La ficha de la pantalla, que Unreal lee sin recompilar |
| En partida | La ve en un vídeo corto jugando | `nomos ue captura` |
| Aprobar | Entra en main | Nomos |

### El editor en vivo

Palabras de Richard (2026-11-16): «un editor en vivo de UI, tipo borde, radio, y tú transformes eso a la UI de
Unreal», «yo mismo clic, lo pongo más pequeño, cambio el tipo de letra, le pongo border radius», «siento que pedimos
mucho tiempo iterando… capaz ese tiempo podemos acortarlo, yo interviniendo más y dándote algo más exacto».

La tarjeta «Maqueta» es ese editor, y la de «Ajustes» es el mismo editor abierto sobre la pantalla ya construida.

1. **La IA pone la base.** O la pantalla que ya existe en el juego, o tres propuestas nuevas. Richard parte de ahí.
2. **Clic en una pieza y se cambia a mano:** tamaño, posición, relleno y espacios, tipo y tamaño de letra, color,
   radio de esquina, grosor y color de borde, sombra, opacidad y material (de la lista de materiales del juego).
3. **Estados en la misma pieza:** normal, ratón encima, pulsado, apagado y con foco de mando; cada uno con sus valores.
   Y el paso de uno a otro: duración y curva de la transición, y animaciones de entrada y salida de la pantalla.
4. **Observaciones donde no llegue la mano:** un pin con texto o voz sobre la pieza («esto va de metal gastado»).
5. **Lo que sale del editor es una ficha de la pantalla, no un dibujo:** una lista de piezas conocidas (caja, texto,
   imagen, botón, barra, lista, casilla) con sus valores exactos. Es lo que hace posible pasarlo a Unreal sin interpretar.
6. **Unreal lee esa misma ficha.** Los valores de estilo los aplica el juego directamente desde el archivo, sin
   worker y sin recompilar: Richard mueve un radio y la captura real cambia. La IA solo entra para lo que no es
   estilo: enlazar la pantalla con los datos del juego y su comportamiento.
7. **La captura real está siempre al lado de la maqueta**, para ver enseguida si Unreal la sigue.

**Librería.** Puck (editor visual para React, de código abierto): edita piezas conocidas con sus propiedades y
guarda una ficha, que es justo lo que Unreal puede leer. Se descarta GrapesJS, que es más completo pero produce una
página libre que Unreal no puede reproducir pieza a pieza. A confirmar con una prueba corta antes de construir.

**Por etapas.** Primero el estilo de pantallas que ya existen (lo de la lista del punto 2): es donde se fue el
tiempo en la jam y es lo más corto de hacer. Después, crear y mover piezas para pantallas nuevas.

**Simular lo máximo posible.** Palabras de Richard (2026-11-16): «evidentemente la UI no va a ser exactamente igual,
pero yo te puedo dar la forma idéntica… y tú me puedes simular en el navegador lo máximo que puedas».
- Las mismas fuentes del juego, cargadas desde los archivos del proyecto.
- Cada material del juego se captura una vez en Unreal y esa muestra es su relleno en el editor.
- Detrás de la pantalla que se edita va una captura real de la partida, para juzgar contraste y tamaño.

**Lo que no va a ser idéntico.** Brillos, desenfoques y efectos animados de un material: se juzgan en la captura
real, que va al lado. Sin medir todavía: cuánto tarda la captura real en
refrescarse tras un cambio.

**Por qué la maqueta es una página y no una imagen generada.** Una imagen generada de una interfaz trae texto
ilegible y medidas que no existen: no se puede pasar a Unreal tal cual, y fue lo que hizo dar vueltas en la jam
(66 Decisiones de «QA de UI sin mejora medible»). Una página tiene medidas, fuentes y colores reales, se retoca al
momento y esas mismas medidas son las que recibe el worker. Richard puede seguir empezando por una imagen suya: va
como referencia en el Encargo.

**El ajuste pequeño, rápido.** Tamaños, colores y espacios de cada pantalla van en un archivo de valores que el panel
edita. Cambiar uno vuelve a capturar sin recompilar. Sin comprobar todavía: cuánto tarda de verdad esa vuelta; el
objetivo es alrededor de un minuto.

**Reglas del juego que el taller respeta.** Los iconos son renders del modelo 3D, así que salen de la tarjeta «En el
juego» del taller 3D. Ninguna superficie se resuelve con una sola imagen estirada. La ayuda sale al pasar el ratón y
las acciones en el clic derecho.

**Hecho cuando.** Richard lleva una pantalla de Elsefall de encargo a main sin escribir en el chat, y la primera
captura real ya se parece a la maqueta que aprobó.

**Orden entre talleres.** Primero la base común y el de UI: usa piezas que Nomos ya tiene y no gasta créditos.
Después el de 3D, que añade proveedores y el visor de huesos.

## Cómo se ejecuta

- Se trabaja en el repo de Nomos (`Documents/nomos`), una rama por fase, con workers Opus y un proyecto de prueba.
- Cada fase se cierra con su «Hecho cuando» comprobado y después `nomos embed Elsefall --update`.
- Orden: 0 → 1 → 2 → 3 → 4. La 3 puede ir en paralelo con la 2: tocan partes distintas.
- Elsefall sigue con el Nomos actual hasta que la fase 0 esté embebida.

## Hace falta de Richard

- Confirmar las cuatro decisiones de arriba, sobre todo GitHub como tablero.
- Avisar a German: tendrá que actualizar su Nomos y tener la app de GitHub con avisos.
- Pedirle a German los datos de su Nomos, para ver qué le falló a él.
