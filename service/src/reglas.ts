import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { writeAtomic } from './atomic.ts';
import { linkedMessage } from './chat.ts';
import { request, serviceInfo } from './client.ts';
import { serviceUrl } from './service-info.ts';
import { appendEvent } from './store.ts';

/**
 * Que aprenda tus reglas solo: el director anota cada corrección de la persona (`nomos regla anotar`) y decide si es «lo
 * mismo» que una anotada; el servicio solo cuenta. A la segunda pregunta en el chat con un bloque `regla`, y lo que la
 * persona guarda va al brief del director y a `docs/nomos-reglas.md`, que leen los workers. Nadie espera escuchando.
 */
export type EstadoRegla = 'anotada' | 'propuesta' | 'activa' | 'rechazada';
type Cita = {cita: string; messageId: string | null; at: string};
type Fila = {id: string; texto: string; estado: EstadoRegla; veces: number; citas: string};

export const PREGUNTA_REGLA = 'Esto me lo has corregido dos veces. ¿Lo guardo como regla del proyecto?';
const texto = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const fila = (db: DatabaseSync, id: string) => db.prepare('select id,texto,estado,veces,citas from reglas where id=?').get(id) as Fila | undefined;
const ultimaCita = (r: Fila) => (JSON.parse(r.citas) as Cita[]).at(-1)?.cita ?? '';

export function anotarCorreccion(db: DatabaseSync, _dataDir: string | undefined,
  data: {texto?: string; reglaId?: string; cita: string; messageId?: string}): {id: string; veces: number; estado: string; propuesta: boolean} {
  if (!texto(data.cita)) throw new Error('invalid_cita');
  const messageId = linkedMessage(db, data.messageId), at = new Date().toISOString();
  const cita: Cita = {cita: data.cita.trim(), messageId, at};
  if (data.reglaId === undefined) {
    if (!texto(data.texto)) throw new Error('invalid_regla');
    const id = randomUUID().slice(0, 8);
    db.prepare("insert into reglas(id,texto,estado,veces,citas,created_at,updated_at) values(?,?,'anotada',1,?,?,?)")
      .run(id, data.texto.trim(), JSON.stringify([cita]), at, at);
    return {id, veces: 1, estado: 'anotada', propuesta: false};
  }
  const r = fila(db, String(data.reglaId));
  if (!r) throw new Error('unknown_regla');
  const veces = r.veces + 1, propuesta = r.estado === 'anotada' && veces >= 2, estado = propuesta ? 'propuesta' : r.estado;
  db.prepare('update reglas set veces=?,estado=?,citas=?,updated_at=? where id=?').run(veces, estado, JSON.stringify([...JSON.parse(r.citas), cita]), at, r.id);
  // ponytail: sin mensaje al que atarla (nadie escribió en 15 min) la propuesta no sale en el chat; queda en GET /reglas
  if (propuesta && messageId) appendEvent(db, 'reply.published', messageId, {messageId, text: PREGUNTA_REGLA, bloques: [{tipo: 'regla', id: `regla-${r.id}`, reglaId: r.id}]});
  return {id: r.id, veces, estado, propuesta};
}

/** La persona contesta el bloque (o la quita desde la ventana): no crea mensaje ni despierta al director. */
export function resolverRegla(db: DatabaseSync, _dataDir: string | undefined, projectDir: string, id: string, estado: 'activa' | 'rechazada'): {id: string; estado: string} {
  if (!['activa', 'rechazada'].includes(estado)) throw new Error('invalid_estado');
  if (!fila(db, id)) throw new Error('unknown_regla');
  db.prepare('update reglas set estado=?,updated_at=? where id=?').run(estado, new Date().toISOString(), id);
  escribirReglas(db, projectDir);
  return {id, estado};
}

/** Quitar una regla guardada es rechazarla: sale del archivo y no se vuelve a proponer. */
export const quitarRegla = (db: DatabaseSync, dataDir: string | undefined, projectDir: string, id: string) => resolverRegla(db, dataDir, projectDir, id, 'rechazada');

export const reglasActivas = (db: DatabaseSync): {id: string; texto: string}[] =>
  db.prepare("select id,texto from reglas where estado='activa' order by created_at").all() as {id: string; texto: string}[];

export const correccionesAnotadas = (db: DatabaseSync): {id: string; texto: string; veces: number}[] =>
  db.prepare("select id,texto,veces from reglas where estado='anotada' order by updated_at desc limit 20").all() as {id: string; texto: string; veces: number}[];

/** `GET /reglas`: las activas y las propuestas, con su cita más reciente (la ventana la enseña en el tooltip). */
export function listarReglas(db: DatabaseSync) {
  const de = (estado: EstadoRegla) => (db.prepare('select id,texto,estado,veces,citas from reglas where estado=? order by created_at').all(estado) as Fila[])
    .map(r => ({id: r.id, texto: r.texto, veces: r.veces, cita: ultimaCita(r)}));
  return {activas: de('activa'), propuestas: de('propuesta')};
}

/** `<juego>/docs/nomos-reglas.md`: una viñeta por regla activa con su cita más reciente; sin ninguna, el archivo no existe. */
export function escribirReglas(db: DatabaseSync, projectDir: string): void {
  const file = join(projectDir, 'docs', 'nomos-reglas.md'), activas = listarReglas(db).activas;
  if (!activas.length) { rmSync(file, {force: true}); return; }
  mkdirSync(dirname(file), {recursive: true});
  writeAtomic(file, ['# Reglas de esta persona', '', 'Lo escribe Nomos; cámbialo desde la ventana.', '',
    ...activas.map(r => `- ${r.texto}${r.cita ? ` («${r.cita}»)` : ''}`), ''].join('\n'));
}

/** `nomos regla anotar "<regla>" --cita "…" [--mensaje ID]`, `nomos regla anotar --id <id> --cita "…"`, `nomos regla lista`, `nomos regla quitar <id>`. */
export async function reglaCli(argv: string[]): Promise<boolean> {
  const valores = ['--data', '--cita', '--mensaje', '--id'];
  const words = argv.filter((a, i) => !a.startsWith('--') && !valores.includes(argv[i - 1]));
  if (words[0] !== 'regla') return false;
  const opcion = (k: string) => argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined;
  const info = serviceInfo(resolve(opcion('--data') ?? '.nomos')), [, accion, ...resto] = words;
  if (accion === 'anotar' && opcion('--cita') && (resto.length === 1) !== (opcion('--id') !== undefined)) {
    console.log(JSON.stringify(await request(info, '/reglas/correccion', {cita: opcion('--cita'),
      ...(opcion('--id') ? {reglaId: opcion('--id')} : {texto: resto[0]}), ...(opcion('--mensaje') ? {messageId: opcion('--mensaje')} : {})})));
    return true;
  }
  if (accion === 'lista' && !resto.length) { console.log(JSON.stringify(await request(info, '/reglas'))); return true; }
  if (accion === 'quitar' && resto.length === 1) {
    const r = await fetch(new URL(`/reglas/${encodeURIComponent(resto[0])}`, serviceUrl(info)), {method: 'DELETE', headers: {Authorization: `Bearer ${info.token}`}});
    if (!r.ok) throw new Error(`Petición rechazada (${r.status}): ${(await r.json().catch(() => ({}))).error ?? ''}`);
    console.log(JSON.stringify(await r.json()));
    return true;
  }
  throw new Error('Uso: nomos regla anotar "<la regla en una frase>" --cita "<palabras de la persona>" [--mensaje ID] | regla anotar --id <reglaId> --cita "…" | regla lista | regla quitar <id>');
}
