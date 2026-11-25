import type { DatabaseSync } from 'node:sqlite';
import { appendEvent, createMessage, getMessage } from './store.ts';
import { pasosAlDia, reglaAlDia, respuestaDeBloque, type Bloque } from './vivo/bloques.ts';
import { actividad, type Actividad } from './vivo/pasos.ts';
import { dirname, resolve } from 'node:path';
import { assetAlDia, cacheAssetStore, inventarioAssets, type Asset } from './unity/assets.ts';

/** Chat en vivo (hito 10): el usuario ve en qué punto está su mensaje y lo que el director creó por él. */
export const typingTimeoutMs = 3 * 60_000;
/** Sin `messageId`, lo que crea el director se atribuye al último mensaje que leyó en este plazo. */
export const linkWindowMs = 15 * 60_000;

export type MessageState = 'recibido' | 'leido' | 'respondiendo' | 'respondido';
export type MessageLink = {kind: 'task' | 'decision' | 'correction'; taskId: string; decisionId?: string; at: string};
export type ChatMessage = {id: string; text: string; createdAt: string; state: MessageState; readAt: string | null; typingAt: string | null;
  repliedAt: string | null; timedOut: boolean; /** hito 27: «Ana (UI)» si lo envió un compañero del equipo */ from: string | null;
  /** Nomos en vivo: lo que la persona tenía delante en el motor («escena: X · selección: a, b»); va aparte del texto, que el chat enseña limpio */ contexto: string | null; replies: {text: string; at: string; /** componentes (docs/vivo-componentes.md) */ bloques: unknown[]}[]; links: MessageLink[];
  /** Garantía en vivo (docs/vivo-protocolo.md): hay un director arrancando o en marcha y aún no lo acusó */ entregado: boolean;
  /** entregado hace más de 90 s sin acuse: «Nomos está arrancando, tarda más de lo normal» */ demora: boolean;
  /** el servicio dejó de intentarlo: el motivo en llano, qué hacer (también está en `avisos`) */ fallo: string | null;
  /** avisos del servicio en la conversación (pausa, fallo); no son respuestas y no cambian `state` */ avisos: {tipo: string; text: string; at: string; taskId?: string}[];
  /** reacción de Nomos al mensaje (un emoji) o null */ reaccion: string | null;
  /** lo que Nomos hizo por este mensaje, sin IA: pasos en vivo y cambios de sus tareas (docs/vivo-protocolo.md) */ actividad: Actividad[];
  /** tiempo y tokens de las runs de director que lo acusaron; null sin medición (docs/vivo-protocolo.md) */ coste: Coste | null};

/** Lo que costó un mensaje: suma de las runs de director terminadas cuyo intervalo contiene su acuse. */
export type Coste = {ms: number; entrada: number; salida: number; cache: number; turnos: number};

/** Tokens de `spends` (los deja `runTokens` de transcript.ts); la nota `sin transcripción` no es JSON y no cuenta. */
function costeDe(db: DatabaseSync, ackedAt: string | null): Coste | null {
  if (!ackedAt) return null;
  const runs = db.prepare(`select r.started_at s, r.finished_at f, (select note from spends where run_id=r.id and kind='tokens' limit 1) n
    from runs r where r.role='director' and r.finished_at is not null and r.started_at<=? and r.finished_at>=?`).all(ackedAt, ackedAt);
  const coste: Coste = {ms: 0, entrada: 0, salida: 0, cache: 0, turnos: 0};
  let medido = false;
  for (const r of runs) {
    coste.ms += Date.parse(r.f as string) - Date.parse(r.s as string);
    let u: any;
    try { u = JSON.parse(String(r.n)); } catch { continue; }
    if (!u || typeof u !== 'object') continue;
    medido = true;
    coste.entrada += u.input ?? 0; coste.salida += u.output ?? 0; coste.cache += (u.cacheRead ?? 0) + (u.cacheWrite ?? 0); coste.turnos += u.turns ?? 0;
  }
  return medido ? coste : null;
}

const linkTypes: Record<string, MessageLink['kind']> = {'task.created': 'task', 'decision.opened': 'decision', 'worker.message_sent': 'correction'};
const replyTypes = ['message.replied', 'reply.published'];

const ORIGENES_PERSONA = ['web', 'unreal', 'unity'];

/**
 * La persona contesta un bloque (`pregunta` u `opciones`) de una respuesta de Nomos: queda contestado y bloqueado, y se
 * crea un mensaje suyo con lo elegido y `respondeA`, que despierta al director como cualquier otro. Nadie espera escuchando.
 */
export function contestarBloque(db: DatabaseSync, messageId: string, bloqueId: string, elegidas: unknown, libre?: unknown): {messageId: string; seq: number; texto: string} {
  const original = db.prepare('select origin from messages where id=?').get(messageId);
  if (!original) throw new Error('unknown_message');
  const eventos = db.prepare(`select payload from events where message_id=? and type in (${replyTypes.map(() => '?').join(',')}) order by seq desc`).all(messageId, ...replyTypes);
  const bloque = eventos.map(e => (JSON.parse(e.payload as string).bloques ?? []) as Bloque[]).flat().find(b => b.id === bloqueId);
  if (!bloque) throw new Error('unknown_bloque');
  if (db.prepare("select 1 from events where message_id=? and type='message.block_answered' and json_extract(payload,'$.bloqueId')=?").get(messageId, bloqueId))
    throw new Error('bloque_contestado');
  const respuesta = respuestaDeBloque(bloque, elegidas, libre);
  appendEvent(db, 'message.block_answered', messageId, {messageId, bloqueId, ...respuesta});
  const origen = ORIGENES_PERSONA.includes(String(original.origin)) ? String(original.origin) : 'web';
  const pregunta = bloque.tipo === 'pregunta' ? String(bloque.pregunta) : null;
  return {...createMessage(db, respuesta.texto, origen, {respondeA: {messageId, bloqueId, elegidas: respuesta.elegidas, ...(pregunta ? {pregunta} : {})}}), texto: respuesta.texto};
}

/**
 * La persona mueve un bloque `ajuste`: `message.block_adjusted {messageId, bloqueId, valor}` y `valorActual` en GET /messages.
 * No crea mensaje ni despierta al director: lo lee en su siguiente turno («La persona dejó X en N»).
 */
export function ajustarBloque(db: DatabaseSync, messageId: string, bloqueId: string, valor: unknown): {seq: number} {
  if (!getMessage(db, messageId)) throw new Error('unknown_message');
  const eventos = db.prepare(`select payload from events where message_id=? and type in (${replyTypes.map(() => '?').join(',')}) order by seq desc`).all(messageId, ...replyTypes);
  const bloque = eventos.map(e => (JSON.parse(e.payload as string).bloques ?? []) as Bloque[]).flat().find(b => b.id === bloqueId);
  if (!bloque) throw new Error('unknown_bloque');
  if (bloque.tipo !== 'ajuste') throw new Error('invalid_ajuste');
  const color = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i, sinRango = bloque.min === undefined && bloque.max === undefined;
  const esColor = ['luz.color', 'material.color'].includes(String(bloque.parametro)) || (String(bloque.parametro).startsWith('prop:') && sinRango);
  const ok = typeof valor === 'number' ? Number.isFinite(valor) && !['luz.color', 'material.color'].includes(String(bloque.parametro)) : esColor && typeof valor === 'string' && color.test(valor);
  if (!ok) throw new Error('invalid_ajuste');
  return appendEvent(db, 'message.block_adjusted', messageId, {messageId, bloqueId, valor});
}

/** Un emoji solo (con sus modificadores, banderas o secuencias con ZWJ), sin texto alrededor. */
const unEmoji = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\uFE0F|\p{Emoji_Modifier}|\u200D(?:\p{Extended_Pictographic})\uFE0F?)*$/u;

/** Nomos en vivo: Nomos reacciona a un mensaje con un emoji (`message.reaction`); la última reacción sustituye a la anterior. */
export function reaccionar(db: DatabaseSync, messageId: string, emoji: unknown): {seq: number; emoji: string} {
  if (!getMessage(db, messageId)) throw new Error('unknown_message');
  if (typeof emoji !== 'string' || !unEmoji.test(emoji.trim())) throw new Error('invalid_emoji');
  return {...appendEvent(db, 'message.reaction', messageId, {messageId, emoji: emoji.trim()}), emoji: emoji.trim()};
}

/** El director empieza a redactar: `director.typing {messageId, since}`. */
export function startTyping(db: DatabaseSync, messageId: string): {seq: number} {
  if (!getMessage(db, messageId)) throw new Error('unknown_message');
  const since = new Date().toISOString();
  db.prepare('update messages set typing_at=? where id=?').run(since, messageId);
  return appendEvent(db, 'director.typing', messageId, {messageId, since});
}

/** Leído y sin respuesta en 3 min → `director.typing_timeout` (una vez por mensaje). */
export function checkTyping(db: DatabaseSync, now = new Date()): void {
  const limit = new Date(now.getTime() - typingTimeoutMs).toISOString();
  const late = db.prepare(`select id from messages where acked_at is not null and acked_at<=? and replied_at is null and timed_out_at is null and task_id is null`).all(limit);
  for (const row of late) {
    db.prepare('update messages set timed_out_at=? where id=?').run(now.toISOString(), row.id as string);
    appendEvent(db, 'director.typing_timeout', row.id as string, {messageId: row.id});
  }
}

/** El mensaje al que se enlaza algo que crea el director: el que dice, o el último que leyó en los últimos 15 min. */
export function linkedMessage(db: DatabaseSync, explicit: unknown, now = new Date()): string | null {
  if (typeof explicit === 'string' && explicit.trim()) {
    if (!getMessage(db, explicit)) throw new Error('unknown_message');
    return explicit;
  }
  const since = new Date(now.getTime() - linkWindowMs).toISOString();
  const row = db.prepare('select id from messages where acked_at is not null and acked_at>=? and task_id is null order by acked_at desc, rowid desc limit 1').get(since);
  return (row?.id as string | undefined) ?? null;
}

/** Los mensajes con su estado, sus respuestas (la primera corta y el cierre) y lo que se creó a partir de ellos. */
export function listMessages(db: DatabaseSync, limit = 200, dataDir?: string): ChatMessage[] {
  // `asset`: la caché de la Asset Store se lee una vez por llamada y solo si algún bloque la necesita
  const projectDir = dataDir ? dirname(resolve(dataDir)) : undefined;
  let inventario: Asset[] | undefined;
  // el chat de cada tarea va aparte (tarea-turno.ts, GET /tasks/<id>/chat)
  const rows = db.prepare(`select id,text,origin,created_at,acked_at,typing_at,replied_at,timed_out_at from messages where task_id is null order by created_at desc limit ?`).all(limit).reverse();
  // garantía en vivo: el director arrancando o en marcha (run de director viva o despertar pendiente)
  const vivo = db.prepare("select started_at s from runs where role='director' and state='running' order by started_at desc limit 1").get();
  const despertando = !!db.prepare("select 1 from commands where type='director.wake' and state in ('pending','running')").get();
  const ahora = Date.now();
  return rows.map(row => {
    const id = row.id as string;
    const events = db.prepare('select type,payload,created_at from events where message_id=? order by seq').all(id);
    // componentes: cada bloque contestado trae su `respuesta` (lo elegido y cuándo)
    const contestados = new Map(events.filter(e => e.type === 'message.block_answered').map(e => { const p = JSON.parse(e.payload as string);
      return [String(p.bloqueId), {elegidas: p.elegidas as string[], texto: String(p.texto ?? ''), at: e.created_at as string}] as const; }));
    // `ajuste`: el último valor que dejó la persona
    const ajustados = new Map(events.filter(e => e.type === 'message.block_adjusted').map(e => { const p = JSON.parse(e.payload as string); return [String(p.bloqueId), p.valor] as const; }));
    const replies = events.filter(e => replyTypes.includes(e.type as string)).map(e => { const p = JSON.parse(e.payload as string);
      const bloques = Array.isArray(p.bloques) ? (p.bloques as Bloque[]).map(b => reglaAlDia(db, pasosAlDia(db, contestados.has(b.id) ? {...b, respuesta: contestados.get(b.id)} : b)))
        .map(b => ajustados.has(b.id) ? {...b, valorActual: ajustados.get(b.id)} : b)
        .map(b => b.tipo === 'asset' && projectDir ? assetAlDia(b, projectDir, inventario ??= inventarioAssets(projectDir, cacheAssetStore(), db), db) : b) : [];
      return {text: String(p.text ?? ''), at: e.created_at as string, bloques}; });
    const links = events.filter(e => linkTypes[e.type as string]).map(e => {
      const payload = JSON.parse(e.payload as string) as {taskId: string; decisionId?: string};
      return {kind: linkTypes[e.type as string], taskId: payload.taskId, ...(payload.decisionId ? {decisionId: payload.decisionId} : {}), at: e.created_at as string};
    });
    const typingAt = row.typing_at as string | null, lastReply = replies.at(-1)?.at ?? null;
    // por orden de eventos, no por hora: typing y respuesta pueden caer en el mismo milisegundo
    const lastOf = (types: string[]) => events.findLastIndex(e => types.includes(e.type as string));
    const typing = lastOf(['director.typing']) > lastOf([...replyTypes, 'director.typing_timeout']);
    const state: MessageState = typing ? 'respondiendo' : lastReply ? 'respondido' : row.acked_at ? 'leido' : 'recibido';
    // hito 29 los firma «Nombre (frente): texto»; la firma va aparte para que el panel no diga «Tú»
    const peer = row.origin === 'equipo' ? /^(.+? \([^)]*\)): ([\s\S]*)$/.exec(row.text as string) : null;
    // el texto guardado lleva la línea del motor para el director; el chat la recibe aparte
    const motor = /\n\[(?:Unreal|Unity)\] ([^\n]*)$/.exec(row.text as string);
    const limpio = motor ? (row.text as string).slice(0, motor.index) : row.text as string;
    const avisos = events.filter(e => e.type === 'message.notice').map(e => { const p = JSON.parse(e.payload as string);
      return {tipo: String(p.tipo ?? ''), text: String(p.text ?? ''), at: e.created_at as string, ...(p.taskId ? {taskId: String(p.taskId)} : {})}; });
    const fallo = events.some(e => e.type === 'director.wake_abandoned') ? avisos.findLast(a => a.tipo === 'fallo' || a.tipo === 'sesion')?.text ?? null : null;
    const reaccion = events.findLast(e => e.type === 'message.reaction');
    const pendiente = !row.acked_at && !lastReply && !fallo && row.origin !== 'equipo';
    const entregado = pendiente && (!!vivo || despertando);
    const demora = entregado && !!vivo && ahora - Math.max(Date.parse(vivo.s as string), Date.parse(row.created_at as string)) > 90_000;
    return {id, text: peer ? peer[2] : limpio, contexto: motor ? motor[1] : null, from: peer ? peer[1] : null, createdAt: row.created_at as string, state, readAt: row.acked_at as string | null, typingAt,
      repliedAt: lastReply, timedOut: !!row.timed_out_at, replies, links, entregado, demora, fallo, avisos,
      reaccion: reaccion ? String(JSON.parse(reaccion.payload as string).emoji ?? '') || null : null,
      actividad: actividad(db, events, links.filter(l => l.kind === 'task').map(l => l.taskId), ahora),
      coste: costeDe(db, row.acked_at as string | null)};
  });
}
