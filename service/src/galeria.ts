import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeAtomic } from './atomic.ts';

/**
 * Galería: el juego declara en `docs/galerias/<id>.json` qué combinar (personaje × animación, personaje × arma,
 * enemigo × ataque) y Nomos graba en Unreal un vídeo corto en bucle de cada casilla. Aquí lo puro: leer la
 * definición, resolver las casillas, saber cuáles hay que regrabar y escribir el archivo que pinta el panel.
 *
 * Contrato con el panel (lo consume otra rama; no cambiar): `docs/tableros/<id>.json` con vista `galeria` y fuente
 * `docs/galerias/<id>.datos.json` = {filas: [{id, titulo, sub?, celdas: [{id: "<fila>:<clip>", titulo, media}]}]}.
 */
export type CamaraJuego = {pitch?: number; yaw?: number; distancia?: number; ortografica?: boolean; fov?: number};
export type Luz = {pitch?: number; yaw?: number; intensidad?: number; color?: [number, number, number]; cielo?: number};
export type Clip = {id: string; titulo: string; asset: string} | {patron: string};
export type Fila = {id: string; titulo: string; sub?: string; malla: string; animBlueprint?: string;
  /** Materiales que pinta la fila (si se declaran, entran en la huella). */
  materiales?: string[];
  /** Giro de la malla en grados: la mayoría de mallas importadas miran a +Y. */
  yaw?: number;
  clips: Clip[]};
export type Definicion = {id: string; titulo: string; filas: Fila[]; camara?: 'juego' | 'frente'; segundos?: number; fps?: number;
  tamano?: [number, number]; camaraJuego?: CamaraJuego; luz?: Luz;
  /** Materiales de posproceso del juego (el sombreado cel, el contorno) que se aplican a la captura. */
  posproceso?: string[];
  /** Valor de Custom Depth Stencil de los personajes, si el posproceso lo usa para separarlos del suelo. */
  stencil?: number};
export type Casilla = {fila: string; id: string; titulo: string; malla: string; clip: string; salida: string; huella: string};
export type Hecha = {casilla: Casilla; ok: boolean; error?: string};
export type Celda = {id: string; titulo: string; media: {tipo: 'video'; url: string} | null; huella?: string; error?: string};
export type Datos = {filas: {id: string; titulo: string; sub?: string; celdas: Celda[]}[]};

export const defectos = {camara: 'juego' as const, segundos: 3, fps: 24, tamano: [480, 480] as [number, number]};
export const carpeta = 'docs/galerias';
export const archivoDefinicion = (projectDir: string, id: string) => join(projectDir, carpeta, `${id}.json`);
export const archivoDatos = (projectDir: string, id: string) => join(projectDir, carpeta, `${id}.datos.json`);
export const archivoTablero = (projectDir: string, id: string) => join(projectDir, 'docs', 'tableros', `${id}.json`);

/** Ids que acaban siendo carpetas y archivos: se admiten espacios y tildes, no separadores ni caracteres que Windows prohíbe. */
const idValido = (v: unknown): v is string => typeof v === 'string' && /^[^\\/:*?"<>|.\s][^\\/:*?"<>|]{0,79}$/u.test(v) && !/[.\s]$/.test(v);
const texto = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const asset = (v: unknown): v is string => texto(v) && /^\/[\p{L}\p{N}_ -]+\/[\p{L}\p{N}_ ./*-]+$/u.test(v) && !v.includes('..');

/** Lo que falta o sobra en una definición, en frases; vacío si vale. */
export function errores(def: unknown): string[] {
  const out: string[] = [];
  if (!def || typeof def !== 'object' || Array.isArray(def)) return ['La definición tiene que ser un objeto JSON'];
  const d = def as Record<string, unknown>;
  if (!idValido(d.id)) out.push('Falta "id" (sin barras ni caracteres prohibidos en un nombre de archivo)');
  if (!texto(d.titulo)) out.push('Falta "titulo"');
  if (d.camara !== undefined && !['juego', 'frente'].includes(d.camara as string)) out.push('"camara" es "juego" o "frente"');
  for (const k of ['segundos', 'fps'] as const)
    if (d[k] !== undefined && !(typeof d[k] === 'number' && d[k] > 0 && d[k] <= (k === 'fps' ? 60 : 20))) out.push(`"${k}" fuera de rango`);
  if (d.tamano !== undefined && !(Array.isArray(d.tamano) && d.tamano.length === 2 && d.tamano.every(n => Number.isInteger(n) && n >= 64 && n <= 1920)))
    out.push('"tamano" es [ancho, alto] entre 64 y 1920');
  if (d.posproceso !== undefined && !(Array.isArray(d.posproceso) && d.posproceso.every(asset))) out.push('"posproceso" es una lista de rutas /Game/...');
  if (!Array.isArray(d.filas) || !d.filas.length) { out.push('Falta "filas" (al menos una)'); return out; }
  const vistas = new Set<string>();
  d.filas.forEach((f: unknown, i: number) => {
    const fila = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>, nombre = idValido(fila.id) ? fila.id : `nº ${i + 1}`;
    if (!idValido(fila.id)) out.push(`Falta "id" en la fila nº ${i + 1}`);
    else if (vistas.has(fila.id)) out.push(`La fila ${fila.id} está repetida`);
    else vistas.add(fila.id);
    if (!texto(fila.titulo)) out.push(`Falta "titulo" en la fila ${nombre}`);
    if (!asset(fila.malla) || String(fila.malla).includes('*')) out.push(`Falta "malla" en la fila ${nombre}`);
    if (fila.materiales !== undefined && !(Array.isArray(fila.materiales) && fila.materiales.every(asset))) out.push(`"materiales" de la fila ${nombre} son rutas /Game/...`);
    if (!Array.isArray(fila.clips) || !fila.clips.length) { out.push(`Falta "clips" en la fila ${nombre}`); return; }
    fila.clips.forEach((c: unknown, j: number) => {
      const clip = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      if ('patron' in clip) { if (!asset(clip.patron) || !String(clip.patron).includes('*')) out.push(`El patrón nº ${j + 1} de la fila ${nombre} es una ruta /Game/... con *`); }
      else if (!idValido(clip.id) || !texto(clip.titulo) || !asset(clip.asset)) out.push(`El clip nº ${j + 1} de la fila ${nombre} necesita "id", "titulo" y "asset" (o "patron")`);
    });
  });
  return out;
}

/** `docs/galerias/<id>.json`, validada; los errores dicen qué falta. */
export function leer(projectDir: string, id: string): Definicion {
  const file = archivoDefinicion(projectDir, id);
  if (!existsSync(file)) throw new Error(`No existe la galería ${id} (${carpeta}/${id}.json)`);
  let def: unknown;
  try { def = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${carpeta}/${id}.json no es JSON válido: ${(e as Error).message}`); }
  const mal = errores(def);
  if (mal.length) throw new Error(`Galería ${id} no válida:\n${mal.join('\n')}`);
  if ((def as Definicion).id !== id) throw new Error(`${carpeta}/${id}.json dice "id": "${(def as Definicion).id}"`);
  return def as Definicion;
}

/** Ids de las galerías declaradas en el juego (sin los `.datos.json`). */
export function listar(projectDir: string): string[] {
  const dir = join(projectDir, carpeta);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.json') && !f.endsWith('.datos.json')).map(f => f.slice(0, -5)).sort();
}

/** `A_Heavy_Andar` con el patrón `…/A_Heavy_*` → `andar`: lo que cubre el comodín, en minúsculas y con guiones. */
export function idDeAsset(nombre: string, patronNombre: string): string {
  const [antes, despues = ''] = patronNombre.split('*');
  let medio = nombre;
  if (antes && medio.toLowerCase().startsWith(antes.toLowerCase())) medio = medio.slice(antes.length);
  else medio = medio.replace(/^(A|AM|AS|AN|Anim|MM|BS)_/i, '');
  if (despues && medio.toLowerCase().endsWith(despues.toLowerCase())) medio = medio.slice(0, -despues.length);
  return medio.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[_\s]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || nombre.toLowerCase();
}
const tituloDeId = (id: string) => { const t = id.replace(/[-_]+/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
/** `/Game/X/A_Andar.A_Andar` o `/Game/X/A_Andar` → `A_Andar`. */
export const nombreAsset = (ruta: string) => ruta.split('/').at(-1)!.split('.')[0];
const paquete = (ruta: string) => ruta.split('.')[0];

const hash = (...partes: string[]) => createHash('sha256').update(partes.join('\u0000')).digest('hex').slice(0, 16);

/**
 * Las casillas que hay que grabar, en el orden de la definición: filas tal cual; dentro de cada una, los clips
 * declarados y después lo que cubre cada patrón, por nombre. Un patrón que no encuentra nada no da casilla ni error
 * (a ese personaje no le toca). `contenido(asset)`: huella del contenido de un asset (la del archivo .uasset); sin ella,
 * la ruta. La huella de la casilla junta malla, clip, materiales y cómo se graba, nunca la fecha.
 */
export function resolver(def: Definicion, existentes: (patron: string) => string[], contenido: (asset: string) => string = a => a): Casilla[] {
  const ajustes = JSON.stringify([def.camara ?? defectos.camara, def.segundos ?? defectos.segundos, def.fps ?? defectos.fps,
    def.tamano ?? defectos.tamano, def.camaraJuego ?? null, def.luz ?? null, def.posproceso ?? [], def.stencil ?? null]);
  const out: Casilla[] = [];
  for (const fila of def.filas) {
    const vistos = new Set<string>(), clips: {id: string; titulo: string; asset: string}[] = [];
    for (const c of fila.clips) {
      if ('patron' in c) {
        const patronNombre = nombreAsset(c.patron);
        const hallados = existentes(c.patron).map(a => ({id: idDeAsset(nombreAsset(a), patronNombre), asset: a}))
          .sort((a, b) => a.id.localeCompare(b.id, 'es'));
        for (const h of hallados) clips.push({...h, titulo: tituloDeId(h.id)});
      } else clips.push(c);
    }
    const materiales = (fila.materiales ?? []).map(m => `${m}=${contenido(m)}`);
    const mallaHuella = contenido(fila.malla), abp = fila.animBlueprint ? contenido(fila.animBlueprint) : '';
    for (const c of clips) {
      if (vistos.has(c.id)) continue;
      vistos.add(c.id);
      out.push({fila: fila.id, id: `${fila.id}:${c.id}`, titulo: c.titulo, malla: fila.malla, clip: c.asset,
        salida: `${carpeta}/${def.id}/${fila.id}/${c.id}.webm`,
        huella: hash(fila.malla, mallaHuella, c.asset, contenido(c.asset), abp, String(fila.yaw ?? 0), ...materiales, ajustes)});
    }
  }
  return out;
}

/** Las casillas cuya huella no coincide con la de la grabación anterior (o que no tenían). */
export function pendientes(casillas: Casilla[], previo: {id: string; huella: string}[]): Casilla[] {
  const antes = new Map(previo.map(p => [p.id, p.huella]));
  return casillas.filter(c => antes.get(c.id) !== c.huella);
}

/** Celdas del archivo de datos anterior, con su huella; vacío si no hay o está roto. */
export function previas(projectDir: string, id: string): Celda[] {
  try {
    const datos = JSON.parse(readFileSync(archivoDatos(projectDir, id), 'utf8')) as Datos;
    return datos.filas.flatMap(f => f.celdas);
  } catch { return []; }
}

/**
 * `docs/galerias/<id>.datos.json` (contrato del panel), escrito de una vez (temporal y renombrado): una grabación
 * cortada a medias deja el archivo anterior entero. La que falló sale con `media: null`, `error` y sin huella, para
 * que la próxima pasada la vuelva a intentar.
 */
export function escribirDatos(projectDir: string, def: Definicion, hechas: Hecha[]): void {
  const datos: Datos = {filas: def.filas.map(f => ({id: f.id, titulo: f.titulo, ...(f.sub ? {sub: f.sub} : {}),
    celdas: hechas.filter(h => h.casilla.fila === f.id).map(({casilla: c, ok, error}): Celda => ok
      ? {id: c.id, titulo: c.titulo, media: {tipo: 'video', url: c.salida}, huella: c.huella}
      : {id: c.id, titulo: c.titulo, media: null, error: error || 'No se pudo grabar'})}))};
  const file = archivoDatos(projectDir, def.id);
  mkdirSync(dirname(file), {recursive: true});
  writeAtomic(file, JSON.stringify(datos, null, 2) + '\n');
}

/** `docs/tableros/<id>.json`: el tablero que el Estudio pinta como galería. */
export function escribirTablero(projectDir: string, def: Definicion): void {
  const file = archivoTablero(projectDir, def.id);
  mkdirSync(dirname(file), {recursive: true});
  writeAtomic(file, JSON.stringify({id: def.id, titulo: def.titulo, vista: 'galeria',
    fuente: {tipo: 'json', archivo: `${carpeta}/${def.id}.datos.json`}}, null, 2) + '\n');
}

/** `/Game/A/B.B` → `<juego>/Content/A/B.uasset`; null fuera de /Game (plugins, motor). */
export function archivoDeAsset(projectDir: string, ruta: string): string | null {
  const m = /^\/Game\/(.+)$/.exec(paquete(ruta));
  return m ? join(projectDir, 'Content', ...m[1].split('/')) + '.uasset' : null;
}

/** Comodín sobre una carpeta de /Game: `*` dentro de un nombre; `/**\/` baja por subcarpetas. Devuelve rutas de paquete. */
export function buscarAssets(projectDir: string, patron: string): string[] {
  const m = /^\/Game\/(.*)$/.exec(paquete(patron));
  if (!m) return [];
  const partes = m[1].split('/'), nombre = partes.pop()!, recursivo = partes.at(-1) === '**';
  if (recursivo) partes.pop();
  if (partes.some(p => p.includes('*'))) return [];
  const raiz = join(projectDir, 'Content', ...partes);
  const re = new RegExp(`^${nombre.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}\\.uasset$`, 'i');
  const out: string[] = [];
  const recorrer = (dir: string, rel: string[]) => {
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir)) {
      const ruta = join(dir, f);
      if (statSync(ruta).isDirectory()) { if (recursivo) recorrer(ruta, [...rel, f]); }
      else if (re.test(f)) out.push(['/Game', ...partes, ...rel, f.slice(0, -'.uasset'.length)].join('/'));
    }
  };
  recorrer(raiz, []);
  return out.sort();
}

/** Huella del contenido de un asset: sha del .uasset (y del .uexp si lo hay); sin archivo, la ruta (no se sabe más). */
export function contenidoAsset(projectDir: string): (ruta: string) => string {
  const cache = new Map<string, string>();
  return ruta => {
    const archivo = archivoDeAsset(projectDir, ruta);
    if (!archivo) return ruta;
    if (!cache.has(archivo)) {
      const h = createHash('sha256');
      for (const f of [archivo, archivo.replace(/\.uasset$/, '.uexp')]) if (existsSync(f)) h.update(readFileSync(f));
      cache.set(archivo, existsSync(archivo) ? h.digest('hex').slice(0, 16) : `sin-archivo:${ruta}`);
    }
    return cache.get(archivo)!;
  };
}

/** Rutas de paquete de las que depende la galería (para saber si un diff le afecta): las mallas de todas las filas (también
 *  las que aún no tienen clips), los clips de las casillas, materiales y Anim Blueprint. */
export function assetsDe(def: Definicion, casillas: Casilla[]): string[] {
  const extra = def.filas.flatMap(f => [f.malla, ...f.materiales ?? [], ...f.animBlueprint ? [f.animBlueprint] : []]);
  return [...new Set([...casillas.flatMap(c => [c.malla, c.clip]), ...extra].map(paquete))];
}
