import type { DatabaseSync } from 'node:sqlite';
import { appendEvent } from '../store.ts';
import { linkedMessage } from '../chat.ts';
import { origenDe } from '../directa.ts';

/**
 * Pasos en vivo registrados (docs/vivo-protocolo.md, «Pasos y actividad»): la CLI (`nomos unity paso`, `nomos ue py --vivo`)
 * publica `vivo.paso` al empezar y al acabar; el chat los enseña bajo el mensaje y un paso igual hecho hace poco no se repite.
 */
export const REPETIDO_MS = 10 * 60_000;
const ESTADOS = ['ahora', 'hecho', 'error'];
const texto = (v: unknown) => typeof v === 'string' && v.trim().length > 0;

/** El último paso hecho (y no deshecho) con este contenido en los últimos 10 min, o null. */
export function pasoReciente(db: DatabaseSync, hash: string, now = Date.now()) {
  const row = db.prepare(`select payload, created_at at from events e where type='vivo.paso' and json_extract(payload,'$.estado')='hecho'
    and json_extract(payload,'$.hash')=? and created_at>=? and not exists (select 1 from events d, json_each(d.payload,'$.pasos') j
      where d.type='vivo.deshecho' and j.value=json_extract(e.payload,'$.id')) order by seq desc limit 1`).get(hash, new Date(now - REPETIDO_MS).toISOString());
  if (!row) return null;
  const p = JSON.parse(row.payload as string);
  return {hace_s: Math.round((now - Date.parse(row.at as string)) / 1000), paso: String(p.texto ?? ''), ...(p.cambios ? {cambios: p.cambios} : {})};
}

/** `POST /vivo/paso`. Al empezar (`ahora`), si el mismo script ya se hizo hace menos de 10 min y no trae `repetir`, no se
 *  registra y responde `{repetido}`. El cierre (`hecho`/`error`) va al mismo mensaje que su inicio. */
export function registrarPaso(db: DatabaseSync, data: Record<string, unknown>): {seq: number; messageId: string | null} | {repetido: object} {
  if (!texto(data.id) || !texto(data.hash) || typeof data.texto !== 'string' || !ESTADOS.includes(data.estado as string)) throw new Error('invalid_paso');
  if (data.estado === 'ahora' && data.repetir !== true) {
    const previo = pasoReciente(db, String(data.hash));
    if (previo) return {repetido: previo};
  }
  const tarea = texto(data.tarea) ? db.prepare("select id from tasks where id=? or id like ? || '%' order by id=? desc limit 1").get(data.tarea, data.tarea, data.tarea)?.id as string | undefined : undefined;
  const inicio = data.estado === 'ahora' ? undefined
    : db.prepare("select message_id m from events where type='vivo.paso' and json_extract(payload,'$.id')=? order by seq limit 1").get(data.id);
  // con tarea, el mensaje del que salió esa tarea (tarea-chat: su detalle va en su chat; no se cuelga del último que leyó el director)
  const messageId = inicio ? inicio.m as string | null : tarea ? origenDe(db, tarea) : linkedMessage(db, undefined);
  const opcional = (k: string, ok: (v: unknown) => boolean) => data[k] !== undefined && ok(data[k]) ? {[k]: data[k]} : {};
  const payload = {id: data.id, texto: String(data.texto).slice(0, 120), estado: data.estado, hash: data.hash, ...(tarea ? {taskId: tarea} : {}),
    ...opcional('ms', v => typeof v === 'number'), ...opcional('limiteMs', v => typeof v === 'number'),
    ...opcional('cambios', v => !!v && typeof v === 'object'), ...opcional('error', v => typeof v === 'string'),
    ...opcional('prueba', v => v === true), ...opcional('ok', v => typeof v === 'boolean'),
    ...(Array.isArray(data.errores) ? {errores: data.errores.slice(0, 10).map(e => String(e).slice(0, 300))} : {}),
    ...opcional('objetos', v => !!v && typeof v === 'object' && !Array.isArray(v)),
    ...opcional('capturas', v => !!v && typeof v === 'object' && ['antes', 'despues'].every(k => typeof (v as Record<string, unknown>)[k] === 'string'))};
  const seq = appendEvent(db, 'vivo.paso', messageId, payload).seq;
  // `nomos unity importar` (unity/assets.ts): el inventario y el bloque `asset` lo dan por importado
  const asset = data.asset as {nombre?: unknown; ruta?: unknown} | undefined;
  if (data.estado === 'hecho' && asset && texto(asset.nombre)) appendEvent(db, 'vivo.asset_importado', messageId, {nombre: asset.nombre, ruta: String(asset.ruta ?? '')});
  return {seq, messageId};
}

export type Actividad = {at: string; tipo: 'paso' | 'tarea'; texto: string; estado: 'ahora' | 'hecho' | 'error'; taskId?: string;
  cambios?: unknown; ms?: number; error?: string; id?: string; deshecho?: boolean;
  capturas?: {antes: string; despues: string}; prueba?: true; ok?: boolean; errores?: string[]; objetos?: Record<string, boolean>};

/** `POST /vivo/deshecho`: la ventana deshizo esos pasos de un mensaje (docs/vivo-protocolo.md). Solo pasos `hecho` de ese mensaje. */
export function registrarDeshecho(db: DatabaseSync, data: Record<string, unknown>): {seq: number} {
  if (!texto(data.messageId)) throw new Error('invalid_deshecho');
  if (!db.prepare('select 1 from messages where id=?').get(data.messageId)) throw new Error('unknown_message');
  const pasos = data.pasos;
  if (!Array.isArray(pasos) || pasos.length === 0 || !pasos.every(texto)) throw new Error('invalid_deshecho');
  const estado = db.prepare(`select json_extract(payload,'$.estado') e from events where type='vivo.paso' and message_id=?
    and json_extract(payload,'$.id')=? order by seq desc limit 1`);
  if (pasos.some(id => estado.get(data.messageId, id)?.e !== 'hecho')) throw new Error('invalid_deshecho');
  return appendEvent(db, 'vivo.deshecho', data.messageId as string, {messageId: data.messageId, pasos});
}
type Ev = {type: unknown; payload: unknown; created_at: unknown};

/** `actividad` de un mensaje en `GET /messages`: sus pasos y los cambios de estado de las tareas que salieron de él. */
export function actividad(db: DatabaseSync, events: Ev[], taskIds: string[], now = Date.now()): Actividad[] {
  const pasos = new Map<string, Actividad & {limite: number}>();
  const deshechos = new Set(events.filter(e => e.type === 'vivo.deshecho').flatMap(e => JSON.parse(e.payload as string).pasos as string[]));
  for (const e of events.filter(e => e.type === 'vivo.paso')) {
    const p = JSON.parse(e.payload as string), previo = pasos.get(p.id);
    pasos.set(p.id, {...previo, at: previo?.at ?? e.created_at as string, tipo: 'paso', id: p.id, deshecho: deshechos.has(p.id), texto: p.texto, estado: p.estado,
      limite: previo?.limite ?? p.limiteMs ?? REPETIDO_MS, ...(p.cambios ? {cambios: p.cambios} : {}), ...(p.ms !== undefined ? {ms: p.ms} : {}),
      ...(p.error ? {error: p.error} : {}), ...(p.capturas ? {capturas: p.capturas} : {}),
      ...(p.prueba ? {prueba: true} : {}), ...(p.ok !== undefined ? {ok: p.ok} : {}), ...(p.errores ? {errores: p.errores} : {}), ...(p.objetos ? {objetos: p.objetos} : {})});
  }
  const items: Actividad[] = [...pasos.values()].map(({limite, ...a}) =>
    a.estado === 'ahora' && now - Date.parse(a.at) > limite ? {...a, estado: 'error', error: 'sin_respuesta'} : a);
  const ids = [...new Set(taskIds)];
  if (ids.length) {
    const tareas = new Map(db.prepare(`select id,title,directa,state from tasks where id in (${ids.map(() => '?').join(',')})`).all(...ids).map(t => [t.id as string, t]));
    const tareaItems: Actividad[] = [];
    const nacioEnMarcha = (t: Record<string, unknown>, id: string) => {
      if (!t.directa) return false;
      const primero = db.prepare("select json_extract(payload,'$.from') f from events where type='task.moved' and json_extract(payload,'$.taskId')=? order by seq limit 1").get(id);
      return primero ? primero.f === 'implementando' : t.state === 'implementando';
    };
    for (const e of db.prepare(`select type,payload,created_at at from events where type in ('task.created','task.moved','task.blocked')
      and json_extract(payload,'$.taskId') in (${ids.map(() => '?').join(',')}) order by seq`).all(...ids)) {
      const p = JSON.parse(e.payload as string), t = tareas.get(p.taskId);
      if (!t) continue;
      const nombre = `Tarea «${t.title}»`, item = (texto: string, estado: Actividad['estado']) =>
        tareaItems.push({at: e.at as string, tipo: 'tarea', texto, estado, taskId: p.taskId});
      // una directa de Unreal nace en marcha; en Unity nace en cola y arranca con su turno de tarea (un task.moved)
      if (e.type === 'task.created') nacioEnMarcha(t, p.taskId) ? item(`${nombre} en marcha`, 'ahora') : item(`${nombre} creada`, 'hecho');
      else if (e.type === 'task.blocked' && p.reason) item(`${nombre} atascada: ${p.reason}`, 'error');
      else if (e.type === 'task.moved' && p.state === 'implementando' && p.from !== 'implementando') item(`${nombre} en marcha`, 'ahora');
      else if (e.type === 'task.moved' && p.state === 'done') item(`${nombre} terminada`, 'hecho');
    }
    // «en marcha» deja de ser `ahora` en cuanto la tarea pasó a otra cosa
    for (const [i, a] of tareaItems.entries())
      if (a.estado === 'ahora' && tareaItems.slice(i + 1).some(b => b.taskId === a.taskId)) a.estado = 'hecho';
    items.push(...tareaItems);
  }
  return items.sort((a, b) => a.at.localeCompare(b.at));
}
