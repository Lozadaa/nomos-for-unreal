import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { opciones } from './cli-args.ts';
import { writeAtomic } from './atomic.ts';
import { enqueue } from './commands.ts';
import { openDb } from './db.ts';
import { archivoDefinicion, carpeta, errores, leer, listar, previas, type Definicion } from './galeria.ts';
import { dbFile } from './legacy.ts';

const uso = `Uso: nomos galeria crear --file DEFINICION.json [--proyecto CARPETA]
       nomos galeria grabar ID [--todo] [--proyecto CARPETA]
       nomos galeria listar [--proyecto CARPETA]`;

/** La carpeta del juego: `--proyecto`, o la que contiene la carpeta de datos (`<juego>/.nomos`). */
const proyectoDe = (dataDir: string, opcion?: string) => resolve(opcion ?? dirname(dataDir));

/** Valida la definición y la deja en `docs/galerias/<id>.json`; lanza con lo que falta, en frases. */
export function crear(projectDir: string, archivo: string): Definicion {
  let def: unknown;
  try { def = JSON.parse(readFileSync(archivo, 'utf8')); } catch (e) { throw new Error(`${archivo} no es JSON válido: ${(e as Error).message}`); }
  const mal = errores(def);
  if (mal.length) throw new Error(`Definición no válida:\n${mal.join('\n')}`);
  const destino = archivoDefinicion(projectDir, (def as Definicion).id);
  mkdirSync(dirname(destino), {recursive: true});
  writeAtomic(destino, JSON.stringify(def, null, 2) + '\n');
  return def as Definicion;
}

/** Una línea por galería: id, título y cuántas casillas tienen vídeo, error o nada aún. */
export function resumen(projectDir: string): string[] {
  return listar(projectDir).map(id => {
    let titulo: string;
    try { titulo = leer(projectDir, id).titulo; } catch (e) { return `${id}  (no válida: ${(e as Error).message.split('\n').slice(1).join('; ')})`; }
    const celdas = previas(projectDir, id), video = celdas.filter(c => c.media).length, fallo = celdas.filter(c => c.error).length;
    return `${id}  ${titulo}  ${celdas.length ? `${video} con vídeo, ${fallo} con error` : 'sin grabar'}`;
  });
}

/** `nomos galeria …`: false si la orden no es suya. `grabar` encola `galeria.grabar` en la base; la ejecuta el servicio. */
export async function galeriaCli(argv: string[]): Promise<boolean> {
  // solo si `galeria` es la orden (la primera palabra que no es `--data X`), no un texto de `reply`
  if (argv.filter((a, i) => a !== '--data' && argv[i - 1] !== '--data')[0] !== 'galeria') return false;
  const {values, positionals} = opciones({args: argv, allowPositionals: true, options: {data: {type: 'string', default: '.nomos'},
    file: {type: 'string'}, todo: {type: 'boolean', default: false}, proyecto: {type: 'string'}}}, uso);
  const [, accion, ...resto] = positionals, dataDir = resolve(values.data!), projectDir = proyectoDe(dataDir, values.proyecto);
  if (accion === 'crear') {
    if (!values.file || resto.length) throw new Error(uso);
    const def = crear(projectDir, values.file);
    console.log(`${carpeta}/${def.id}.json`);
  } else if (accion === 'listar') {
    if (resto.length) throw new Error(uso);
    const lineas = resumen(projectDir);
    console.log(lineas.length ? lineas.join('\n') : `No hay galerías en ${carpeta}/`);
  } else if (accion === 'grabar') {
    if (resto.length !== 1) throw new Error(uso);
    const def = leer(projectDir, resto[0]);
    if (!existsSync(dataDir)) throw new Error(`No hay carpeta de datos de Nomos en ${dataDir}: arranca con nomos start`);
    const db = openDb(dbFile(dataDir));
    try {
      const orden = enqueue(db, 'galeria.grabar', {projectDir, id: def.id, soloPendientes: !values.todo}, `galeria.grabar:${def.id}:${randomUUID()}`);
      console.log(JSON.stringify({commandId: orden.id, galeria: def.id, soloPendientes: !values.todo}));
    } finally { db.close(); }
  } else throw new Error(uso);
  return true;
}
