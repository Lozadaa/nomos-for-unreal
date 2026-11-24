import { existsSync, readdirSync, statSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../db.ts';
import { dbFile } from '../legacy.ts';
import { encolar, pasoRegistrado, runEnMarcha } from '../editor/vivo.ts';
import { nomosSkills } from '../skills-install.ts';
import { vivoDirUnity } from './vivo.ts';
import { lineaPropias, listarPaquetes, type Paquete } from './paquetes.ts';

/**
 * Los assets de la Asset Store que la persona ya descargó: se leen de la caché local de Unity, nunca de la tienda (sus
 * términos, §3.3, prohíben el acceso automatizado). Importar uno es un paso en vivo: sale en la actividad y se deshace.
 */
export type Asset = {nombre: string; autor: string; categoria: string; mb: number; ruta: string; importado: boolean; nota?: string};

/** `%APPDATA%/Unity/Asset Store-5.x`; `NOMOS_ASSET_STORE` la cambia (pruebas). */
export const cacheAssetStore = () => process.env.NOMOS_ASSET_STORE
  ?? join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'Unity', 'Asset Store-5.x');

/** Para comparar nombres: «Feel», «feel» y «FEEL!» son el mismo; también da el nombre de la nota (`feel.md`). */
export const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const carpetas = (dir: string) => { try { return readdirSync(dir, {withFileTypes: true}).filter(d => d.isDirectory()).map(d => d.name); } catch { return []; } };

/** Los nombres que un `vivo.asset_importado` dio por importados en este juego. */
export function importadosEnBase(db: DatabaseSync): Set<string> {
  return new Set(db.prepare("select json_extract(payload,'$.nombre') n from events where type='vivo.asset_importado'").all().map(r => slug(String(r.n ?? ''))));
}

/** `<caché>/<autor>/<categoría>/<nombre>.unitypackage`, del más reciente al más viejo. */
export function inventarioAssets(projectDir: string, cache = cacheAssetStore(), db?: DatabaseSync): Asset[] {
  const importados = db ? importadosEnBase(db) : new Set<string>();
  const lista: (Asset & {t: number})[] = [];
  for (const autor of carpetas(cache))
    for (const categoria of carpetas(join(cache, autor))) {
      let archivos: string[] = [];
      try { archivos = readdirSync(join(cache, autor, categoria)).filter(f => f.toLowerCase().endsWith('.unitypackage')); } catch { /* sin permiso: se salta */ }
      for (const archivo of archivos) {
        const ruta = join(cache, autor, categoria, archivo), nombre = archivo.slice(0, -'.unitypackage'.length), s = statSync(ruta);
        const nota = join(nomosSkills, 'nomos', 'references', 'assets', `${slug(nombre)}.md`);
        // ponytail: «importado» = lo dijo un paso de importar, o hay Assets/<nombre>; un paquete que se instala en otra carpeta no se ve
        lista.push({nombre, autor, categoria, mb: Math.round(s.size / 1048576 * 10) / 10, ruta,
          importado: importados.has(slug(nombre)) || existsSync(join(projectDir, 'Assets', nombre)), ...(existsSync(nota) ? {nota} : {}), t: s.mtimeMs});
      }
    }
  return lista.sort((a, b) => b.t - a.t).map(({t, ...a}) => a);
}

/** Uno por nombre (sin mayúsculas ni signos); si no hay igual, el único que lo contiene. */
export function buscarAsset(lista: Asset[], nombre: string): Asset | undefined {
  const q = slug(nombre);
  return lista.find(a => slug(a.nombre) === q) ?? ((xs => xs.length === 1 ? xs[0] : undefined)(lista.filter(a => slug(a.nombre).includes(q))));
}

/** El bloque `asset` al día: `descargado` (está en la caché) e `importado` (en este juego). */
export function assetAlDia<B extends {nombre?: unknown}>(b: B, projectDir: string, inventario: Asset[], db: DatabaseSync): B & {descargado: boolean; importado: boolean; ruta?: string} {
  const nombre = String(b.nombre ?? ''), a = buscarAsset(inventario, nombre);
  return {...b, descargado: !!a, ...(a ? {ruta: a.ruta} : {}), importado: a?.importado ?? (importadosEnBase(db).has(slug(nombre)) || existsSync(join(projectDir, 'Assets', nombre)))};
}

/** La línea del brief del director: los assets descargados y los paquetes del catálogo (paquetes.ts), en una sola línea. */
export function lineaAssets(projectDir: string, db: DatabaseSync): string {
  const lista = inventarioAssets(projectDir, cacheAssetStore(), db);
  let paquetes: Paquete[] = [];
  try { paquetes = listarPaquetes(projectDir); } catch { /* sin catálogo: solo los assets */ }
  if (!lista.length && !paquetes.length) return '';
  const importados = lista.filter(a => a.importado).map(a => a.nombre), instalados = paquetes.filter(p => p.instalado).map(p => p.nombre);
  return `Assets y paquetes: ${lista.length} assets descargados (importados: ${importados.join(', ') || 'ninguno'}), ${paquetes.filter(p => p.instalable).length} paquetes`
    + ` instalables en el catálogo (instalados: ${instalados.join(', ') || 'ninguno'}); \`nomos unity assets\` / \`nomos unity paquetes\`.`
    + ' Úsalos antes de escribir a mano lo que ya hacen; para instalar, pregunta.' + lineaPropias(paquetes);
}

export const LIMITE_MB = 50;

/** `nomos unity assets [--json]`. */
export function assetsCli(dataDir: string, proyecto: string, json: boolean): void {
  const lista = conBase(dataDir, db => inventarioAssets(proyecto, cacheAssetStore(), db));
  if (json) { console.log(JSON.stringify(lista)); return; }
  if (!lista.length) { console.log(`No hay nada descargado de la Asset Store (${cacheAssetStore()}).`); return; }
  for (const a of lista) console.log(`${a.nombre} · ${a.autor} · ${a.categoria} · ${a.mb} MB${a.importado ? ' · importado' : ''}${a.nota ? ` · nota: ${a.nota}` : ''}`);
}

function conBase<T>(dataDir: string, f: (db?: DatabaseSync) => T): T {
  if (!existsSync(dbFile(dataDir))) return f();
  const db = openDb(dbFile(dataDir));
  try { return f(db); } finally { db.close(); }
}

/**
 * `nomos unity importar "<nombre>" [--si]`: importa el .unitypackage de la caché en el editor de la persona, como un paso
 * (hash «importar:<nombre>»: repetirlo hace poco da paso_repetido). Más de 50 MB sin --si: pide_permiso, sin tocar nada.
 */
export async function importarAsset(dataDir: string, proyecto: string, nombre: string, opts: {si?: boolean; tarea?: string; repetir?: boolean} = {}): Promise<void> {
  const fallo = (linea: object) => { console.log(JSON.stringify(linea)); process.exitCode = 1; };
  const asset = buscarAsset(inventarioAssets(proyecto, cacheAssetStore()), nombre);
  if (!asset) { console.error(`No encuentro «${nombre}» en la caché de la Asset Store; \`nomos unity assets\` lista lo que hay.`); return fallo({ok: false, error: 'asset_desconocido'}); }
  if (asset.mb > LIMITE_MB && !opts.si) {
    console.error(`${asset.nombre} ocupa ${asset.mb} MB: pregunta a la persona antes y repite con --si.`);
    return fallo({ok: false, error: 'pide_permiso', mb: asset.mb});
  }
  const id = randomUUID().replace(/-/g, ''), texto = `Importo ${asset.nombre}`.slice(0, 120), limiteMs = 15 * 60_000;
  await pasoRegistrado(dataDir, {texto, hash: createHash('sha256').update(`importar:${slug(asset.nombre)}`).digest('hex'), tarea: opts.tarea, repetir: opts.repetir, limiteMs,
    cerrar: (r, error) => {
      const motivo = error ?? (r && !r.ok ? String(r.error ?? 'error') : r ? null : 'error');
      if (motivo) return {estado: 'error', registro: {error: motivo.slice(0, 500)}, linea: {ok: false, error: motivo}, ok: false};
      const cambios = r!.cambios && typeof r!.cambios === 'object' ? {cambios: r!.cambios} : {};
      return {estado: 'hecho', registro: {...cambios, asset: {nombre: asset.nombre, ruta: asset.ruta}},
        linea: {ok: true, importado: asset.nombre, ms: typeof r!.ms === 'number' ? r!.ms : 0, ...cambios}, ok: true};
    }},
    () => encolar(vivoDirUnity(proyecto), {id, tipo: 'importar', ruta: asset.ruta, nombre: asset.nombre, runId: runEnMarcha(dataDir, opts.tarea), texto}, limiteMs));
}
