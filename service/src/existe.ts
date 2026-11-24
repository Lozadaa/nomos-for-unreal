import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openDb } from './db.ts';
import { dbFile } from './legacy.ts';
import { motorDe } from './motor.ts';

/**
 * `nomos existe <palabras…>`: qué hay ya con ese nombre antes de crear un script, un objeto o una tarea (docs/vivo-protocolo.md).
 * Archivos del juego por nombre o clase declarada, objetos de la escena abierta (Unity: `Library/NomosVivo/escena.json`),
 * tareas y pasos hechos en 24 h. Sin modelo y sin servicio: lee el disco y la base.
 */
const TOPE = 20, MAX_VISTAS = 30_000, FUERA = new Set(['library', 'temp', 'intermediate', 'saved', 'obj', 'logs', '.git', 'binaries', 'deriveddatacache']);
const CODIGO = new Set(['.cs', '.h', '.hpp', '.cpp']);
/** minúsculas, sin acentos, solo letras y números: «Tetris 3D» y «Tetris3D.cs» dan «tetris3d» */
export const plano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function buscarArchivos(proyecto: string, q: string): {ruta: string; clase?: string}[] {
  const raices = motorDe(proyecto) === 'unity' ? ['Assets'] : ['Source', 'Content'];
  const hallados: {ruta: string; clase?: string}[] = [];
  let vistas = 0;
  const pila = raices.map(r => join(proyecto, r)).filter(existsSync);
  while (pila.length && hallados.length < TOPE && vistas < MAX_VISTAS) {
    const dir = pila.pop()!;
    let entradas;
    try { entradas = readdirSync(dir, {withFileTypes: true}); } catch { continue; }
    for (const e of entradas) {
      if (++vistas > MAX_VISTAS || hallados.length >= TOPE) break;
      const ruta = join(dir, e.name);
      if (e.isDirectory()) { if (!FUERA.has(e.name.toLowerCase())) pila.push(ruta); continue; }
      if (e.name.endsWith('.meta')) continue;
      const rel = relative(proyecto, ruta).replace(/\\/g, '/');
      if (plano(e.name.slice(0, e.name.length - extname(e.name).length)).includes(q)) { hallados.push({ruta: rel}); continue; }
      if (!CODIGO.has(extname(e.name).toLowerCase())) continue;
      try {
        if (statSync(ruta).size > 256_000) continue;
        const clase = [...readFileSync(ruta, 'utf8').matchAll(/\b(?:class|struct)\s+(?:\w+_API\s+)?(\w+)/g)].map(m => m[1]).find(c => plano(c).includes(q));
        if (clase) hallados.push({ruta: rel, clase});
      } catch { /* ilegible: se salta */ }
    }
  }
  return hallados;
}

export function buscarEscena(proyecto: string, q: string): {mirada: boolean; motivo?: string; escena?: string; en?: number; objetos?: {ruta: string; componentes: string[]}[]} {
  const archivo = join(proyecto, 'Library', 'NomosVivo', 'escena.json');
  if (!existsSync(archivo)) return {mirada: false, motivo: 'No pude mirar la escena: el editor no dejó Library/NomosVivo/escena.json'};
  try {
    const e = JSON.parse(readFileSync(archivo, 'utf8')) as {escena?: string; en?: number; objetos?: {ruta: string; componentes?: string[]}[]};
    const objetos = (e.objetos ?? []).filter(o => plano(String(o.ruta).split('/').at(-1) ?? '').includes(q) || (o.componentes ?? []).some(c => plano(c).includes(q)))
      .slice(0, TOPE).map(o => ({ruta: o.ruta, componentes: o.componentes ?? []}));
    return {mirada: true, escena: e.escena, en: e.en, objetos};
  } catch { return {mirada: false, motivo: 'No pude leer Library/NomosVivo/escena.json'}; }
}

export function buscarEnBase(dataDir: string, q: string, now = Date.now()) {
  if (!existsSync(dbFile(dataDir))) return {tareas: [], pasos: []};
  const db = openDb(dbFile(dataDir));
  try {
    const tareas = db.prepare('select id,title,state,directa from tasks order by updated_at desc').all().filter(t => plano(t.title as string).includes(q))
      .slice(0, TOPE).map(t => ({id: t.id as string, titulo: t.title as string, estado: t.state as string, directa: !!t.directa}));
    // un paso que la persona deshizo (vivo.deshecho) ya no está hecho
    const pasos = db.prepare(`select payload,created_at at from events e where type='vivo.paso' and json_extract(payload,'$.estado')='hecho' and created_at>=?
      and not exists (select 1 from events d, json_each(d.payload,'$.pasos') j where d.type='vivo.deshecho' and j.value=json_extract(e.payload,'$.id')) order by seq desc`)
      .all(new Date(now - 86_400_000).toISOString()).map(r => ({at: r.at as string, ...JSON.parse(r.payload as string)}))
      .filter(p => plano(`${p.texto} ${JSON.stringify(p.cambios ?? {})}`).includes(q)).slice(0, TOPE)
      .map(p => ({at: p.at, texto: p.texto, ...(p.cambios ? {cambios: p.cambios} : {})}));
    return {tareas, pasos};
  } finally { db.close(); }
}

export async function existeCli(argv: string[]): Promise<boolean> {
  const {values, positionals} = parseArgs({args: argv, allowPositionals: true, options: {data: {type: 'string'}, proyecto: {type: 'string'}}});
  const q = plano(positionals.slice(1).join(' '));
  if (!q) throw new Error('Uso: nomos existe <palabras…> [--proyecto CARPETA]');
  const dataDir = resolve(values.data ?? '.nomos'), proyecto = resolve(values.proyecto ?? dirname(dataDir));
  const archivos = buscarArchivos(proyecto, q), {tareas, pasos} = buscarEnBase(dataDir, q);
  const escena = motorDe(proyecto) === 'unity' ? buscarEscena(proyecto, q) : {mirada: false, motivo: 'En Unreal no se mira la escena desde aquí'};
  // con la escena mirada manda lo que hay en ella: un paso de antes es historia (pudo deshacerse o borrarse a mano)
  const hay = archivos.length + tareas.length + (escena.mirada ? 0 : pasos.length) + (escena.objetos?.length ?? 0) > 0;
  console.log(JSON.stringify({q, hay, archivos, escena, tareas, pasos}));
  return true;
}
