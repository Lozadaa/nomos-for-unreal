import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { Handler, WorkerContext } from '../runner.ts';
import { findFfmpeg, type Ffmpeg } from '../adapters/ffmpeg.ts';
import { quote, runLogged } from '../adapters/process.ts';
import { assetConfig } from '../catalog/paths.ts';
import { readConfig } from '../config.ts';
import { calienteActivo, ensureWarm, findUproject, runWarm, warmBeat } from '../editor/caliente.ts';
import { acquire, release } from '../leases.ts';
import { probeMachine, type MachineProbe } from '../machine.ts';
import type { DatabaseSync } from 'node:sqlite';
import { appendEvent } from '../store.ts';
import { readJson, writeAtomic } from '../atomic.ts';
import { enqueue } from '../commands.ts';
import { assetsDe, buscarAssets, contenidoAsset, escribirDatos, escribirTablero, leer, listar, pendientes, previas, resolver,
  defectos, type Casilla, type Definicion, type Hecha } from '../galeria.ts';

const scripts = join(import.meta.dirname, '..', '..', 'unreal');
export const scriptGaleria = join(scripts, 'nomos_galeria.py');
/** Tope por clip: lo que el panel carga de golpe en una tabla de 60 casillas. */
export const maxBytes = 400 * 1024;

/** Ejecuta el script en Unreal con `env`; `error` en frase si no terminó bien. En pruebas, un lanzador falso. */
export type Lanzador = (uproject: string, script: string, env: Record<string, string>, opts: {timeoutMs: number}) =>
  Promise<{ok: boolean; error: string | null}>;
export type GaleriaDeps = {lanzar?: Lanzador; ffmpeg?: (ctx: WorkerContext) => Ffmpeg | null; probe?: MachineProbe};
type Informe = {casillas?: {id: string; ok: boolean; error?: string | null; cuadros?: number; aviso?: string | null}[]; errores?: string[]};

/** El editor caliente del proyecto (lo arranca si hace falta), igual que FASTVFX y `nomos ue py`. */
const lanzarCaliente = (dataDir: string): Lanzador => async (uproject, script, env, {timeoutMs}) => {
  if (!calienteActivo()) throw new Error('La galería graba en el editor caliente: quita NOMOS_CALIENTE=off');
  const bin = assetConfig(dataDir).unrealPath ?? undefined;
  await ensureWarm(uproject, {bin});
  const r = await runWarm(uproject, script, env, {bin, timeoutMs});
  return {ok: r.ok, error: r.error};
};

/** Cuadros `frame_%04d.png` → WebM VP9 sin audio que se repite limpio (el último cuadro enlaza con el primero).
 *  Calidad constante con tope de bitrate; si aun así pasa de `maxBytes`, otra pasada más comprimida. */
export function argumentosWebm(cuadros: string, fps: number, salida: string, intento = 0): string[] {
  const [crf, tope] = intento ? ['48', '450k'] : ['40', '900k'];
  return ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(cuadros, 'frame_%04d.png'),
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-crf', crf, '-b:v', tope, '-deadline', 'good', '-row-mt', '1', '-an', salida];
}

export async function codificar(ff: Ffmpeg, cuadros: string, fps: number, salida: string): Promise<void> {
  mkdirSync(dirname(salida), {recursive: true});
  for (let intento = 0; intento < 2; intento++) {
    const {exitCode, log} = await runLogged(ff.bin, [...(ff.baseArgs ?? []), ...argumentosWebm(cuadros, fps, salida, intento)].map(quote), {timeoutMs: 120_000});
    if (exitCode !== 0 || !existsSync(salida)) throw new Error(`ffmpeg no pudo unir los cuadros: ${log.trim().split('\n').at(-1) ?? exitCode}`);
    if (statSync(salida).size <= maxBytes) return;
  }
}

/** Celdas anteriores que siguen valiendo: misma huella y el vídeo sigue en su sitio. */
function vigentes(projectDir: string, id: string): {id: string; huella: string}[] {
  return previas(projectDir, id).filter(c => c.huella && c.media && existsSync(join(projectDir, c.media.url)))
    .map(c => ({id: c.id, huella: c.huella!}));
}

/**
 * `galeria.grabar` {projectDir?, id, soloPendientes}: resuelve las casillas, toma el turno de Unreal (la reserva
 * `editor/<proyecto>`, la de las comprobaciones), graba en el editor caliente, une los cuadros con ffmpeg y escribe el
 * archivo de datos y el tablero. El turno se suelta siempre, también si algo falla. Una casilla que falla queda con
 * `media: null` y su `error`; las demás se graban igual.
 */
export function createGaleriaGrabar(deps: GaleriaDeps = {}): Handler {
  return async (command, ctx) => {
    const p = command.payload as {projectDir?: string; id?: string; soloPendientes?: boolean};
    if (typeof p.id !== 'string' || !p.id) throw new Error('invalid_command_payload');
    const projectDir = typeof p.projectDir === 'string' && p.projectDir ? p.projectDir : ctx.projectDir;
    const def = leer(projectDir, p.id);
    const casillas = resolver(def, patron => buscarAssets(projectDir, patron), contenidoAsset(projectDir));
    const previo = vigentes(projectDir, def.id);
    const grabar = p.soloPendientes ? pendientes(casillas, previo) : casillas;
    const guardadas = new Set(previo.map(c => `${c.id}\u0000${c.huella}`));
    const conservar = (c: Casilla) => !grabar.includes(c) && guardadas.has(`${c.id}\u0000${c.huella}`);
    if (!grabar.length) {
      escribirDatos(projectDir, def, casillas.map(c => ({casilla: c, ok: true})));
      escribirTablero(projectDir, def);
      return {galeria: def.id, grabadas: 0, conservadas: casillas.length, errores: 0};
    }
    const ff = deps.ffmpeg ? deps.ffmpeg(ctx) : findFfmpeg((readConfig(ctx.dataDir) as Record<string, unknown>).ffmpegPath);
    if (!ff) throw new Error('ffmpeg_missing: la galería necesita ffmpeg (winget install ffmpeg o ffmpegPath en config.json)');
    const uproject = findUproject(projectDir);
    // un editor a la vez: el caliente de este proyecto no cuenta como «otro»
    const m = (deps.probe ?? probeMachine)(), propio = warmBeat(uproject) ? 1 : 0;
    if (m.editors - propio > 0) return {deferred: true, reason: `Ya hay ${m.editors - propio} editor(es) de Unreal abiertos: la galería espera`, delayMs: 60_000};
    const recurso = `editor/${basename(uproject, '.uproject')}`;
    const reserva = acquire(ctx.db, command.id, 'galeria', [recurso]);
    if (!reserva.ok) return {deferred: true, reason: `Espera a que ${reserva.conflicts[0].taskId} suelte Unreal`, delayMs: 30_000};
    const tmp = mkdtempSync(join(tmpdir(), 'nomos-galeria-'));
    const resultados = new Map<string, Hecha>();
    const fps = def.fps ?? defectos.fps;
    try {
      appendEvent(ctx.db, 'galeria.grabando', null, {galeria: def.id, casillas: grabar.length, commandId: command.id});
      const trabajo = join(tmp, 'trabajo.json'), informe = join(tmp, 'informe.json');
      const filas = new Map(def.filas.map(f => [f.id, f]));
      const lote = grabar.map((c, i) => ({id: c.id, malla: c.malla, clip: c.clip, yaw: filas.get(c.fila)?.yaw ?? 0,
        animBlueprint: filas.get(c.fila)?.animBlueprint ?? null, cuadros: join(tmp, 'cuadros', String(i)).replace(/\\/g, '/')}));
      writeFileSync(trabajo, JSON.stringify(datosTrabajo(def, lote)), 'utf8');
      const timeoutMs = 3 * 60_000 + grabar.length * 90_000;
      let fallo: string | null = null;
      try {
        const r = await (deps.lanzar ?? lanzarCaliente(ctx.dataDir))(uproject, scriptGaleria, {NOMOS_GALERIA: trabajo, NOMOS_REPORT: informe}, {timeoutMs});
        if (!r.ok) fallo = r.error?.split('\n').filter(Boolean).at(-1) ?? 'el script de la galería falló';
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg === 'unreal_missing') throw e;
        fallo = msg.split('\n')[0];
      }
      let leido: Informe = {};
      try { leido = JSON.parse(readFileSync(informe, 'utf8')); } catch { /* sin informe: todas con el fallo del editor */ }
      for (const [i, c] of grabar.entries()) {
        const r = leido.casillas?.find(x => x.id === c.id);
        if (!r) { resultados.set(c.id, {casilla: c, ok: false, error: `Unreal no la grabó: ${fallo ?? leido.errores?.[0] ?? 'sin informe'}`}); continue; }
        if (!r.ok) { resultados.set(c.id, {casilla: c, ok: false, error: r.error || 'No se pudo grabar'}); continue; }
        try {
          await codificar(ff, lote[i].cuadros, fps, join(projectDir, c.salida));
          resultados.set(c.id, {casilla: c, ok: true});
        } catch (e) { resultados.set(c.id, {casilla: c, ok: false, error: e instanceof Error ? e.message : String(e)}); }
        rmSync(lote[i].cuadros, {recursive: true, force: true});
      }
    } finally {
      release(ctx.db, command.id);
      rmSync(tmp, {recursive: true, force: true});
    }
    const hechas = casillas.flatMap(c => resultados.get(c.id) ?? (conservar(c) ? [{casilla: c, ok: true}] : []));
    escribirDatos(projectDir, def, hechas);
    escribirTablero(projectDir, def);
    const errores = [...resultados.values()].filter(h => !h.ok);
    appendEvent(ctx.db, 'galeria.grabada', null, {galeria: def.id, grabadas: resultados.size - errores.length, errores: errores.length,
      commandId: command.id});
    return {galeria: def.id, grabadas: resultados.size - errores.length, conservadas: hechas.length - resultados.size, errores: errores.length,
      ...(errores.length ? {fallidas: errores.map(e => `${e.casilla.id}: ${e.error}`).slice(0, 20)} : {})};
  };
}

/** Lo que lee nomos_galeria.py (NOMOS_GALERIA). */
export function datosTrabajo(def: Definicion, casillas: Record<string, unknown>[]) {
  return {segundos: def.segundos ?? defectos.segundos, fps: def.fps ?? defectos.fps, tamano: def.tamano ?? defectos.tamano,
    camara: def.camara ?? defectos.camara, camaraJuego: def.camaraJuego ?? null, luz: def.luz ?? null,
    posproceso: def.posproceso ?? [], stencil: def.stencil ?? null, casillas};
}

export const createGaleriaHandlers = (deps: GaleriaDeps = {}): Record<string, Handler> => ({'galeria.grabar': createGaleriaGrabar(deps)});

/** Ruta de paquete `/Game/A/B` → `Content/A/B.uasset`, como sale en el diff de una integración. */
const enContent = (ruta: string) => /^\/Game\/(.+)$/.exec(ruta.split('.')[0])?.[1];
/** `…/Content/A/B.uasset` (o .uexp) → `A/B`; null si no es un asset. */
const deDiff = (archivo: string) => /(?:^|\/)Content\/(.+)\.(uasset|uexp)$/i.exec(archivo.replace(/\\/g, '/'))?.[1] ?? null;
/** Comodín de un patrón de la galería sobre la ruta `A/B` de Content. */
function cubre(patron: string, ruta: string): boolean {
  const p = enContent(patron);
  if (!p) return false;
  const partes = p.split('/'), nombre = partes.pop()!, recursivo = partes.at(-1) === '**';
  if (recursivo) partes.pop();
  const esc = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const carpeta = partes.map(esc).join('/'), archivo = nombre.split('*').map(esc).join('[^/]*');
  return new RegExp(`^${carpeta ? carpeta + '/' : ''}${recursivo ? '(?:.+/)?' : ''}${archivo}$`, 'i').test(ruta);
}

/** Galerías a las que les afecta un diff: tocan su malla, un clip, un material o el Anim Blueprint, o añaden un clip
 *  que cae en uno de sus patrones. */
export function galeriasAfectadas(projectDir: string, archivos: string[]): string[] {
  const tocados = archivos.map(deDiff).filter((r): r is string => !!r).map(r => r.toLowerCase());
  if (!tocados.length) return [];
  const out: string[] = [];
  for (const id of listar(projectDir)) {
    let def: Definicion;
    try { def = leer(projectDir, id); } catch { continue; }  // una definición rota no frena a las demás; `galeria crear` la valida
    const fijos = new Set(assetsDe(def, resolver(def, () => [])).map(a => enContent(a)?.toLowerCase()).filter(Boolean));
    const patrones = def.filas.flatMap(f => f.clips.flatMap(c => 'patron' in c ? [c.patron] : []));
    if (tocados.some(t => fijos.has(t) || patrones.some(p => cubre(p, t)))) out.push(id);
  }
  return out;
}

const cursorDe = (dataDir: string) => join(dataDir, 'galeria-cursor.json');
/**
 * Tras `integration.completed`: si el diff toca algo de una galería, se encola `galeria.grabar` con `soloPendientes`
 * (una orden por galería, nunca dos esperando a la vez). Lo llama el runner en cada pasada del planificador; el cursor
 * (último evento visto) vive en la carpeta de datos. La primera vez arranca en el presente: no regraba la historia.
 */
export function regrabarTrasIntegrar(db: DatabaseSync, dataDir: string, projectDir: string): string[] {
  if (!listar(projectDir).length) return [];
  const file = cursorDe(dataDir), cursor = readJson<{seq?: number}>(file, {}).seq;
  const ultimo = Number(db.prepare('select coalesce(max(seq),0) seq from events').get()!.seq);
  if (cursor === undefined) { writeAtomic(file, JSON.stringify({seq: ultimo})); return []; }
  const eventos = db.prepare(`select seq, payload from events where seq>? and type='integration.completed' order by seq`).all(cursor) as {seq: number; payload: string}[];
  const encoladas: string[] = [];
  for (const e of eventos) {
    const archivos = (JSON.parse(e.payload) as {files?: unknown}).files;
    if (!Array.isArray(archivos)) continue;
    for (const id of galeriasAfectadas(projectDir, archivos.filter((a): a is string => typeof a === 'string'))) {
      const espera = db.prepare(`select 1 from commands where type='galeria.grabar' and state='pending' and json_extract(payload,'$.id')=?`).get(id);
      if (espera || encoladas.includes(id)) continue;
      enqueue(db, 'galeria.grabar', {projectDir, id, soloPendientes: true}, `galeria.regrabar:${id}:${e.seq}`);
      encoladas.push(id);
    }
  }
  if (ultimo !== cursor) writeAtomic(file, JSON.stringify({seq: Math.max(ultimo, cursor)}));
  return encoladas;
}
