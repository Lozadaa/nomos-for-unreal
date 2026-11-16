# Panel de product owner — plan de implementación

> **Para quien lo ejecute:** sigue el plan tarea a tarea con superpowers:executing-plans. Cada paso lleva casilla (`- [ ]`).

**Objetivo:** el panel de Nomos pasa a ser un panel administrativo con barra lateral que enseña, sin preguntar, qué se hace, quién lo hace, qué espera decisión y cómo es el juego por dentro.

**Arquitectura:** se conserva el panel (React 19, Vite, Tailwind 4, shadcn, React Router) y su acceso a datos (`store.ts`, `sse.ts`, `api.ts`). Cambia la carcasa, las vistas de primer nivel y el aspecto. El Estudio es nuevo: el servicio sirve «tableros» definidos en archivos del juego y el panel los pinta con un catálogo fijo de vistas hechas con D3.

**Tecnología:** lo que ya hay, más `d3` y `@fontsource-variable/geist`. Nada más sin justificarlo en el commit.

**Spec:** `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, secciones «Fase 2 · Panel de product owner», «Tableros del juego» y «Galería».

**Maqueta aprobada por Richard («ME ENCANTA», 2026-11-16):** `docs/design/panel-maqueta.html` (ábrela en un navegador; navega por `#inicio`, `#tareas`, `#equipo`, `#estudio`, `#armas`, `#botin`, `#animaciones`, `#guantelete`, `#inventario`) y las capturas `docs/design/foto-*.png`. Es la referencia de aspecto, densidad y comportamiento. Sus tokens de color, radios y tipografía están en el `:root` de su `<style>`: cópialos.

## Restricciones globales

- Trabaja solo en este worktree (`nomos-wt/panel-po`, rama `panel-po`). No toques `Documents/nomos` (main), otros worktrees ni ningún juego.
- No arranques un servicio de Nomos sobre datos reales; usa los temporales y falsos de las pruebas.
- No cambies ajustes del sistema ni mates procesos que no lanzaste tú. No imprimas tokens ni `service.json`.
- Sin `git push`. Un commit por tarea, mensaje en español como los del repo.
- `npm run test:panel` y `npm test` en verde antes de cada commit; `npm run build` al final de cada tarea de panel.
- En `service/src` solo puedes crear archivos nuevos (`tableros.ts`, `routes/tableros.ts`, `routes/proveedores.ts`, `cli-tablero.ts`) y tocar lo mínimo para registrarlos (`routes/index.ts`, `cli.ts`, `migrations.ts`, `schema.ts`). Otra rama está cambiando `runner.ts`, `recovery.ts`, `retention.ts`, `clean.ts`, `scheduler-admission.ts` y `handlers/finalize.ts`: no los toques.
- Ninguna función existente del panel se pierde: lo que hoy tiene vista (Entregas, Catálogo, Presupuesto, Capacidades, Proyectos, Chat, Decisiones, Por aprobar, Actividad, Producción) sigue siendo alcanzable, aunque cambie de sitio.

### Reglas de producto (palabras de Richard; mandan sobre cualquier costumbre)

- «Yo soy product owner, no me interesan tus cosas internas»: nada de herramientas llamadas, rutas, commits ni código a la vista. Lo técnico va tras un «Detalle técnico» plegado.
- Lista de tareas «en texto… con la cara o avatar de GitHub de cada owner, su descripción corta y un chip con la categoría», «ordenadas por prioridad», «que se abra en un modal en vez de un drawer», con filtro por persona y «cuánto lleva una tarea ejecutándose y cuánto está planeado que dure».
- «Usar elementos más comunes y no tan disruptivos»: piezas de shadcn tal cual. Barra lateral plegable, «más compacto»: cuatro entradas.
- Sin franjas fijas de ayuda ni filas fijas de botones para el elemento elegido: la información sale al pasar el ratón y las acciones en el menú de clic derecho (con un botón «⋯» equivalente para táctil y teclado).
- «Las secciones deben ocupar 100 % width».
- El color solo informa (estado, prioridad, rareza, atención). La acción principal es clara sobre oscuro. Tema oscuro por defecto con negro real, y tema claro completo.
- Todo texto de la interfaz en español, corto, en frases; sin mayúsculas sostenidas ni cadenas unidas con puntos medios.
- Móvil (375 px): la barra pasa abajo con las cuatro entradas; ninguna vista desborda en horizontal.

## Foco de revisión

1. Juego sin equipo (una sola persona, sin `team`): Equipo y los filtros por persona siguen funcionando con una sola fila.
2. Tarea sin dueño, sin prioridad o sin minutos previstos: se muestra con valores neutros, nunca rompe el orden ni la fila.
3. Un tablero cuyo archivo de datos no existe o tiene columnas distintas: la vista dice qué falta en una frase; el Estudio no se cae.
4. CSV con comas dentro de un campo entre comillas y líneas en blanco (`Objetos.csv` de Elsefall las tiene).
5. Avatares de GitHub que no cargan (sin red, usuario sin `github`): iniciales sobre fondo neutro, sin salto de tamaño.

---

### Tarea 1: tema y carcasa

**Archivos:** Modifica `panel/src/styles/theme.css`, `panel/src/shell/Layout.tsx`, `panel/src/shell/Header.tsx`, `panel/src/App.tsx`, `panel/package.json`. Crea `panel/src/shell/Sidebar.tsx`, `panel/src/shell/Salud.tsx`, `panel/src/components/ui/sidebar.tsx` (shadcn), `panel/src/shell/Layout.test.tsx`.

**Interfaces — produce:** rutas `/` (Inicio), `/tareas`, `/equipo`, `/estudio`, `/estudio/:tablero`. Las rutas antiguas siguen resolviendo. `useSidebar(): {plegada: boolean; alternar: () => void}` guardado en `localStorage` bajo `nomos.barra` con `try/catch`.

- [ ] **Paso 1:** pruebas (`Layout.test.tsx`):
  - la barra tiene exactamente cuatro entradas en este orden: Inicio, Tareas, Equipo, Estudio; la actual lleva `aria-current="page"`; «Tareas» muestra el número de decisiones y aprobaciones abiertas y no muestra nada si es cero;
  - abajo hay Builds, Gasto, Ajustes y Plegar, cada uno con `aria-label`; plegar deja solo iconos y se recuerda al recargar;
  - `/estudio/armas` deja «Estudio» como actual y la miga dice «Estudio / <título del tablero>»;
  - la franja de salud muestra servicio, workers, quién tiene Unreal, disco y build a partir de `Status`; un dato que falta se omite, no sale «undefined».
- [ ] **Paso 2:** pasa los tokens de la maqueta a `theme.css` (oscuro y claro) e instala `@fontsource-variable/geist` (Geist para texto, Geist Mono solo para cifras). Añade el componente `sidebar` de shadcn.
- [ ] **Paso 3:** implementa la carcasa: barra, barra superior (miga, buscador que abre el `CommandMenu` existente y también con «/», píldora «En vivo» ligada al estado de `sse.ts`, avatar propio) y franja de salud. Destinos de los iconos: Builds → la vista de producción/jugar, Gasto → Presupuesto, Ajustes → una página con enlaces a Capacidades, Proyectos, Catálogo, Entregas, Actividad y Estilo. El chat con el director queda accesible desde la barra superior.
- [ ] **Paso 4:** `npm run test:panel`, `npm run build`. Commit `feat(panel): barra lateral, barra superior y tema nuevo`.

### Tarea 2: datos que faltan para la lista (servicio)

**Archivos:** Modifica `service/src/migrations.ts`, `service/src/schema.ts`, `service/src/routes/tasks.ts`, `service/src/cli.ts` (o el archivo donde vive `task create`), `service/src/team.ts`, `panel/src/lib/tasks.ts`. Pruebas en `tests/service/` y `tests/cli.test.ts`.

**Interfaces — produce:**
- columna `tasks.planned_minutes INTEGER` (nula = sin previsión); `nomos task create … --minutes <n>`; `Task.plannedMinutes?: number` en la API y en `panel/src/lib/tasks.ts`.
- `Task.startedAt?: string`: comienzo del run de implementación más reciente (se calcula en la ruta, no se guarda).
- `Task.ahora?: string`: frase de persona con lo que hace ahora. Función pura `export function ahora(t: {state: string; waitReason?: string | null}, ultimaOrden?: {type: string; state: string}): string` en `service/src/ahora.ts` con esta tabla: `worker.start|worker.poll` en `implementando` → «Implementando»; `checks.run` → «Compilando y comprobando»; `ui.cycle` → «Capturando la pantalla»; `review.start|review.poll` → «El revisor mira el trabajo»; `integrate.run|integrate.lfs` → «Integrando en main»; `finalize.run` → «Cerrando»; con `waitReason` → ese texto tal cual; `preparada` sin motivo → «En cola»; otro caso → la etiqueta del estado.
- identidad de equipo con `github?: string` (`nomos team init … --github <usuario>`), publicada en la ficha del equipo y devuelta en la ruta de equipo. `avatarUrl(github?: string): string | null` en `panel/src/lib/avatar.ts` → `https://github.com/<usuario>.png?size=64`.

- [ ] **Paso 1:** pruebas: la migración añade la columna sin perder filas; `task create --minutes 45` la guarda; la ruta devuelve `plannedMinutes`, `startedAt` y `ahora`; cada fila de la tabla de `ahora` como caso; `team init --github` aparece en la ficha.
- [ ] **Paso 2:** implementa. `npm test`. Commit `feat(tareas): minutos previstos, qué hace ahora y usuario de GitHub`.

### Tarea 3: Tareas y modal

**Archivos:** Crea `panel/src/views/Tareas.tsx`, `panel/src/views/TareaModal.tsx`, `panel/src/components/FilaTarea.tsx`, `panel/src/components/Avatar.tsx`, `panel/src/components/MenuTarea.tsx`, con sus pruebas. `TaskSheet.tsx` deja de usarse como cajón: su contenido técnico (`TaskTabs`) se monta dentro del «Detalle técnico» del modal.

- [ ] **Paso 1:** pruebas:
  - las filas salen ordenadas por prioridad y, a igual prioridad, por antigüedad; una tarea sin prioridad va al final;
  - cada fila muestra chip de prioridad, avatar del dueño con `alt` su nombre, título, la frase `ahora`, categoría, chip de estado, barra de avance y «40 de 90 min»; pasada de lo previsto, la barra y el tiempo llevan la clase de aviso y el texto «130 de 90 min»; sin previsión dice «40 min»;
  - pulsar el avatar de una persona en los filtros deja solo sus tareas y marca `aria-pressed`; «Todos» las devuelve;
  - la pestaña «Te toca a ti» lista decisiones abiertas y aprobaciones pendientes como tarjetas con imagen (si la hay) y las acciones Aprobar, Ajustar y Otra opción;
  - el buscador filtra por título, descripción, categoría e identificador y, sin resultados, dice «Ninguna tarea coincide con esa búsqueda»;
  - clic en una fila abre un `dialog` (no un `sheet`) con: qué se pidió (sección «Qué» de la spec), ahora mismo, tiempo, quién la lleva, la última captura si existe, un campo «Añadir una corrección» y las acciones Enviar corrección, Apurar y Parar aquí; «Detalle técnico» está plegado al abrir;
  - clic derecho en una fila (y el botón «⋯») abre el mismo menú: Apurar, Parar aquí, Añadir una corrección, Mover antes de otra, Cambiar quién la hace.
- [ ] **Paso 2:** implementa con las piezas de shadcn (`dialog`, `dropdown-menu`, `tabs`, `badge`). Acciones: Enviar corrección usa el envío al worker que ya existe; Apurar pone prioridad 1 con actualización optimista (`patchTask`); Parar aquí usa el `hold` existente. «Mover antes de otra» y «Cambiar quién la hace» abren su selector y llaman a la ruta que exista; si no existe ruta, deja la entrada desactivada con el motivo en el `title` y anótalo en el commit.
- [ ] **Paso 3:** a 375 px la fila se apila como en la maqueta. `npm run test:panel`, `npm run build`. Commit `feat(panel): lista de tareas por prioridad y tarea en modal`.

### Tarea 4: Inicio

**Archivos:** Reescribe `panel/src/views/Inicio.tsx` y su prueba. Crea `panel/src/charts/CerradasPorDia.tsx`, `panel/src/charts/EnMarchaPorPersona.tsx`, `panel/src/lib/cifras.ts`, `service/src/routes/proveedores.ts` con prueba.

**Interfaces — produce:**
- `GET /proveedores` → `{id: string; nombre: string; para: string; queda: number | null; total: number | null; unidad: string; renueva: string | null; apagado?: boolean}[]`. Meshy sale del saldo que ya se consulta; los demás, de `config.json` → `providers.<id>` (`total`, `unidad`, `renueva`) y de lo gastado que conste; lo que no se sabe va `null`.
- `cifras.ts`: `cerradasPorDia(tareas: Task[], dias: number, hoy: Date): {dia: string; porPersona: Record<string, number>}[]`, `enMarchaPorPersona(tareas: Task[]): {persona: string; implementando: number; revisando: number; esperaDecision: number}[]`, `horaDeFin(tareas: Task[], ahora: Date): Date | null` (suma lo que queda de lo previsto de las tareas abiertas, repartido entre las que corren a la vez; `null` si ninguna tiene previsión).

- [ ] **Paso 1:** pruebas de `cifras.ts` con fechas fijas (incluye una tarea cerrada ayer a las 23:59 hora local y otra a las 00:01) y de la ruta de proveedores (Meshy con saldo, uno solo con total declarado, uno apagado).
- [ ] **Paso 2:** pruebas de la vista: saludo con el nombre propio y la frase «N cosas esperan tu decisión» (o «Nada espera tu decisión»); resumen con en marcha, en cola, cerradas hoy y la hora de fin (se omite si es `null`); «Te toca a ti»; tabla «En marcha»; «Lo último hecho» con miniatura; los dos gráficos; proveedores con barra de lo que queda sobre el total, en ámbar por debajo de un cuarto, «apagado» o «sin dato» cuando toque.
- [ ] **Paso 3:** implementa. Los gráficos con D3 siguen la maqueta: barras agrupadas por día con la cifra encima y una serie por persona; barra apilada por persona con el número dentro. Cada gráfico lleva `role="img"` y un `aria-label` con su conclusión. Se redibujan al cambiar el ancho.
- [ ] **Paso 4:** `npm test`, `npm run test:panel`, `npm run build`. Commit `feat(panel): inicio con lo que te toca, gráficos por persona y proveedores`.

### Tarea 5: Equipo

**Archivos:** Reescribe `panel/src/views/Equipo.tsx` y su prueba.

- [ ] **Paso 1:** pruebas: una tarjeta por persona (la propia primero) con avatar, frente, presencia («Trabajando» si su ficha se actualizó hace menos de 2 minutos; si no, «Visto hace N minutos»), cuántas cerró en 7 días con su línea por día, sus tareas en marcha en lista compacta, y los botones «Crearle una tarea» y «Dejarle un recado» (usan lo que ya hace `team.ask`); sin equipo configurado, una sola tarjeta y una frase que dice cómo invitar a alguien.
- [ ] **Paso 2:** implementa. `npm run test:panel`, `npm run build`. Commit `feat(panel): equipo con presencia y trabajo de cada persona`.

### Tarea 6: tableros en el servicio

**Archivos:** Crea `service/src/tableros.ts`, `service/src/csv.ts`, `service/src/routes/tableros.ts`, `service/src/cli-tablero.ts`, `skills/nomos/references/tableros.md`, `tests/service/tableros.test.ts`, `tests/fixtures/tableros/` (dos definiciones y sus CSV recortados de Elsefall). Modifica `service/src/routes/index.ts`, `service/src/cli.ts`, `service/src/migrations.ts`, `skills/nomos/SKILL.md` (una línea que apunte a la referencia).

**Interfaces — produce:**
```ts
export type Vista = 'red' | 'calor' | 'galeria' | 'lienzo' | 'fichas';
export const VISTAS: {id: Vista; nombre: string; sirvePara: string; datos: string}[];   // el catálogo que lee la IA
export type Definicion = {id: string; titulo: string; vista: Vista; descripcion?: string; fuente: Fuente};
export type Fuente =
  | {tipo: 'csv'; archivo: string; filtro?: Record<string, string[]>; columnas: Record<string, string>}   // rutas relativas al juego
  | {tipo: 'json'; archivo: string};                                                                      // ya con la forma de la vista
export type Tablero = {id: string; titulo: string; vista: Vista; descripcion?: string; datos: unknown; fuente: string; leidoEn: string; aviso?: string};
export function leerDefiniciones(projectDir: string): Definicion[];          // docs/tableros/*.json del juego
export function resolver(projectDir: string, def: Definicion): Tablero;      // nunca lanza: si falta algo, datos vacíos y `aviso`
export function parseCsv(text: string): Record<string, string>[];           // comillas, comas dentro de comillas, líneas vacías
```
Formas de `datos` por vista:
- `red`: `{izquierda: {id, titulo, sub?, imagen?}[]; derecha: {id, titulo}[]; enlaces: {de: string; a: string; clase: string}[]; clases: {id: string; nombre: string}[]}`
- `calor`: `{columnas: string[]; filas: {titulo: string; sub?: string; valores: number[]}[]; unidad: string}`
- `fichas`: `{columnas: {id: string; nombre: string}[]; grupos: {titulo: string; filas: Record<string, string>[]}[]}`
- `galeria`: `{filas: {id, titulo, sub?, celdas: {id, titulo, media: {tipo: 'video' | 'tira' | 'imagen'; url: string; cuadros?: number}}[]}[]}`
- `lienzo`: `{nodos: {id, titulo, nota?, estado: 'hecho' | 'toca' | 'pendiente'; imagen?: string}[]; aristas: [string, string][]}`

Rutas: `GET /tableros` (lista sin datos), `GET /tableros/:id` (resuelto), `GET /tableros/vistas` (el catálogo), `POST /tableros/:id/celdas/:celda` con `{estado: 'bien' | 'error' | 'sin revisar'; nota?: string}` (tabla nueva `tablero_celdas(tablero, celda, estado, nota, updated_at)`), `POST /tableros/:id/reportes` (crea **una** tarea con todas las celdas en `error` y sus notas, y devuelve su id).
CLI: `nomos tablero vistas`, `nomos tablero listar`, `nomos tablero crear --file <def.json>` (valida contra `VISTAS` y copia a `docs/tableros/`), `nomos tablero ver <id>` (imprime el resuelto).

- [ ] **Paso 1:** pruebas: `parseCsv` con comas entre comillas y líneas vacías; `resolver` de la definición de armas da los objetos y ataques esperados del fixture y enlaces por botón a partir de la columna `Acciones` (`LMB:X|RMB:Y|Q:Z`); la de rareza da 14 filas × 5 columnas; archivo inexistente → `aviso` «No encuentro Content/…/Objetos.csv» y datos vacíos; una definición con `vista` desconocida se rechaza en `crear` con la lista de vistas válidas; estado de celda se guarda y vuelve en `GET`; `reportes` crea una sola tarea con N notas y ninguna si no hay errores.
- [ ] **Paso 2:** implementa. Las rutas de imagen o vídeo dentro del juego se sirven por la ruta de artefactos o estáticos que ya exista, limitadas al directorio del juego (comprueba que `../` no salga de él, con prueba).
- [ ] **Paso 3:** `tableros.md` (una pantalla): qué es un tablero, el catálogo con «sirve para», cuándo proponer uno sin que lo pidan (una tarea toca un sistema con más de una docena de elementos), y que toda tarea que cambie datos de un tablero lo diga en su resumen de cierre.
- [ ] **Paso 4:** `npm test`. Commit `feat(tableros): el servicio sirve tableros del juego con un catálogo de vistas`.

### Tarea 7: Estudio y sus vistas con D3

**Archivos:** Crea `panel/src/views/Estudio.tsx`, `panel/src/views/TableroPagina.tsx`, `panel/src/tableros/Red.tsx`, `Calor.tsx`, `Fichas.tsx`, `Galeria.tsx`, `Lienzo.tsx`, `panel/src/tableros/tipos.ts` (los tipos de la tarea 6), con una prueba por vista.

- [ ] **Paso 1:** pruebas:
  - Estudio: una tarjeta por tablero con su vista como chip, título y descripción; un formulario «Pedir un tablero nuevo» que manda el texto al director por el canal de mensajes existente; el catálogo de vistas leído de `/tableros/vistas`; sin tableros, un estado vacío que explica qué es y cómo pedir el primero;
  - `Red`: dibuja un nodo por cada lado y una línea por enlace con la clase como color y su leyenda; al enfocar o pasar por un nodo, solo sus líneas quedan destacadas; cada lado dice «lo tienen N» cuando un nodo derecho recibe más de un enlace; hay una tabla equivalente debajo para lector de pantalla;
  - `Calor`: una celda por valor con el número y la unidad, intensidad proporcional al valor, cero como texto atenuado;
  - `Fichas`: tabla por grupos con cabecera de grupo;
  - `Galeria`: una fila por personaje y una casilla por animación que **reproduce** el medio (vídeo en bucle y silenciado, o tira de cuadros animada con `steps`); sello de estado sobre la casilla; clic abre el modal con el medio grande, la nota y «Reportar error» / «Está bien»; clic derecho y «⋯» dan lo mismo; el botón «Enviar N reportes» solo existe si N > 0 y llama a `/reportes`; con `prefers-reduced-motion` no se reproduce sola;
  - `Lienzo`: nodos y aristas, arrastrar el fondo mueve, la rueda acerca, los nodos se recolocan y su posición se recuerda por tablero; controles Acercar, Alejar y Ver todo con `aria-label`; al abrir, el nodo en estado `toca` queda a la vista.
- [ ] **Paso 2:** implementa con D3 (`d3-zoom`, `d3-drag`, `d3-shape`, `d3-scale`), siguiendo la maqueta. El aviso de un tablero (`aviso`) se muestra arriba en una frase.
- [ ] **Paso 3:** `npm run test:panel`, `npm run build`. Commit `feat(panel): estudio con tableros y vistas en D3`.

### Tarea 8: mirar lo hecho

- [ ] **Paso 1:** con Playwright (ya está en el panel) y datos falsos equivalentes a los de la maqueta, captura a 1440×1000 y a 375×812, en oscuro y en claro: Inicio, Tareas, modal de tarea, Equipo, Estudio, un tablero de cada vista. Guarda en `docs/design/hecho/`.
- [ ] **Paso 2:** abre cada captura y compárala con su `docs/design/foto-*.png`. Corrige lo que se aparte: desbordes, texto cortado, columnas que se pisan, contraste por debajo de 4,5:1, estados sin foco visible. Repite hasta que no quede nada visible.
- [ ] **Paso 3:** escribe `docs/aceptacion-panel-po.md`: tabla con cada punto de la «Fase 2», de «Tableros del juego» y de «Galería» de la spec → hecho, parcial o fuera de este plan, con la prueba o la captura que lo respalda.
- [ ] **Paso 4:** `npm test`, `npm run test:panel`, `npm run build`. Commit `docs: aceptación del panel de product owner`. No fusiones en main ni hagas push.

## Fuera de este plan (van en los siguientes)

- Tareas como issues de GitHub, presencia por latido y avisos al móvil (fase 1 de la spec).
- Grabar en Unreal los vídeos de cada animación: aquí la galería reproduce los medios que la definición liste.
- Que los talleres ejecuten pasos (generar imagen, modelo, huesos) y el editor de interfaz que Unreal lee: aquí el lienzo solo enseña un flujo.
- Fases 3 y 4 de la spec.
