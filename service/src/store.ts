import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { logEvent } from "./log.ts";

export type EventRow = { seq: number; id: string; type: string; messageId: string | null; payload: Record<string, unknown>; createdAt: string };
export type MessageRow = { id: string; text: string; origin: string; createdAt: string; ackedAt: string | null; replyText: string | null; repliedAt: string | null };
export type Status = { service: true; listener: boolean; listenerAgeSec: number | null; director: string | null; lastAckSeq: number; lastAckAt: string | null; pending: number; paused: boolean };

function transaction<T>(db: DatabaseSync, action: () => T): T {
  db.exec("begin immediate");
  try { const result = action(); db.exec("commit"); return result; }
  catch (error) { db.exec("rollback"); throw error; }
}

export function appendEvent(db: DatabaseSync, type: string, messageId: string | null,
  payload: Record<string, unknown>): { seq: number } {
  const row = db.prepare(`insert into events(id,type,message_id,payload,created_at)
    values (?,?,?,?,?)`).run(randomUUID(), type, messageId, JSON.stringify(payload), new Date().toISOString());
  const seq = Number(row.lastInsertRowid);
  logEvent(db, { seq, type, messageId, payload });
  return { seq };
}

/** `extra` viaja en el evento (p. ej. `respondeA` cuando la persona contesta un bloque de una respuesta de Nomos). */
/** `extra.tarea`: el mensaje va al chat de esa tarea (`messages.task_id`) y no al general. */
export function createMessage(db: DatabaseSync, text: string, origin: string, extra: Record<string, unknown> = {}): { messageId: string; seq: number } {
  return transaction(db, () => {
    const messageId = randomUUID();
    db.prepare("insert into messages(id,text,origin,created_at,task_id) values (?,?,?,?,?)")
      .run(messageId, text, origin, new Date().toISOString(), typeof extra.tarea === "string" ? extra.tarea : null);
    return { messageId, ...appendEvent(db, "message.received", messageId, { text, origin, ...extra }) };
  });
}

export function getMessage(db: DatabaseSync, id: string): MessageRow | undefined {
  return db.prepare(`select id,text,origin,created_at as createdAt,acked_at as ackedAt,
    reply_text as replyText,replied_at as repliedAt from messages where id=?`).get(id) as MessageRow | undefined;
}

export function listEvents(db: DatabaseSync, sinceSeq: number, limit = -1): EventRow[] {
  const rows = db.prepare(`select seq,id,type,message_id as messageId,payload,
    created_at as createdAt from events where seq>? order by seq limit ?`).all(sinceSeq, limit);
  return rows.map(row => ({ ...row, payload: JSON.parse(row.payload as string) })) as EventRow[];
}

/** Hito 18: los eventos de una tarea o run los filtra SQLite; parsear 100 000 para quedarse con 300 paraba el servicio 0,5 s. */
export function eventsOf(db: DatabaseSync, key: "taskId" | "runId", id: string, sinceSeq = 0, type?: string): EventRow[] {
  const rows = db.prepare(`select seq,id,type,message_id as messageId,payload,created_at as createdAt from events
    where seq>? and json_extract(payload,'$.${key}')=? ${type ? "and type=?" : ""} order by seq`).all(sinceSeq, id, ...(type ? [type] : []));
  return rows.map(row => ({ ...row, payload: JSON.parse(row.payload as string) })) as EventRow[];
}

export function pendingEvents(db: DatabaseSync): EventRow[] {
  const director = db.prepare("select last_ack_seq from director where id=1").get()!;
  // hito 18: filtra en SQL; leer y parsear todo lo posterior al último ack (48 000 eventos en Block Kings) costaba 0,2 s por /status
  const rows = db.prepare(`select seq,id,type,message_id as messageId,payload,created_at as createdAt from events
    where seq>? and type='message.received' and json_extract(payload,'$.tarea') is null order by seq`).all(Number(director.last_ack_seq));
  return rows.map(row => ({ ...row, payload: JSON.parse(row.payload as string) })) as EventRow[];
}

export function ackEvent(db: DatabaseSync, seq: number, session: string): void {
  transaction(db, () => {
    const event = db.prepare("select message_id from events where seq=? and type='message.received'").get(seq);
    if (!event) throw new Error("unknown_event");
    const message = getMessage(db, event.message_id as string)!;
    db.prepare("update director set last_ack_seq=max(last_ack_seq,?) where id=1").run(seq);
    if (message.ackedAt) return;
    db.prepare("update messages set acked_at=? where id=?").run(new Date().toISOString(), message.id);
    appendEvent(db, "message.read", message.id, { seq, session });
  });
}

/** `bloques`, ya validados (vivo/bloques.ts): los componentes de la respuesta (docs/vivo-componentes.md). */
export function publishReply(db: DatabaseSync, messageId: string, text: string, bloques: unknown[] = []): { seq: number } {
  return transaction(db, () => {
    if (!getMessage(db, messageId)) throw new Error("unknown_message");
    db.prepare("update messages set reply_text=?,replied_at=? where id=?")
      .run(text, new Date().toISOString(), messageId);
    return appendEvent(db, "message.replied", messageId, { messageId, text, ...(bloques.length ? { bloques } : {}) });
  });
}

export function heartbeat(db: DatabaseSync, session: string): void {
  db.prepare("update director set session=?,alive_at=? where id=1").run(session, new Date().toISOString());
}

export function status(db: DatabaseSync, now = new Date()): Status {
  const row = db.prepare("select * from director where id=1").get()!;
  const age = row.alive_at ? Math.max(0, (now.getTime() - Date.parse(row.alive_at as string)) / 1000) : null;
  const ack = db.prepare("select max(acked_at) as at from messages").get()!;
  return { service: true, listener: age !== null && age < 6, listenerAgeSec: age,
    director: row.session as string | null, lastAckSeq: Number(row.last_ack_seq),
    lastAckAt: ack.at as string | null, pending: pendingEvents(db).length, paused: Boolean(row.paused) };
}
