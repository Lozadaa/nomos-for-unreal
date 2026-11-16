import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { opciones } from './cli-args.ts';
import { leerDefiniciones, resolver, validar, VISTAS } from './tableros.ts';

const uso = 'Uso: nomos tablero vistas|listar|crear --file <def.json>|ver <id>';

/**
 * `nomos tablero …`: el catálogo de vistas, los tableros del juego, crear uno desde su definición (se valida contra el
 * catálogo y se copia a `docs/tableros/`) y ver uno resuelto. Trabaja con los archivos del juego; no necesita el servicio.
 */
export async function tableroCli(argv: string[]): Promise<boolean> {
  const {values, positionals} = parseArgs({args: argv, allowPositionals: true, strict: false,
    options: {data: {type: 'string', default: '.nomos'}, file: {type: 'string'}, port: {type: 'string'}, session: {type: 'string'}}});
  if (positionals[0] !== 'tablero') return false;
  // ya es una orden de tablero: una opción que no es suya da el uso
  opciones({args: argv, allowPositionals: true, options: {data: {type: 'string'}, file: {type: 'string'}, port: {type: 'string'}, session: {type: 'string'}}}, uso);
  const [, accion, id, ...resto] = positionals, juego = dirname(resolve(String(values.data)));
  const print = (v: unknown) => console.log(JSON.stringify(v, null, 2));
  if (resto.length) throw new Error(uso);
  if (accion === 'vistas') { print(VISTAS); return true; }
  if (accion === 'listar') { print(leerDefiniciones(juego).map(d => ({id: d.id, titulo: d.titulo, vista: d.vista, fuente: d.fuente.archivo}))); return true; }
  if (accion === 'crear') {
    if (typeof values.file !== 'string') throw new Error(uso);
    let def: unknown;
    try { def = JSON.parse(readFileSync(values.file, 'utf8').replace(/^﻿/, '')); } catch { throw new Error('La definición no es un JSON legible'); }
    const v = validar(def);
    if (!v.ok) throw new Error(v.motivo);
    const dir = join(juego, 'docs', 'tableros');
    mkdirSync(dir, {recursive: true});
    writeFileSync(join(dir, `${v.def.id}.json`), JSON.stringify(v.def, null, 2) + '\n');
    const tablero = resolver(juego, v.def);
    print({creado: `docs/tableros/${v.def.id}.json`, ...(tablero.aviso ? {aviso: tablero.aviso} : {})});
    return true;
  }
  if (accion === 'ver' && id) {
    const def = leerDefiniciones(juego).find(d => d.id === id);
    if (!def) throw new Error(`No hay ningún tablero «${id}»`);
    print(resolver(juego, def));
    return true;
  }
  throw new Error(uso);
}
