import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, extname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { body, json } from '../http.ts';
import { createTask } from '../repo/tasks.ts';
import { appendEvent } from '../store.ts';
import { migrateTableros } from '../migrations.ts';
import { dentroDelJuego, leerDefiniciones, resolver, vistaPrevia, VISTAS } from '../tableros.ts';
import { id as decode, type Context } from './context.ts';

/** Estado de revisión de cada casilla de un tablero (galería): bien, error o sin revisar, con su nota. */
export type Celda = {estado: 'bien' | 'error' | 'sin revisar'; nota: string | null; updatedAt: string};
const estados = ['bien', 'error', 'sin revisar'];

function celdas(db: DatabaseSync, tablero: string): Record<string, Celda> {
  migrateTableros(db);
  return Object.fromEntries(db.prepare('select celda,estado,nota,updated_at from tablero_celdas where tablero=? order by celda').all(tablero)
    .map(r => [r.celda as string, {estado: r.estado as Celda['estado'], nota: r.nota as string | null, updatedAt: r.updated_at as string}]));
}

const tipos: Record<string, string> = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.svg': 'image/svg+xml'};

/**
 * Panel de product owner: `GET /tableros` (lista sin datos), `GET /tableros/vistas` (el catálogo), `GET /tableros/:id`
 * (resuelto, con el estado de sus casillas), `GET /tableros/archivo/<ruta>` (una imagen o vídeo del juego, nunca fuera
 * de su carpeta), `POST /tableros/:id/celdas/:celda` y `POST /tableros/:id/reportes` (una sola tarea con todos los errores).
 */
export async function tableros({db, req, res, url, dataDir}: Context): Promise<boolean> {
  if (!url.pathname.startsWith('/tableros')) return false;
  const juego = dataDir ? dirname(dataDir) : null;
  const partes = url.pathname.split('/').slice(2).map(decode);
  if (req.method === 'GET' && url.pathname === '/tableros/vistas') { json(res, 200, VISTAS); return true; }
  if (!juego) throw new Error('invalid_project');
  const definicion = (id: string) => {
    const def = leerDefiniciones(juego).find(d => d.id === id);
    if (!def) throw new Error('unknown_tablero');
    return def;
  };
  if (req.method === 'GET' && url.pathname === '/tableros') {
    // la vista previa sale del tablero resuelto: lo mismo que se ve al abrirlo, en pequeño
    json(res, 200, leerDefiniciones(juego).map(d => ({id: d.id, titulo: d.titulo, vista: d.vista, ...(d.descripcion ? {descripcion: d.descripcion} : {}), fuente: d.fuente.archivo,
      vistaPrevia: vistaPrevia(resolver(juego, d))})));
    return true;
  }
  if (req.method === 'GET' && partes[0] === 'archivo' && partes.length > 1) {
    const ruta = dentroDelJuego(juego, partes.slice(1).join('/'));
    const tipo = ruta ? tipos[extname(ruta).toLowerCase()] : undefined;
    if (!ruta || !tipo || !existsSync(ruta) || !statSync(ruta).isFile()) throw new Error('unknown_file');
    res.writeHead(200, {'Content-Type': tipo, 'Cache-Control': 'no-cache'});
    createReadStream(ruta).pipe(res);
    return true;
  }
  if (req.method === 'GET' && partes.length === 1) {
    json(res, 200, {...resolver(juego, definicion(partes[0])), celdas: celdas(db, partes[0])});
    return true;
  }
  if (req.method === 'POST' && partes.length === 3 && partes[1] === 'celdas') {
    const def = definicion(partes[0]), data = await body(req);
    if (!estados.includes(data.estado as string) || data.nota !== undefined && data.nota !== null && typeof data.nota !== 'string') throw new Error('invalid_celda');
    migrateTableros(db);
    const ahora = new Date().toISOString(), nota = typeof data.nota === 'string' && data.nota.trim() ? data.nota.trim() : null;
    db.prepare(`insert into tablero_celdas(tablero,celda,estado,nota,updated_at) values(?,?,?,?,?)
      on conflict(tablero,celda) do update set estado=excluded.estado,nota=excluded.nota,updated_at=excluded.updated_at`).run(def.id, partes[2], data.estado as string, nota, ahora);
    appendEvent(db, 'tablero.celda', null, {tablero: def.id, celda: partes[2], estado: data.estado});
    json(res, 200, celdas(db, def.id)[partes[2]]);
    return true;
  }
  if (req.method === 'POST' && partes.length === 2 && partes[1] === 'reportes') {
    const def = definicion(partes[0]);
    const errores = Object.entries(celdas(db, def.id)).filter(([, c]) => c.estado === 'error');
    if (!errores.length) { json(res, 200, {taskId: null, reportes: 0}); return true; }
    // la casilla ya sabe de qué personaje y de qué animación habla: el título de la fila y de la celda van en la nota
    const nombre = nombresDeCeldas(resolver(juego, def).datos);
    const lineas = errores.map(([celda, c]) => `- ${nombre.get(celda) ?? celda}: ${c.nota ?? 'sin nota'}`);
    const task = createTask(db, {title: `Errores en ${def.titulo} (${errores.length})`, area: def.vista === 'galeria' ? 'animacion' : 'qa',
      spec: `## Qué\nArreglar lo que se reportó desde el tablero «${def.titulo}» del Estudio.\n\n## Reportes\n${lineas.join('\n')}\n`, acceptance: lineas.map(l => l.slice(2))});
    appendEvent(db, 'tablero.reportes', null, {tablero: def.id, taskId: task.id, reportes: errores.length});
    json(res, 201, {taskId: task.id, reportes: errores.length});
    return true;
  }
  return false;
}

/** «Araña cazadora · Preparar el salto» para cada casilla de una galería (o el título de un nodo del lienzo). */
function nombresDeCeldas(datos: unknown): Map<string, string> {
  const nombres = new Map<string, string>();
  const d = datos as {filas?: {titulo?: string; celdas?: {id?: string; titulo?: string}[]}[]; nodos?: {id?: string; titulo?: string}[]};
  for (const f of d?.filas ?? []) for (const c of f.celdas ?? []) if (c.id) nombres.set(c.id, `${f.titulo ?? ''}, ${c.titulo ?? c.id}`);
  for (const n of d?.nodos ?? []) if (n.id) nombres.set(n.id, n.titulo ?? n.id);
  return nombres;
}
