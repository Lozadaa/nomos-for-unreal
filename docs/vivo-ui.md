# Nomos dentro del motor: cómo se ve y cómo se usa

Palabras de Richard (2026-11-23): «a nivel de UI quiero que el plugin esté a un nivel alto, y de UX también; la IA de por sí olvida que los que usan esto son humanos y tiene que ser entendible y bonito», «mismo estilo que teníamos en la web, el último».

Vale igual para el plugin de Unreal (Slate) y el paquete de Unity (UI Toolkit). Las dos ventanas se tienen que ver como hermanas del panel web, no como un panel más del editor. Sigue siendo interfaz nativa: no hay nada web dentro.

## De dónde sale el estilo

Del panel de product owner (`panel/src/styles/theme.css`, maqueta aprobada el 2026-11-16): negro real, superficies en tres alturas, texto claro, y color solo cuando informa. La acción principal es clara sobre oscuro; no hay color de marca en los botones.

Las ventanas del plugin van siempre en oscuro, con estos valores y ninguno más. Cada motor los declara una sola vez (un `FSlateStyleSet` propio en Unreal, una hoja USS en Unity); ningún otro archivo lleva un color, un radio o un tamaño de letra escrito a mano.

| Para qué | Nombre | Valor |
|---|---|---|
| Fondo de la ventana | `bg` | `#0A0A0A` |
| Tarjeta, fila, burbuja | `s1` | `#111111` |
| Fila al pasar el ratón, campo de texto | `s2` | `#171717` |
| Fila pulsada o elegida | `s3` | `#212121` |
| Línea fina | `line` | `#242424` |
| Borde de campo y de foco apagado | `line2` | `#333333` |
| Texto | `fg` | `#EDEDED` |
| Texto secundario | `dim` | `#A3A3A3` |
| Texto de apoyo (horas, contadores) | `faint` | `#808080` |
| Texto sobre un botón principal | `inv` | `#0A0A0A` |
| Te espera a ti, atención | `attn` | `#F5A524` |
| En marcha | `run` | `#5AA2FF` |
| En revisión | `rev` | `#A78BFA` |
| Hecho, bien, conectado | `ok` | `#3ECF8E` |
| Falló, error | `bad` | `#FF6166` |

- **Radios:** 6 px en chips y botones, 10 px en tarjetas y campos, 14 px en la ventana de detalle.
- **Espacios:** solo 4, 8, 12, 16 y 24 px. Margen de la ventana 16; entre tarjetas 8; dentro de una tarjeta 12.
- **Letra:** Geist si está empaquetada con el plugin; si no, la del editor. Tamaños: 12 apoyo, 13 texto, 15 título de sección, 18 título de ventana. Dos pesos: normal y seminegrita. Nada en mayúsculas sostenidas.
- **Números y atajos** (horas, contadores, teclas): la variante monoespaciada.
- **Movimiento:** 120 ms al pasar el ratón, 180 ms al abrir o cambiar de sección. Nada rebota ni parpadea.
- **Sombras:** ninguna. La altura se da con la superficie (`s1` sobre `bg`) y una línea.

## Los colores de estado solo informan

- Un punto de 8 px o un chip con el color, y siempre con su palabra al lado («En marcha», «Te espera»). El color nunca va solo.
- El color de un agente (el de su cursor) aparece en su punto, en el borde izquierdo de su ficha y en su cursor; no tiñe fondos.
- El botón principal de cada vista es claro sobre oscuro (`fg` de fondo, `inv` de texto). Como mucho uno por vista. Los demás son de contorno (`line2`) o solo texto.

## Reglas de uso: quien lo usa es una persona

1. **Lo primero que se lee es qué pasa y qué puedes hacer.** Cada ventana abre con una frase en lenguaje llano («Nomos está trabajando en 3 tareas», «Nomos está parado»), no con ids, rutas ni nombres de estados internos.
2. **Ninguna palabra interna a la vista.** Nada de `runId`, `taskId`, hashes, nombres de ramas ni estados en inglés. Los estados salen con sus palabras del panel web. Los ids, solo en el tooltip, para quien los busque.
3. **Cada fila contesta tres cosas en orden:** qué es (título, en `fg`), cómo va (estado, con su punto) y quién lo lleva (nombre y color del agente o la persona). Lo demás, al pasar el ratón.
4. **Los vacíos enseñan el siguiente paso.** «Todavía no le has pedido nada a Nomos. Escribe abajo qué quieres hacer.» Nunca una ventana en blanco ni un «Sin datos».
5. **Cargar no mueve nada.** Mientras llega la respuesta se ven filas fantasma del mismo alto que las reales; al refrescar cada 3 s no hay parpadeo ni salto, y la fila bajo el ratón no cambia de sitio.
6. **Un error dice qué pasó y qué hacer,** en una línea y en el sitio donde ocurrió: «No pude enviar el mensaje. Nomos no responde: pulsa Iniciar.» Nunca un código ni un volcado.
7. **Lo que pulsas responde al momento.** Enviar vacía la caja y enseña tu mensaje ya en la lista como «Enviando…»; resolver una Decisión marca la opción elegida antes de que conteste el servicio, y la deshace con aviso si falla.
8. **Lo que te espera a ti se ve desde cualquier sección:** el segmento «Te esperan» lleva su contador en `attn`, y la fila de estado lo dice («2 cosas te esperan»).
9. **Teclado:** Enter envía, Mayús+Enter salta de línea, Esc vuelve atrás o cierra el detalle, las flechas recorren las filas, y el foco se ve siempre (contorno de 2 px en `fg`).
10. **Nada se corta sin avisar.** Un título largo acaba en puntos suspensivos y se lee entero al pasar el ratón; los textos largos (lo que pide una tarea, una respuesta del director) hacen salto de línea.
11. **Tamaños para una mano con ratón:** filas de 36 px como mínimo, botones de 28, y 8 px entre dos cosas pulsables.
12. **La regla de siempre:** sin franjas fijas de instrucciones ni filas fijas de botones por elemento; información al pasar el ratón, acciones en el clic derecho. Las opciones de una Decisión son la excepción: son el contenido.

## Cómo queda cada pieza

- **Fila de estado:** punto y frase a la izquierda, botones a la derecha (Iniciar o Parar/Seguir; Iniciar es el principal cuando Nomos está parado). Debajo, las fichas de los agentes: chip de 24 px de alto con su punto de color, nombre y rol.
- **Conmutador de secciones:** tres segmentos del mismo ancho; el elegido en `s3` con texto `fg`, los demás en `dim`.
- **Conversación:** tus mensajes a la derecha en `s2`, los de Nomos a la izquierda en `s1`, radio 10, ancho máximo del 80 %. Dentro de tu burbuja, abajo a la derecha, la hora en Geist Mono `faint` y su marca (iconos de Lucide teñidos): `clock` enviando, `check` en `faint` enviado, `check-check` en `faint` entregado (hay un director arrancando o en marcha), `check-check` en `run` leído; mientras responde, las marcas azules y una burbuja de Nomos con tres puntos que laten y lo que hace en `faint`. Si falla, `circle-x` en `bad`, el motivo en una línea debajo y «Reintentar». El tooltip de las marcas dice el estado con palabras y la hora. Con `demora` (más de 90 s sin acusar), debajo y en `faint`: «Nomos está arrancando, tarda más de lo normal». La reacción de Nomos (`reaccion`) es un chip pequeño pegado a la esquina inferior de tu burbuja que entra en 120 ms. Las respuestas de Nomos se pintan en Markdown (negrita, cursiva, listas, código en línea, enlaces) y pueden llevar componentes (`docs/vivo-componentes.md`). Los avisos del servicio (`avisos`: pausa, fallo) van como una línea de Nomos en `faint` (el fallo en `bad`). La caja de escribir, pegada abajo, crece hasta 5 líneas; dentro, a la derecha, el botón de enviar (`arrow-up`). Debajo, la selección de la escena como chips vivos (hasta 3 y «y N más»), cada uno con su `x` y un «Quitar» para todos; lo quitado no vuelve hasta que cambie la selección; sin nada seleccionado, en `faint`: «Selecciona algo en la escena para hablar de eso». Al enviar viaja en `contexto.seleccion` solo lo que queda en los chips; el texto de la burbuja es solo lo que escribiste y el contexto va al tooltip.
- **Tareas:** tarjetas `s1` de una fila: punto de estado, título, y a la derecha el chip del agente. Agrupadas con un rótulo en `dim`: «Te esperan», «En marcha», «En cola», «Hechas» (esta última plegada). El detalle entra desde la derecha en 180 ms y trae arriba un «Volver».
- **Te esperan:** una tarjeta por cosa, con una línea de contexto en `dim` (de qué tarea viene), la pregunta en `fg` a 15 px y debajo las opciones. La recomendada es el botón principal y lleva «Recomendada» en `faint` debajo; las demás, de contorno. Una aprobación con imagen enseña la miniatura, y un clic la abre grande.
- **Equipo:** fila de 52 px por persona: punto de estado, nombre en seminegrita, frente en `dim`; segunda línea con lo que hace ahora; a la derecha, en `faint`, hace cuánto dio señal. Tú vas primero, con «(tú)». Un choque de reservas sale como una línea en `attn` dentro de su fila.
- **Cursor de un agente:** flecha de 16 px de su color con un borde de 1 px en `bg` para que se lea sobre cualquier fondo; pegada a ella, una etiqueta con fondo de su color, texto `inv`, radio 6 y el nombre en seminegrita seguido del rol. Debajo, en una pastilla `s1` con texto `fg`, lo que hace ahora. El tooltip es una tarjeta `s1` con línea `line2`, radio 10 y 12 px de margen: título de la tarea, qué hace, cuánto lleva, y dos listas cortas (qué toca, qué tiene reservado).
- **Caja de contorno:** línea de 2 px en pantalla del color del agente (no en unidades del mundo: tiene que verse igual de fina de cerca y de lejos), con las esquinas marcadas.

## Estados de una sección y confirmaciones

- Cada sección (Conversación, Tareas, Te esperan, y la ventana Equipo) tiene cuatro estados que salen de datos reales: cargando (aún no llegó la primera respuesta: filas fantasma con un brillo que las recorre), vacío (respuesta 2xx con lista vacía: el texto que enseña el siguiente paso), con contenido, y error (sin respuesta, código distinto de 2xx o JSON ilegible). Que Nomos no esté arrancado no es un error de la sección: lo dice la fila de estado y la sección sigue cargando. `GET /team` con `me: null` es «equipo apagado».
- El error es una línea con `circle-x` en `bad`, «No pude leer Nomos. Lo vuelvo a intentar en unos segundos.» y un botón «Reintentar» (`rotate-cw`) que gira mientras pide y cambia la línea a «Reintentando…». Arriba de cada sección, un botón pequeño «Recargar» con el mismo icono que confirma con «Actualizado ahora» en `faint` dos segundos.
- Lo que no tiene vuelta atrás pide confirmación en una tarjeta de Nomos encima de la ventana (no el diálogo gris del editor): una frase con qué va a pasar, el botón de la acción como principal y Cancelar; Esc cancela. Se usa al Parar Nomos, al elegir en una Decisión una opción que no es la recomendada y al Pedir cambios.

## Patrones

Palabras de Richard (2026-11-24): «Alinea mejor en las preguntas; el texto de abajo tiene que ser más grisecito. Estos son patrones de diseño: búscalos y aplícalos para el resto». Cada regla se comprueba en una captura. En Unity viven como clases de `Nomos.uss` (`.t-titulo`, `.t-etiqueta`, `.t-detalle`, `.t-meta`, `.fila-opcion`, `.col-control`, `.col-texto`, `.crece`, `.solo-inicio`); el C# solo pone clases.

1. **Tres niveles de texto.** Título y etiqueta en `fg`; descripción, detalle y ayuda en `dim`; hora, contadores y pistas en `faint`. Nunca dos niveles con el mismo color y peso. Pesos: título 600, etiqueta 500, cuerpo 400 (en Unity solo hay Geist normal y seminegrita: la etiqueta va en normal `fg` y se distingue del detalle por color y tamaño).
2. **Escala de tamaños cerrada:** 12 apoyo, 13 texto, 15 título de sección, 18 título de ventana. Ningún tamaño suelto.
3. **Control en columna fija.** Radio, casilla o icono de estado en una columna de 24 px; etiqueta y detalle comparten el mismo borde izquierdo y el detalle va debajo de la etiqueta, no del control. En una fila, icono, texto y botón comparten el centro vertical: la primera línea mide 20 px y todo se centra en ella. Si el texto ocupa varias líneas, el icono se queda a la altura de la primera (opciones, avisos, actividad, tarjetas, pasos). Se comprueba midiendo el centro de cada pieza, no a ojo.
4. **El chip va en la línea de la etiqueta**, centrado en vertical con ella, sin empujar el detalle.
5. **Ritmo de 4/8.** 4 dentro de un grupo (etiqueta–detalle), 8–12 entre filas, 12–16 entre bloques; 12 de relleno en todas las tarjetas. Sin valores sueltos (los 6 px que había pasaron a 4 u 8).
6. **Toda la fila es pulsable**, no solo el radio, con estado de paso del ratón (`s2`) y de pulsado (`s3`) que no mueven el contenido; zona mínima de 28 px de alto y 8 px entre zonas.
7. **Una acción principal por tarjeta.** Las demás, secundarias. Deshabilitado = el mismo botón con opacidad 0,4, no otro relleno.
8. **Estado con icono y texto, no solo color.**
9. **Foco visible y teclado:** flechas entre opciones, Enter envía, Esc cierra menús y confirmaciones.
10. **Texto largo:** se parte en líneas; si hay que cortar, puntos suspensivos y el texto completo al pasar el ratón.
11. **Cifras de ancho fijo** (Geist Mono) en horas y contadores.
12. **Movimiento con tres duraciones** (120 / 180 / 220 ms), salir más rápido que entrar, y nunca animar algo que desplace lo que la persona está leyendo.
13. **Sin instrucciones fijas.** Lo que se puede hacer va en el tooltip y en el menú; una tarjeta atascada enseña solo el motivo.
14. **Vacío, cargando y error** con la misma forma en todas las pestañas (`NomosCarga`: filas fantasma, texto que enseña el siguiente paso, línea de error con Reintentar).
15. **Nada de estilos sueltos desde el código.** Colores, tamaños, márgenes y alineaciones van en la hoja; el código solo pone clases. La única excepción es un dato: el color de cada agente.
16. **Datos de muestra coherentes** en las capturas: lo que dice un agente en su globo es lo mismo que dice su fila, y las horas y los estados cuadran entre sí.
17. **El menú de clic derecho es el del editor** (`GenericMenu`) y no se puede pintar con la hoja: sus textos siguen estas reglas (verbo y objeto, una acción por línea) y lo que no se puede hacer sale apagado, no escondido.

## Cómo se da por buena

No vale con que compile. Cada ventana se abre con datos de mentira que cubran sus estados y se captura:

- Nomos: parado, arrancando, y listo con cada una de las tres secciones (vacía, con contenido normal, con un error).
- Equipo: tres personas en tres estados, con un choque de reservas.
- Presencia: dos agentes a la vez en la escena, uno con el tooltip abierto.

Las capturas van a `docs/capturas/vivo/` (y `docs/capturas/vivo/unity/`), a 480×720 y 960×1080 las ventanas y a 1920×1080 la escena. Quien las hace las abre y las compara con esta página y con el panel web antes de entregar: que se lea de un vistazo qué pasa, que nada se vea plano, apretado, cortado o con el aspecto por defecto del editor, y que el contraste del texto pase 4,5:1.

## Iconos

Palabras de Richard (2026-11-24): «usa SVG bonitos de GitHub, busca que sea con estilos bonitos, minimalistas».

Los iconos son los de Lucide (licencia ISC), la misma familia que usa el panel web: trazo de 2 px, puntas redondas, sin relleno. Están en `plugin/NomosLive/Resources/Icons/` y `unity/com.nomos.live/Editor/Icons/` con su licencia. No se usan los iconos del editor ni se dibuja ninguno a mano con formas o caracteres. Si falta uno, se baja de `lucide-icons/lucide` y se añade a las dos carpetas.

- Tamaño 16 px junto a texto, 20 px solos en un botón. Color `dim` en reposo y `fg` al pasar el ratón o cuando están activos; los de estado llevan su color.
- Marcas del mensaje: `clock` (enviando), `check` (enviado), `check-check` en `faint` (entregado) y en `run` (leído), `circle-x` en `bad` (falló).
- Cursor de un agente: `mouse-pointer-2` relleno de su color con borde `bg`.
- Enviar: `arrow-up`. Volver: `chevron-left`. Quitar: `x`. Reintentar: `rotate-cw`. Parar y Seguir: `pause` y `play`.

## Sonidos

Palabras de Richard (2026-11-24): «agrégale sonidos de notificaciones y un icono de sound off y on arriba en parar» y «yo buscaría sonidos en GitHub para evitar usar sonidos tan malos».

| Qué | Cómo |
|---|---|
| Botón | Junto a «Pausar a Nomos», solo el icono: `volume-2` con sonido, `volume-x` sin él. Tooltip «Silenciar los avisos» / «Activar los avisos». Mismo alto y centro que «Pausar» (se mide en `Capturas.Correr -sonido`). Se guarda por persona en `EditorPrefs` (`Nomos.Sonidos.Activos`). |
| Cuándo suena | Llega una respuesta de Nomos (`respuesta`); algo nuevo te espera: una pregunta o una regla propuesta en el chat, o sube el número de decisiones y aprobaciones de `/status` (`espera`); un paso o una prueba acaba mal (`error`). |
| Reglas | Lo que ya estaba al abrir la ventana no suena; el mismo evento nunca suena dos veces; como mucho un sonido por refresco, el más urgente (error > te espera > respuesta). El tono varía ±4 % cada vez. Si no puede sonar, calla. |
| Los clips | Grabaciones CC0 de un repositorio de GitHub en `unity/com.nomos.live/Editor/Sonidos/` (`respuesta`, `espera`, `error`, `.ogg` o `.wav`), con su origen en `LEEME.txt`. Nada sintetizado. Si falta uno, ese aviso no suena. |

## El ratón dice qué se puede pulsar

Palabras de Richard (2026-11-24): «los elementos interactuables tienen que ser con cursor pointer».

Todo lo que responde a un clic (botones, filas, chips, segmentos, enlaces, fichas, el cursor de un agente) cambia el puntero del ratón a la mano al pasar por encima; lo desactivado, no. Cada motor lo pone en un solo sitio (una regla de la hoja de estilo en Unity, el estilo base de los botones y filas en Unreal) y lleva una prueba que falla si aparece algo pulsable sin la mano.

## La conversación está viva

Palabras de Richard (2026-11-24): «el diseño puede ser mejor, más vivo, más flexible, y que pueda mostrar una card para una tarea y le das clic y te lleve; rediséñalo más vivo, el chat está muy estático, muerto».

La conversación deja de ser una lista de burbujas de texto. Es el sitio donde se ve trabajar a Nomos: lo que crea, lo que toca y lo que necesita de ti aparece ahí mismo, se mueve cuando cambia y se puede pulsar. Mismos colores y letra; lo que cambia es el contenido y el movimiento.

### Lo que puede aparecer en el hilo

Cada cosa es un bloque distinto, no texto dentro de una burbuja:

- **Mensaje** (tuyo o de Nomos): burbuja, como hasta ahora. Varios seguidos del mismo autor se agrupan: solo el primero lleva nombre y solo el último la hora y las marcas.
- **Tarjeta de tarea:** cuando Nomos crea o menciona una tarea. Punto de estado con su palabra, título en seminegrita, una línea con lo que hace ahora y el chip del agente. Está viva: el estado, la línea y el agente cambian solos mientras la miras. Un clic lleva a esa tarea en la sección Tareas, con la tarjeta abriéndose hacia el detalle.
- **Tarjeta de decisión:** la pregunta y sus opciones, contestables sin salir del chat. Al elegir, la tarjeta se pliega a una línea («Elegiste Gris piedra») con su marca.
- **Tarjeta de aprobación:** qué está listo, su miniatura si la hay, y Aprobar / Pedir cambios.
- **Línea de actividad:** lo que un agente hace en la escena, en pequeño y con su color: «Director movió Main Camera». Un clic encuadra ese objeto en la escena. Varias seguidas se pliegan en un grupo («Director hizo 4 cambios») que se abre al pulsar.
- **Tarjeta de resultado:** cuando Nomos termina algo que se puede probar: qué hay nuevo en una frase y un botón para verlo (ir al objeto, abrir la tarea).
- **Aviso:** un fallo o algo que necesita de ti (sin sesión, en pausa), con su acción.

El servicio ya dice qué creó cada mensaje (`links` en `GET /messages`); lo que falte para pintar una tarjeta se pide a su ruta.

### Lo que se mueve

- **Entrada:** cada bloque nuevo sube 8 px y aparece en 180 ms. Los tuyos entran desde la caja de escribir.
- **Nomos escribiendo:** una burbuja con el nombre y el color del agente, tres puntos que laten y debajo, en `faint`, lo que hace en ese momento («leyendo tu mensaje», «escribiendo Tetris.cs»). Se convierte en la respuesta sin saltar.
- **Cambios de estado:** el punto cambia de color con un fundido de 180 ms y un latido; las marcas del mensaje se dibujan; un contador que cambia cuenta hasta su valor.
- **Trabajando ahora:** bajo la fila de estado, una franja con los agentes en marcha, su punto latiendo y lo que hacen. Sin nadie trabajando, no existe.
- **Pasar el ratón:** la tarjeta sube a `s2`, el borde pasa a `line2` y aparece a la derecha una flecha que dice que lleva a algún sitio.
- **Reacción:** entra con un pequeño rebote de 120 ms.
- **Cargar:** las filas fantasma tienen un brillo que las recorre.
- Nada de esto mueve lo que ya estabas leyendo: lo nuevo entra abajo.

### Cómo se navega

- Abre siempre en lo último. Si estás leyendo arriba y llega algo, no te arrastra: sale una pastilla «2 nuevos ↓» que te baja al pulsarla.
- Separadores de día («Hoy», «Ayer») y la hora de cada mensaje al pasar el ratón.
- Todo lo que nombra algo (una tarea, un objeto de la escena, un archivo) es pulsable y lleva allí.
- Con la conversación vacía, tres sugerencias pulsables según lo que haya («Baja la cámara 40 cm», «¿Qué estás haciendo?», «Enséñame lo último») que rellenan la caja.

### La caja de escribir

- Crece hasta 5 líneas. Debajo, los chips de lo seleccionado en la escena, que cambian en vivo y se pueden quitar.
- El botón de enviar se enciende (pasa a `fg`) cuando hay texto, y mientras envía se convierte en el reloj.
- `/` abre una lista corta de órdenes: parar, seguir, estado, recargar.
