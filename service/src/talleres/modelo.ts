import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../repo/rows.ts';
import { appendEvent } from '../store.ts';
import { definicion, plantillas, type Plantilla } from './plantillas.ts';

/**
 * Un taller es una cadena de tarjetas que para en cada una hasta que alguien decide (spec post-jam, «Talleres: la base
 * común»). Este módulo solo guarda y mueve estados; ejecutar una tarjeta es cosa de `ejecutar.ts`.
 */
export type EstadoTarjeta = 'pendiente' | 'ejecutando' | 'espera decisión' | 'aprobada' | 'por rehacer' | 'falló' | 'omitida';
export type Version = {n: number; artefactos: string[]; creditos: number; creada: string; nota?: string;
  /** ids de los trabajos remotos que la produjeron (Meshy los acepta como entrada de la tarjeta siguiente) */ remotos?: string[]};
/** Trabajos remotos de la ejecución en curso; sobreviven a un fallo para reintentar sin pagar dos veces. */
export type Tanda = {id: string; op: string; proveedor: string; trabajos: {id: string; estado?: string; creditos?: number | null}[];
  coste: number; gastoId?: string; nota?: string; [extra: string]: unknown};
export type Tarjeta = {id: string; tipo: string; titulo: string; dependeDe: string[]; estado: EstadoTarjeta; parametros: Record<string, unknown>;
  versiones: Version[]; elegida?: number; error?: string; opcional?: boolean; trabajo?: Tanda; actualizada?: string};
export type Taller = {id: string; plantilla: Plantilla; titulo: string; taskId?: string; decide: 'persona' | 'director'; tarjetas: Tarjeta[]; creado: string};
export type Decision = {accion: 'aprobar' | 'ajustar' | 'otra'; version?: number; nota?: string; parametros?: Record<string, unknown>};

export function migrateTalleres(db: DatabaseSync): void {
  db.exec(`create table if not exists talleres(id text primary key, plantilla text not null check(plantilla in ('3d','ui')),
      titulo text not null, task_id text, decide text not null check(decide in ('persona','director')), created_at text not null);
    create table if not exists taller_tarjetas(taller_id text not null, id text not null, tipo text not null, titulo text not null,
      depende_de text not null, estado text not null, parametros text not null, versiones text not null, elegida integer, error text,
      trabajo text, orden integer not null, updated_at text not null, primary key(taller_id, id))`);
}

const fila = (r: any): Tarjeta => ({id: r.id, tipo: r.tipo, titulo: r.titulo, dependeDe: JSON.parse(r.depende_de), estado: r.estado,
  parametros: JSON.parse(r.parametros), versiones: JSON.parse(r.versiones), ...(r.elegida === null ? {} : {elegida: r.elegida}),
  ...(r.error ? {error: r.error} : {}), ...(r.trabajo ? {trabajo: JSON.parse(r.trabajo)} : {}), actualizada: r.updated_at});

export function cargar(db: DatabaseSync, id: string): Taller {
  const t = db.prepare('select * from talleres where id=?').get(id);
  if (!t) throw new Error('unknown_taller');
  const plantilla = t.plantilla as Plantilla;
  const tarjetas = db.prepare('select * from taller_tarjetas where taller_id=? order by orden').all(id).map(fila)
    .map(c => definicion(plantilla, c.id)?.opcional ? {...c, opcional: true} : c);
  return {id, plantilla, titulo: t.titulo as string, ...(t.task_id ? {taskId: t.task_id as string} : {}),
    decide: t.decide as Taller['decide'], tarjetas, creado: t.created_at as string};
}

export const listar = (db: DatabaseSync): Taller[] =>
  db.prepare('select id from talleres order by created_at, rowid').all().map(r => cargar(db, r.id as string));

export function tarjeta(t: Taller, id: string): Tarjeta {
  const c = t.tarjetas.find(x => x.id === id);
  if (!c) throw new Error('unknown_tarjeta');
  return c;
}

/** Escribe los campos de una tarjeta tal como vienen (lo que no se pasa no cambia). */
export function guardar(db: DatabaseSync, tallerId: string, c: Tarjeta): void {
  db.prepare(`update taller_tarjetas set estado=?, parametros=?, versiones=?, elegida=?, error=?, trabajo=?, updated_at=?
    where taller_id=? and id=?`).run(c.estado, JSON.stringify(c.parametros), JSON.stringify(c.versiones), c.elegida ?? null,
    c.error ?? null, c.trabajo ? JSON.stringify(c.trabajo) : null, new Date().toISOString(), tallerId, c.id);
}

export function crear(db: DatabaseSync, p: {plantilla: Plantilla; titulo: string; taskId?: string; conHuesos?: boolean; decide?: 'persona' | 'director'}): Taller {
  if (!plantillas[p.plantilla]) throw new Error('invalid_plantilla');
  if (typeof p.titulo !== 'string' || !p.titulo.trim()) throw new Error('invalid_titulo');
  const id = randomUUID(), now = new Date().toISOString();
  transaction(db, () => {
    db.prepare('insert into talleres(id,plantilla,titulo,task_id,decide,created_at) values(?,?,?,?,?,?)')
      .run(id, p.plantilla, p.titulo.trim(), p.taskId ?? null, p.decide ?? 'persona', now);
    plantillas[p.plantilla].forEach((d, orden) => db.prepare(`insert into taller_tarjetas(taller_id,id,tipo,titulo,depende_de,estado,
      parametros,versiones,orden,updated_at) values(?,?,?,?,?,?,'{}','[]',?,?)`)
      .run(id, d.id, d.id, d.titulo, JSON.stringify(d.dependeDe), d.soloConHuesos && !p.conHuesos ? 'omitida' : 'pendiente', orden, now));
    appendEvent(db, 'taller.creado', null, {tallerId: id, plantilla: p.plantilla, titulo: p.titulo.trim(), taskId: p.taskId ?? null});
  });
  return cargar(db, id);
}

const listas = new Set<EstadoTarjeta>(['aprobada', 'omitida']);
/** La primera pendiente (o por rehacer) con todas sus dependencias aprobadas u omitidas. */
export function siguiente(t: Taller): Tarjeta | null {
  return t.tarjetas.find(c => (c.estado === 'pendiente' || c.estado === 'por rehacer')
    && c.dependeDe.every(d => listas.has(tarjeta(t, d).estado))) ?? null;
}

/** Todas las que dependen de `id`, directa o indirectamente. */
function descendientes(t: Taller, id: string): Tarjeta[] {
  const fuera = new Set([id]);
  for (const c of t.tarjetas) if (c.dependeDe.some(d => fuera.has(d))) fuera.add(c.id);
  fuera.delete(id);
  return t.tarjetas.filter(c => fuera.has(c.id));
}

function volverAHacer(db: DatabaseSync, t: Taller, c: Tarjeta): void {
  guardar(db, t.id, {...c, estado: 'pendiente', error: undefined});
  for (const d of descendientes(t, c.id)) if (d.estado === 'aprobada') guardar(db, t.id, {...d, estado: 'por rehacer'});
}

export function decidir(db: DatabaseSync, tallerId: string, tarjetaId: string, d: Decision): Taller {
  return transaction(db, () => {
    const t = cargar(db, tallerId), c = tarjeta(t, tarjetaId);
    if (!['aprobar', 'ajustar', 'otra'].includes(d.accion)) throw new Error('invalid_accion');
    if (d.accion === 'aprobar') {
      // opcional sin nada hecho: aprobarla es saltarla
      if (c.opcional && !c.versiones.length && c.estado === 'pendiente') guardar(db, t.id, {...c, estado: 'omitida'});
      else {
        if (!['espera decisión', 'por rehacer'].includes(c.estado) || !c.versiones.length) throw new Error('tarjeta_no_espera');
        const n = d.version ?? c.versiones.at(-1)!.n;
        if (!c.versiones.some(v => v.n === n)) throw new Error('unknown_version');
        guardar(db, t.id, {...c, estado: 'aprobada', elegida: n, error: undefined, parametros: {...c.parametros, ...d.parametros}});
      }
    } else {
      if (['ejecutando', 'omitida'].includes(c.estado)) throw new Error('tarjeta_no_espera');
      const parametros = {...c.parametros, ...(d.accion === 'ajustar' ? d.parametros : {})};
      delete parametros.nota; delete parametros.base;
      if (d.accion === 'ajustar' && d.nota?.trim()) parametros.nota = d.nota.trim();
      // «ajustar» u «otra» sobre una versión concreta: esa es la base del retoque
      if (d.version !== undefined) parametros.base = d.version;
      volverAHacer(db, t, {...c, parametros});
    }
    appendEvent(db, 'taller.decidido', null, {tallerId, tarjetaId, accion: d.accion, version: d.version ?? null});
    return cargar(db, tallerId);
  });
}

/** Esa tarjeta vuelve a `pendiente`; las que dependen de ella y estaban aprobadas, a `por rehacer`. No ejecuta nada. */
export function rehacer(db: DatabaseSync, tallerId: string, tarjetaId: string): Taller {
  return transaction(db, () => {
    const t = cargar(db, tallerId), c = tarjeta(t, tarjetaId);
    if (c.estado === 'ejecutando') throw new Error('tarjeta_ejecutando');
    volverAHacer(db, t, c);
    appendEvent(db, 'taller.rehacer', null, {tallerId, tarjetaId});
    return cargar(db, tallerId);
  });
}

/** Versión elegida (o la última) de una tarjeta. */
export const versionDe = (c: Tarjeta): Version | undefined => c.versiones.find(v => v.n === c.elegida) ?? c.versiones.at(-1);
