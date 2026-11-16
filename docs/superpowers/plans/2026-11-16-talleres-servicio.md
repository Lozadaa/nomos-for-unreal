# Talleres de 3D y de interfaz (lado del servicio) — plan de implementación

> **Para quien lo ejecute:** sigue el plan tarea a tarea con superpowers:executing-plans. Cada paso lleva casilla (`- [ ]`).

**Objetivo:** el servicio de Nomos sabe ejecutar un taller: una cadena de tarjetas (imagen → modelo → ajustes → huesos → animación → en el juego) que para en cada una hasta que una persona decide, guarda versiones y permite repetir una sola tarjeta. Y sabe guardar la «ficha» de una pantalla de interfaz que el juego lee sin recompilar.

**Arquitectura:** un taller es una fila en la base con sus tarjetas; cada ejecución de una tarjeta es una orden de la cola que ya existe y cada resultado un artefacto. Los proveedores entran por adaptadores con la misma forma (Meshy primero). La ficha de interfaz es un JSON por pantalla en el juego y un lector en C++ dentro de la semilla.

**Tecnología:** Node ≥ 25, `node:sqlite`, `fetch`, el adaptador `adapters/meshy.ts` existente, Blender por línea de órdenes para ajustes locales, C++ de Unreal en `service/unreal/semilla` / `plantillas`. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, secciones «Taller 3D», «Talleres: la base común» y «Taller de UI» con «El editor en vivo».

**El panel no entra aquí.** Otra rama rehace el panel; este plan deja la API lista y documentada para que el lienzo y el editor la usen después.

## Restricciones globales

- Trabaja solo en este worktree (`nomos-wt/talleres-servicio`, rama `talleres-servicio`). No toques main, otros worktrees ni ningún juego.
- **Nunca llames a Meshy ni a ningún proveedor de verdad: gastan créditos.** Todas las pruebas usan `fetch` falso. No lances Unreal ni Blender reales.
- No leas, imprimas ni muevas claves de API. No cambies ajustes del sistema. Sin `git push` ni fusión. Un commit por tarea. `npm test` en verde antes de cada commit.
- Archivos tuyos: `service/src/talleres/*.ts`, `service/src/routes/talleres.ts`, `service/src/cli-taller.ts`, `service/src/handlers/taller.ts`, `service/src/ficha-ui.ts`, `service/src/routes/ficha-ui.ts`, lo nuevo bajo la semilla para leer la ficha, `skills/nomos/references/talleres.md`, y sus pruebas. En `adapters/meshy.ts` puedes ampliar. En `cli.ts`, `commands.ts`, `routes/index.ts`, `migrations.ts`, `schema.ts`, `config.ts` y `runner.ts` toca solo el registro. No toques `panel/`.
- Regla del juego que el taller respeta: el icono de un objeto es un render de su modelo 3D con el sombreado del juego; nunca se dibuja ni se genera aparte.

## Foco de revisión

1. Presupuesto: una tarjeta que cuesta créditos no se ejecuta si supera lo que queda; dice cuánto cuesta y cuánto queda.
2. Repetir una tarjeta marca «por rehacer» las que dependen de ella y **no** las ejecuta sola.
3. Una tarjeta en espera de decisión no bloquea otras tareas ni otros talleres.
4. Un proveedor que tarda o falla a medias: la tarjeta queda «falló» con una frase y se puede reintentar sin pagar dos veces lo ya generado (se reutiliza el id del trabajo remoto si existe).
5. Una ficha de interfaz con un valor imposible (radio negativo, fuente que no existe) se rechaza al guardar con el campo y el motivo; el juego nunca recibe una ficha rota.

---

### Tarea 1: modelo de un taller

**Archivos:** Crea `service/src/talleres/modelo.ts`, `service/src/talleres/plantillas.ts`, `tests/service/talleres-modelo.test.ts`. Modifica `migrations.ts`/`schema.ts`.

**Interfaces — produce:**
```ts
export type EstadoTarjeta = 'pendiente' | 'ejecutando' | 'espera decisión' | 'aprobada' | 'por rehacer' | 'falló' | 'omitida';
export type Tarjeta = {id: string; tipo: string; titulo: string; dependeDe: string[]; estado: EstadoTarjeta; parametros: Record<string, unknown>;
  versiones: {n: number; artefactos: string[]; creditos: number; creada: string; nota?: string}[]; elegida?: number; error?: string};
export type Taller = {id: string; plantilla: '3d' | 'ui'; titulo: string; taskId?: string; decide: 'persona' | 'director'; tarjetas: Tarjeta[]; creado: string};
export function crear(db, p: {plantilla: '3d' | 'ui'; titulo: string; taskId?: string; conHuesos?: boolean; decide?: 'persona' | 'director'}): Taller;
export function siguiente(t: Taller): Tarjeta | null;                         // la primera pendiente con todas sus dependencias aprobadas u omitidas
export function decidir(db, tallerId: string, tarjetaId: string, d: {accion: 'aprobar' | 'ajustar' | 'otra'; version?: number; nota?: string; parametros?: Record<string, unknown>}): Taller;
export function rehacer(db, tallerId: string, tarjetaId: string): Taller;     // esa a 'pendiente', sus descendientes aprobadas a 'por rehacer'
```
Tablas: `talleres(id, plantilla, titulo, task_id, decide, created_at)` y `taller_tarjetas(taller_id, id, tipo, titulo, depende_de, estado, parametros, versiones, elegida, error, updated_at)`.

Plantilla `3d`, en este orden y con estas dependencias: `encargo` → `imagen` → `vistas` (opcional) → `modelo` → `ajustes` (opcional) y, solo con `conHuesos`, `huesos` → `poses` → `animacion`; después `en-el-juego` (depende de `modelo` y de `ajustes`/`animacion` si existen) → `aprobar`. Sin `conHuesos`, esas tres nacen `omitida`.
Plantilla `ui`: `encargo` → `maqueta` → `estados` → `en-unreal` → `comparar` → `ajustes` → `en-partida` → `aprobar`.

- [ ] **Paso 1:** pruebas: las dos plantillas con sus dependencias exactas; `siguiente` en cada punto del camino; `decidir` `aprobar` fija `elegida` y desbloquea la siguiente; `ajustar` vuelve la tarjeta a `pendiente` con la nota y los parámetros nuevos, conservando las versiones; `otra` igual sin cambiar parámetros; `rehacer` marca solo los descendientes aprobados; un objeto sin huesos salta de `ajustes` a `en-el-juego`.
- [ ] **Paso 2:** implementa. Commit `feat(talleres): modelo de taller, tarjetas y decisiones`.

### Tarea 2: proveedores por adaptador

**Archivos:** Crea `service/src/talleres/proveedor.ts`, `service/src/talleres/meshy.ts`, `tests/service/talleres-proveedor.test.ts`. Amplía `service/src/adapters/meshy.ts`.

**Interfaces — produce:**
```ts
export type Operacion = 'texto-a-imagen' | 'imagen-a-imagen' | 'imagen-a-3d' | 'imagenes-a-3d' | 'retexturizar' | 'remallar' | 'redimensionar' | 'huesos' | 'animacion';
export type Trabajo = {id: string; estado: 'en cola' | 'en marcha' | 'hecho' | 'falló'; avance: number; archivos: {tipo: 'imagen' | 'glb' | 'fbx' | 'textura'; url: string}[]; creditos: number | null; error?: string};
export interface Proveedor { id: string; nombre: string; sabe: Operacion[];
  coste(op: Operacion, params: Record<string, unknown>): number;             // créditos estimados antes de ejecutar
  lanzar(op: Operacion, params: Record<string, unknown>): Promise<{id: string}>;
  consultar(op: Operacion, id: string): Promise<Trabajo>;
  saldo(): Promise<number | null>; }
export function proveedorPara(op: Operacion, config): Proveedor;             // `talleres.proveedores.<op>` o el primero que sepa
```
Meshy: confirma cada ruta y su coste en `https://docs.meshy.ai` (y su `llms.txt`) antes de escribirla, y anota la fecha de comprobación en un comentario, como hace el adaptador actual. La decisión del 2026-10-23 que prohíbe rig y animación en Meshy pasa a ser configuración: `talleres.meshy.huesos` (por defecto `false`); con `false`, `huesos` y `animacion` en Meshy fallan con «Este proyecto no usa Meshy para huesos ni animación».

- [ ] **Paso 1:** pruebas con `fetch` falso: cada operación llama a su ruta con el cuerpo esperado; `consultar` traduce los estados; sin clave → «Falta la clave de Meshy» sin intentar la llamada; `huesos` con la opción apagada falla con la frase; `proveedorPara` respeta la configuración.
- [ ] **Paso 2:** implementa. Commit `feat(talleres): proveedores por adaptador, Meshy primero`.

### Tarea 3: ejecutar tarjetas

**Archivos:** Crea `service/src/handlers/taller.ts`, `service/src/talleres/ejecutar.ts`, `service/src/talleres/blender.ts`, `tests/service/talleres-ejecutar.test.ts`.

**Interfaces — produce:** órdenes `taller.ejecutar` `{tallerId, tarjetaId}` y `taller.sondear` `{tallerId, tarjetaId, trabajoId}`. Qué hace cada tipo de tarjeta:
- `encargo`: pide al director (por el canal de mensajes al director que ya existe) un prompt base a partir del título, de `docs/direccion.md` y de `docs/gdd.md` del juego; el texto queda en `parametros.prompt` y la tarjeta en `espera decisión`.
- `imagen`: `texto-a-imagen` cuatro veces (una versión con cuatro artefactos); `ajustar` con nota usa `imagen-a-imagen` sobre la elegida.
- `vistas`: `imagen-a-imagen` para frente, lado y espalda.
- `modelo`: `imagenes-a-3d` si hay vistas, `imagen-a-3d` si no.
- `ajustes`: según `parametros.operacion`: `retexturizar`, `remallar`, `redimensionar` (proveedor) o `blender` (script entre `escalar`, `cortar-por-plano`, `alisar-normales`, `centrar-pivote`, `unir-mallas`, con sus números), ejecutado por `blender.ts` con Blender sin ventana.
- `huesos`, `animacion`: operación del proveedor o, con Meshy apagado para eso, el camino de retarget que Nomos ya tiene (`asset character`).
- `poses`: no genera nada; lista las poses de prueba de `talleres.poses` y queda en `espera decisión`.
- `en-el-juego`: encola la importación (`asset prepare`) y una captura con la cámara y el sombreado del juego, más el render de icono; todo vía las órdenes que ya existen.
- `aprobar`: mueve el asset a su sitio definitivo en `Content` y, si es un objeto, deja un pedido «Falta su fila de botín en docs/loot.md».
Antes de lanzar algo con coste: `coste` contra el saldo y contra el presupuesto de la tarea (`budgets`); si no llega, la tarjeta queda `falló` con «Cuesta N créditos y quedan M». Al terminar una tarjeta: `espera decisión`, evento `taller.espera` con el taller, la tarjeta y la miniatura (lo usarán los avisos). Con `decide: 'director'`, el evento va al director con la instrucción de abrir la imagen antes de decidir.

- [ ] **Paso 1:** pruebas con proveedor, Blender y órdenes falsos: el camino feliz de un objeto sin huesos de `encargo` a `aprobar` decidiendo en cada paso; el de un personaje con huesos; `ajustar` en `imagen` no regenera el modelo ya hecho pero lo marca «por rehacer»; coste mayor que el saldo; proveedor que falla a mitad y reintento que reutiliza el `trabajoId`; dos talleres a la vez no se estorban; cada versión guarda sus créditos y la suma del taller coincide.
- [ ] **Paso 2:** implementa. Commit `feat(talleres): cada tarjeta se ejecuta, espera decisión y guarda versiones`.

### Tarea 4: API y órdenes

**Archivos:** Crea `service/src/routes/talleres.ts`, `service/src/cli-taller.ts`, con pruebas.

**Interfaces — produce:** `GET /talleres`, `GET /talleres/:id` (con cada tarjeta, sus versiones y URLs de artefactos), `POST /talleres` `{plantilla, titulo, taskId?, conHuesos?}`, `POST /talleres/:id/tarjetas/:tarjeta/ejecutar`, `…/decidir` `{accion, version?, nota?, parametros?}`, `…/rehacer`, `GET /talleres/pendientes` (todas las tarjetas en `espera decisión`, de todos los talleres: la bandeja «Te toca a ti»), `GET /talleres/:id/coste` (gastado y estimado de lo que falta). CLI equivalente: `nomos taller crear|ver|ejecutar|decidir|rehacer|pendientes`.

- [ ] **Paso 1:** pruebas de cada ruta y de dos órdenes de CLI de extremo a extremo con falsos.
- [ ] **Paso 2:** implementa. Escribe `docs/api-talleres.md`: cada ruta con un ejemplo de petición y respuesta, para quien haga el lienzo del panel. Commit `feat(talleres): API y órdenes`.

### Tarea 5: ficha de interfaz que Unreal lee

**Archivos:** Crea `service/src/ficha-ui.ts`, `service/src/routes/ficha-ui.ts`, `tests/service/ficha-ui.test.ts`; en la semilla (`service/unreal/semilla` o `plantillas`, donde viva el C++ del juego base): `<Juego>FichaUI.h/.cpp`.

**Interfaces — produce:**
```ts
export type Pieza = {id: string; tipo: 'caja' | 'texto' | 'imagen' | 'boton' | 'barra' | 'lista' | 'casilla'; hijos?: Pieza[];
  estilo: Estilo; estados?: Partial<Record<'encima' | 'pulsado' | 'apagado' | 'foco', Partial<Estilo>>>; transicion?: {ms: number; curva: 'lineal' | 'suave' | 'rebote'}; nota?: string};
export type Estilo = {ancho?: number; alto?: number; relleno?: [number, number, number, number]; separacion?: number; fuente?: string; tamanoLetra?: number; peso?: number;
  color?: string; fondo?: string; material?: string; radio?: number; borde?: {grosor: number; color: string}; sombra?: {x: number; y: number; desenfoque: number; color: string}; opacidad?: number};
export type Ficha = {pantalla: string; version: number; base: [number, number]; raiz: Pieza; entrada?: {ms: number; curva: string}; salida?: {ms: number; curva: string}};
export function validar(f: unknown, catalogo: {fuentes: string[]; materiales: string[]}): {ok: true; ficha: Ficha} | {ok: false; errores: {campo: string; motivo: string}[]};
export function guardar(projectDir: string, f: Ficha): string;          // Content/UI/Fichas/<pantalla>.json, atómico, sube `version`
export function leer(projectDir: string, pantalla: string): Ficha | null;
```
Rutas: `GET /ui/fichas`, `GET /ui/fichas/:pantalla`, `PUT /ui/fichas/:pantalla` (valida y guarda), `GET /ui/catalogo` (fuentes de `Content/Fuentes` y materiales de interfaz del juego, con una muestra PNG por material si existe en `docs/ui/muestras/`).
Lado Unreal: `U<Juego>FichaUI::Aplicar(UWidget* Raiz, const FString& Pantalla)` busca cada pieza por su `id` (el nombre del widget) y le aplica el estilo de su estado actual: tamaño, relleno, fuente y tamaño, colores, pincel de caja redondeada con radio y contorno, opacidad y material; en compilaciones que no son de entrega vigila el archivo y vuelve a aplicar al cambiar. Si el `id` no existe en el widget, lo anota en el log una vez y sigue. Un widget ya escrito sigue funcionando sin ficha.

- [ ] **Paso 1:** pruebas de `validar` (un caso por tipo de error: radio negativo, color mal escrito, fuente o material fuera del catálogo, `id` repetido, tipo desconocido) y de `guardar`/`leer` (versión que sube, escritura atómica, ruta con espacios).
- [ ] **Paso 2:** implementa el servicio y el C++ de la semilla. El C++ no se puede compilar aquí: revísalo contra las trampas de `skills/ue-oficio` (contorno de `RoundedBox`, `FSlateFontInfo`, margen 0 en `FSlateBorderBrush`, textura retenida en `UPROPERTY`) y dilo en el informe como no compilado.
- [ ] **Paso 3:** commit `feat(ui): ficha de pantalla que el juego lee sin recompilar`.

### Tarea 6: referencia y cierre

- [ ] `skills/nomos/references/talleres.md` (una pantalla): qué es un taller, cuándo abrir uno en vez de una tarea normal (todo modelo 3D y toda pantalla nueva), que en un taller decide la persona salvo que el proyecto diga otra cosa, y que el coste se dice antes de ejecutar.
- [ ] `docs/aceptacion-talleres.md`: cada punto de «Taller 3D», «Talleres: la base común» y «Taller de UI» de la spec → hecho, parcial, o del panel (fuera de este plan), con su prueba. Di claro que nada se probó contra Meshy, Blender ni Unreal reales, y qué habría que ejecutar para probarlo y cuánto costaría en créditos.
- [ ] `npm test`. Commit. No fusiones ni hagas push.
