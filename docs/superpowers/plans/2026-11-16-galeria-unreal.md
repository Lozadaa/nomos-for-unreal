# Galería grabada en Unreal — plan de implementación

> **Para quien lo ejecute:** sigue el plan tarea a tarea con superpowers:executing-plans. Cada paso lleva casilla (`- [ ]`).

**Objetivo:** Nomos graba en Unreal un vídeo corto en bucle de cada combinación que hay que revisar (personaje × animación, personaje × arma, enemigo × ataque) y deja un archivo que el Estudio del panel pinta como galería.

**Arquitectura:** el juego declara qué combinar en `docs/galerias/<id>.json`. Una orden de Nomos resuelve las combinaciones, pide el turno de editor, ejecuta un script de Python de Unreal que coloca cada actor en un escenario neutro con la cámara y el sombreado del juego y vuelca cuadros; `ffmpeg` los une en `.webm`; el resultado se escribe como tablero de vista `galeria`.

**Tecnología:** Node ≥ 25, Python de Unreal (`service/unreal/`), `adapters/ffmpeg.ts` (ya existe), el turno de editor (`unreal-turn.ts`). Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-16-nomos-post-jam-design.md`, sección «Galería: todo lo del juego a la vista».

## Contrato con el panel (otra rama lo consume; no lo cambies)

El tablero resultante es `docs/tableros/<id>.json` con `{"id","titulo","vista":"galeria","fuente":{"tipo":"json","archivo":"docs/galerias/<id>.datos.json"}}` y `docs/galerias/<id>.datos.json` con:
```json
{"filas":[{"id":"heavy-hombre","titulo":"Heavy hombre","sub":"Jugador",
  "celdas":[{"id":"heavy-hombre:andar","titulo":"Andar","media":{"tipo":"video","url":"docs/galerias/<id>/heavy-hombre/andar.webm"}}]}]}
```
El estado de cada casilla (bien, error, sin revisar) lo guarda el servicio en otra rama; aquí solo se produce el medio y una marca `huella` por casilla para saber si hay que regrabar.

## Restricciones globales

- Trabaja solo en este worktree (`nomos-wt/galeria-unreal`, rama `galeria-unreal`). No toques main, otros worktrees ni ningún juego.
- **No lances Unreal.** El script de Python se escribe y se prueba en lo que sea puro (resolver combinaciones, nombres, huellas); la parte que necesita el editor se prueba con un lanzador falso que comprueba argumentos y simula los cuadros. No lances `ffmpeg` real salvo sobre cuadros generados por la propia prueba.
- No cambies ajustes del sistema, no imprimas tokens. Sin `git push` ni fusión. Un commit por tarea. `npm test` en verde antes de cada commit.
- Archivos tuyos: `service/src/galeria.ts`, `service/src/cli-galeria.ts`, `service/src/handlers/galeria.ts`, `service/unreal/nomos_galeria.py`, `skills/nomos/references/galeria.md`, y sus pruebas. En `cli.ts`, `commands.ts`, `config.ts` y `runner.ts` toca solo el registro. No toques `panel/`.

## Foco de revisión

1. Un personaje sin esa animación (no le toca) no genera casilla ni error.
2. Una animación que no carga en Unreal: su casilla sale con `media: null` y `error: "<frase>"`, y el resto se graba igual.
3. Regrabar solo lo que cambió: la huella sale del contenido de la malla, el clip y el material, no de la fecha.
4. Rutas con espacios y nombres con tildes en los archivos de salida.
5. Una grabación cancelada a medias no deja el archivo de datos a medio escribir (escritura atómica).

---

### Tarea 1: declarar y resolver combinaciones

**Archivos:** Crea `service/src/galeria.ts`, `tests/service/galeria.test.ts`, `tests/fixtures/galerias/`.

**Interfaces — produce:**
```ts
export type Definicion = {id: string; titulo: string; filas: Fila[]; camara?: 'juego' | 'frente'; segundos?: number; fps?: number; tamano?: [number, number]};
export type Fila = {id: string; titulo: string; sub?: string; malla: string; animBlueprint?: string;
  clips: ({id: string; titulo: string; asset: string} | {patron: string})[]};   // patron: comodín sobre una carpeta de /Game
export type Casilla = {fila: string; id: string; titulo: string; malla: string; clip: string; salida: string; huella: string};
export function leer(projectDir: string, id: string): Definicion;                              // docs/galerias/<id>.json, con errores que dicen qué falta
export function resolver(def: Definicion, existentes: (patron: string) => string[]): Casilla[];
export function pendientes(casillas: Casilla[], previo: {id: string; huella: string}[]): Casilla[];
export function escribirDatos(projectDir: string, def: Definicion, hechas: {casilla: Casilla; ok: boolean; error?: string}[]): void;   // atómico
```
Valores por defecto: `camara: 'juego'`, `segundos: 3`, `fps: 24`, `tamano: [480, 480]`.

- [ ] **Paso 1:** pruebas: una definición con dos filas y un `patron` da las casillas esperadas y ordenadas; `pendientes` omite las de misma huella; `escribirDatos` produce exactamente el JSON del contrato, con `media: null` y `error` en la que falló; una definición sin `malla` da «Falta "malla" en la fila <id>».
- [ ] **Paso 2:** implementa. Commit `feat(galería): declarar y resolver qué hay que grabar`.

### Tarea 2: grabar en Unreal

**Archivos:** Crea `service/unreal/nomos_galeria.py`, `service/src/handlers/galeria.ts`. Mira cómo graban `nomos_anim_capture.py`, `nomos_pie_capture.py` y `nomos_fastvfx_captura.py` y cómo se lanzan (`adapters/unreal-cmd.ts`, `editor/caliente.ts`): sigue el mismo patrón.

**Interfaces — produce:** orden `galeria.grabar` con carga `{projectDir, id, soloPendientes: boolean}`. El handler: resuelve, pide el turno de editor, ejecuta `nomos_galeria.py` con un archivo de trabajo (`lista de casillas`), recibe por cada casilla una carpeta de cuadros PNG, llama a `ffmpeg` (VP9, bucle limpio, sin audio, menos de 400 KB por clip), borra los cuadros y llama a `escribirDatos` y a escribir `docs/tableros/<id>.json`.

El script de Python, por casilla: nivel vacío con suelo neutro y la luz de `docs/direccion.md` si el juego la declara; malla esquelética con el clip en bucle; si `camara` es `'juego'`, la cámara del juego (lee de la definición `camaraJuego: {pitch, yaw, distancia, ortografica}`; si falta, tres cuartos a 35°); encuadre automático por los límites de la malla durante todo el clip; vuelca `segundos × fps` cuadros.

- [ ] **Paso 1:** pruebas del handler con lanzador y `ffmpeg` falsos: pide y suelta el turno de editor también si falla; una casilla cuyo script devuelve error no detiene las demás; `soloPendientes` graba solo las de huella distinta; los argumentos de `ffmpeg` son los esperados; el archivo de datos y el del tablero quedan escritos.
- [ ] **Paso 2:** implementa el handler y el script. En el script, separa en funciones puras lo comprobable sin editor (nombres de salida, plan de cuadros, encuadre a partir de unos límites dados) y pruébalas con `python -I` si hay Python en la máquina; si no lo hay, dilo en el informe.
- [ ] **Paso 3:** commit `feat(galería): grabar cada combinación en Unreal`.

### Tarea 3: órdenes y regrabado automático

**Archivos:** Crea `service/src/cli-galeria.ts` con prueba. Modifica el punto donde se cierra una integración para encolar el regrabado (un evento, no editar `handlers/integrate.ts`: suscríbete a `integration.completed` donde el servicio ya reacciona a eventos).

**Interfaces — produce:** `nomos galeria crear --file <def.json>` (valida y copia a `docs/galerias/`), `nomos galeria grabar <id> [--todo]`, `nomos galeria listar`. Tras `integration.completed`, si el diff de la integración toca algún asset referido por una galería (malla, clip, material), se encola `galeria.grabar` con `soloPendientes: true`.

- [ ] **Paso 1:** pruebas: `crear` rechaza una definición inválida diciendo qué falta; tras una integración que toca un clip de la galería se encola una sola orden; una que no toca nada no encola.
- [ ] **Paso 2:** implementa. Escribe `skills/nomos/references/galeria.md` (una pantalla): qué es, cómo declarar una, cuándo crearla sin que la pidan (toda tarea que añada personajes, enemigos o animaciones) y que la revisión de animaciones se hace en la galería, no describiendo fallos por chat.
- [ ] **Paso 3:** `npm test`. Commit `feat(galería): órdenes y regrabado al integrar`.

### Tarea 4: cierre

- [ ] `docs/aceptacion-galeria.md`: cada punto de «Galería» de la spec → hecho, parcial o fuera, con su prueba. Di claro que **no se grabó nada en un Unreal real**, qué orden hay que ejecutar en Elsefall para probarlo y qué puede fallar ahí (rutas de assets, cámara, sombreado). Incluye un ejemplo de `docs/galerias/animaciones.json` para Elsefall con filas de muestra (Heavy, Light, Esqueleto, Araña) y `patron` para sus clips, marcado como «por ajustar a las rutas reales». Commit. No fusiones ni hagas push.
