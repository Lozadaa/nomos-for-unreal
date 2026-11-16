import { delegado } from './operacion.ts';
import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { renameSync, rmSync } from 'node:fs';
import type { Artifact, Run, Task } from './model.ts';
import type { SchedulerConfig } from './config.ts';
import { filtered, transaction } from './repo/rows.ts';
import { blockTask, moveTask, requireTask } from './repo/tasks.ts';
import { listArtifacts } from './repo/artifacts.ts';
import { holdTask, liftHold } from './hold.ts';
import { enqueue } from './commands.ts';
import { appendEvent, createMessage } from './store.ts';
import { latestBuild } from './play.ts';
import { openDecision } from './repo/decisions.ts';

/**
 * Hito 22, Tarea 4: el usuario aprueba lo que se ve y se juega. Tras la revisión de IA aprobada, las tareas de
 * `approval.areas` (y los cierres de hito) quedan «Por aprobar», retenidas, hasta que él apruebe o pida cambios.
 */
export type Approval = {id: string; taskId: string; state: 'pending' | 'approved' | 'changes'; focus: string[];
  createdAt: string; updatedAt: string; resolvedAt: string | null;
  /** hito 29: conflicto en un binario con un peer; `choice` = la versión que se quedó */ conflict?: Conflict | null; choice?: 'mine' | 'theirs' | 'manual' | null;
  /** hito 28: línea base visual propuesta; `changes` = rechazada */ baseline?: BaselineProposal | null};
/** Hito 28: la captura propuesta, dónde quedará al aprobarla, la actual (si hay) y el diff contra ella. */
export type BaselineProposal = {name: string; proposal: string; baseline: string; current: string | null; diff: string | null};
/** Hito 29: las dos versiones de un binario en conflicto (quién, tarea, cuándo). */
export type ConflictSide = {who: string; frente: string; task: string; at: string; taskId?: string | null; peerId?: string | null};
export type Conflict = {files: string[]; mine: ConflictSide; theirs: ConflictSide};
export type ApprovalComment = {approvalId: string | null; taskId: string | null; text: string; imageId?: string; kind: 'comment' | 'changes'; at: string};
const holdReason = 'Esperando tu aprobación';
export const defaultAreas = ['gameplay', 'arte', 'ui', 'animacion'];

export function migrateApprovals(db: DatabaseSync): void {
  db.exec(`create table if not exists approvals(id text primary key, task_id text not null,
    state text not null check(state in ('pending','approved','changes')), focus text not null default '[]',
    created_at text not null, updated_at text not null, resolved_at text)`);
  const columns = db.prepare('pragma table_info(approvals)').all();
  for (const column of ['conflict', 'choice', 'baseline']) if (!columns.some(row => row.name === column)) db.exec(`alter table approvals add column ${column} text`);
}

/** `Aprobación: usuario|no` en la spec manda; si no, el área o el rol en `approval.areas`, o un cierre de hito. */
export function needsApproval(task: Pick<Task, 'title' | 'spec' | 'area' | 'assigneeRole'>, config: SchedulerConfig): boolean {
  const declared = /^\s*aprobaci[oó]n\s*:\s*(usuario|no)\b/im.exec(task.spec ?? '');
  if (declared) return declared[1].toLowerCase() === 'usuario';
  if (/cierre de hito/i.test(task.title) || isClosingTask(task)) return true;
  // máquina y reglas: sin nadie delante y decidiendo por la persona, ninguna área espera su aprobación (lo explícito manda)
  const areas = (config as {approval?: {areas?: string[]}}).approval?.areas ?? (delegado(config as Record<string, unknown>) ? [] : defaultAreas);
  return areas.includes(task.area) || areas.includes(task.assigneeRole ?? '');
}

const decode = (row: Record<string, unknown>): Approval => ({id: row.id as string, taskId: row.task_id as string, state: row.state as Approval['state'],
  focus: JSON.parse(row.focus as string), createdAt: row.created_at as string, updatedAt: row.updated_at as string, resolvedAt: row.resolved_at as string | null,
  conflict: row.conflict ? JSON.parse(row.conflict as string) : null, choice: (row.choice ?? null) as Approval['choice'],
  baseline: row.baseline ? JSON.parse(row.baseline as string) : null});
export const getApproval = (db: DatabaseSync, id: string) => { const row = db.prepare('select * from approvals where id=?').get(id); return row ? decode(row) : undefined; };
export function requireApproval(db: DatabaseSync, id: string): Approval {
  const approval = getApproval(db, id); if (!approval) throw new Error('unknown_approval'); return approval;
}
export const pendingApproval = (db: DatabaseSync, taskId: string) => {
  // hito 28: una línea base propuesta no retiene la tarea
  const row = db.prepare("select * from approvals where task_id=? and state='pending' and baseline is null order by created_at desc limit 1").get(taskId);
  return row ? decode(row) : undefined;
};
const implementer = (db: DatabaseSync, taskId: string) => filtered<Run>(db, 'runs', {taskId})
  .filter(r => r.role !== 'revisor' && ['claude', 'codex', 'opencode'].includes(r.provider)).at(-1);

/** «En qué fijarte»: lo que escribió el worker al entregar, o el revisor, o los criterios de aceptación (de 2 a 4 puntos). */
function focusOf(db: DatabaseSync, task: Task, reviewer?: string[]): string[] {
  const clean = (list: unknown) => Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string' && !!s.trim()).slice(0, 4) : [];
  const worker = clean(implementer(db, task.id)?.metadata.focus), review = clean(reviewer);
  return worker.length ? worker : review.length ? review : task.acceptance.slice(0, 4);
}

export function requestApproval(db: DatabaseSync, task: Task, reviewerFocus?: string[]): Approval {
  return transaction(db, () => {
    const open = pendingApproval(db, task.id);
    if (open) return open;
    const id = randomUUID(), now = new Date().toISOString();
    db.prepare(`insert into approvals(id,task_id,state,focus,created_at,updated_at) values(?,?,'pending',?,?,?)`)
      .run(id, task.id, JSON.stringify(focusOf(db, task, reviewerFocus)), now, now);
    holdTask(db, task.id, holdReason);
    appendEvent(db, 'approval.requested', null, {approvalId: id, taskId: task.id});
    return requireApproval(db, id);
  });
}
/** Desde la revisión aprobada: `null` si la tarea no pasa por el usuario. */
export const finishReviewApproval = (db: DatabaseSync, task: Task, config: SchedulerConfig, reviewerFocus?: string[]) =>
  needsApproval(task, config) ? requestApproval(db, task, reviewerFocus) : null;

function settle(db: DatabaseSync, approval: Approval, state: Approval['state']): Approval {
  if (approval.state !== 'pending') throw new Error('invalid_transition');
  const now = new Date().toISOString();
  db.prepare('update approvals set state=?,updated_at=?,resolved_at=? where id=?').run(state, now, now, approval.id);
  liftHold(db, approval.taskId, state === 'approved' ? 'aprobada por el usuario' : 'cambios pedidos por el usuario');
  return requireApproval(db, approval.id);
}
/** Hito 28: una propuesta pendiente por nombre; la siguiente captura la renueva en vez de abrir otra. */
export function requestBaseline(db: DatabaseSync, taskId: string, baseline: BaselineProposal): Approval {
  return transaction(db, () => {
    const open = db.prepare("select id from approvals where state='pending' and json_extract(baseline,'$.name')=?").get(baseline.name)?.id as string | undefined;
    const now = new Date().toISOString();
    if (open) { db.prepare('update approvals set baseline=?,updated_at=? where id=?').run(JSON.stringify(baseline), now, open); return requireApproval(db, open); }
    const id = randomUUID();
    db.prepare(`insert into approvals(id,task_id,state,focus,created_at,updated_at,baseline) values(?,?,'pending','[]',?,?,?)`)
      .run(id, taskId, now, now, JSON.stringify(baseline));
    appendEvent(db, 'approval.requested', null, {approvalId: id, taskId, baseline: baseline.name});
    return requireApproval(db, id);
  });
}
/** Aprobar mueve la propuesta a `docs/baseline/` y desde ahí juzga; rechazarla la borra y la siguiente captura propone otra. */
export const settleBaseline = (db: DatabaseSync, id: string, ok: boolean) => transaction(db, () => {
  const approval = requireApproval(db, id), b = approval.baseline, now = new Date().toISOString();
  if (!b || approval.state !== 'pending') throw new Error('invalid_transition');
  if (ok) renameSync(b.proposal, b.baseline); else rmSync(b.proposal, {force: true});
  db.prepare('update approvals set state=?,updated_at=?,resolved_at=? where id=?').run(ok ? 'approved' : 'changes', now, now, id);
  appendEvent(db, ok ? 'baseline.approved' : 'baseline.rejected', null, {approvalId: id, taskId: approval.taskId, name: b.name});
  return requireApproval(db, id);
});
export const approve = (db: DatabaseSync, id: string) => transaction(db, () => {
  if (requireApproval(db, id).baseline) return settleBaseline(db, id, true);
  if (requireApproval(db, id).conflict) throw new Error('invalid_transition');
  const done = settle(db, requireApproval(db, id), 'approved');
  appendEvent(db, 'approval.approved', null, {approvalId: id, taskId: done.taskId});
  return done;
});

/** Hito 29: conflicto en un binario; la tarea queda bloqueada y quien chocó elige versión en «Por aprobar». */
export function requestConflict(db: DatabaseSync, taskId: string, conflict: Conflict, reason: string): Approval {
  return transaction(db, () => {
    const id = randomUUID(), now = new Date().toISOString();
    db.prepare(`insert into approvals(id,task_id,state,focus,created_at,updated_at,conflict) values(?,?,'pending','[]',?,?,?)`)
      .run(id, taskId, now, now, JSON.stringify(conflict));
    blockTask(db, taskId, reason);
    appendEvent(db, 'approval.requested', null, {approvalId: id, taskId, conflict: true});
    return requireApproval(db, id);
  });
}
/** «Quedarme con la mía» / «Quedarme con la suya» (o `manual`, si la persona lo resolvió a mano). La integración lo aplica. */
export function keepVersion(db: DatabaseSync, id: string, side: unknown): Approval {
  if (side !== 'mine' && side !== 'theirs' && side !== 'manual') throw new Error('invalid_conflict_side');
  return transaction(db, () => {
    const approval = requireApproval(db, id), now = new Date().toISOString();
    if (!approval.conflict || approval.state !== 'pending') throw new Error('invalid_transition');
    db.prepare("update approvals set state='approved',choice=?,updated_at=?,resolved_at=? where id=?").run(side, now, now, id);
    appendEvent(db, 'approval.conflict_chosen', null, {approvalId: id, taskId: approval.taskId, side});
    return requireApproval(db, id);
  });
}

const title = (db: DatabaseSync, taskId: string) => requireTask(db, taskId).title;
/** El texto literal del usuario va como corrección al mismo worker; la tarea vuelve a implementando. */
export function requestChanges(db: DatabaseSync, id: string, text: unknown, imageId?: unknown): Approval {
  if (typeof text !== 'string' || !text.trim()) throw new Error('invalid_approval_comment');
  return transaction(db, () => {
    const done = settle(db, requireApproval(db, id), 'changes'), run = implementer(db, done.taskId);
    if (!run) throw new Error('invalid_transition');
    enqueue(db, 'worker.send', {runId: run.id, text: `Cambios pedidos por el usuario al revisar lo que se ve y se juega:\n\n${text.trim()}\n\n`
      + 'Corrígelo, commitea y repite NOMOS_DONE.'}, `approval.changes:${id}`);
    db.prepare('update tasks set review_approved=0 where id=?').run(done.taskId);
    if (requireTask(db, done.taskId).state !== 'implementando') moveTask(db, done.taskId, 'implementando', 'Cambios pedidos por el usuario');
    appendEvent(db, 'approval.changes_requested', null, {approvalId: id, taskId: done.taskId, text: text.trim(), ...(typeof imageId === 'string' ? {imageId} : {})});
    return done;
  });
}

/** Una nota que no bloquea: llega al director como mensaje del chat. Sin `id`, comentario general. */
export function comment(db: DatabaseSync, id: string | null, text: unknown, imageId?: unknown): {messageId: string} {
  if (typeof text !== 'string' || !text.trim()) throw new Error('invalid_approval_comment');
  // createMessage abre su propia transacción: el mensaje y el evento van uno tras otro
  {
    const approval = id ? requireApproval(db, id) : undefined, image = typeof imageId === 'string' ? imageId : undefined;
    const about = approval ? `Comentario sobre «${title(db, approval.taskId)}» (Por aprobar)` : 'Comentario general en Por aprobar';
    const {messageId} = createMessage(db, `${about}: ${text.trim()}${image ? ' (con una imagen adjunta)' : ''}`, 'aprobacion');
    appendEvent(db, 'approval.commented', messageId, {approvalId: approval?.id ?? null, taskId: approval?.taskId ?? null, text: text.trim(),
      messageId, ...(image ? {imageId: image} : {})});
    return {messageId};
  }
}

const comments = (db: DatabaseSync): ApprovalComment[] => db.prepare(`select type,payload,created_at from events
  where type in ('approval.commented','approval.changes_requested') order by seq`).all().map(row => {
  const p = JSON.parse(row.payload as string);
  return {approvalId: p.approvalId ?? null, taskId: p.taskId ?? null, text: p.text, ...(p.imageId ? {imageId: p.imageId} : {}),
    kind: row.type === 'approval.commented' ? 'comment' : 'changes', at: row.created_at as string};
});
/** «Una frase de qué es»: la primera línea de «## Qué» de la spec. */
const summaryOf = (spec: string) => (/^##\s*Qué\s*$\n+([^\n#][^\n]*)/m.exec(spec)?.[1] ?? spec.split('\n').find(l => l.trim() && !l.startsWith('#')) ?? '').trim().slice(0, 200);

/** De lo que dejan las comprobaciones, solo la última pasada de cada una (con todos sus estados y resoluciones);
 *  las de intentos anteriores ya no son lo que se aprueba. Lo que no viene de una comprobación se queda. */
export function latestCheck(artifacts: Artifact[]): Artifact[] {
  const of = (x: Artifact) => { const p = (x.provenance ?? {}) as Record<string, unknown>;
    return typeof p.check === 'string' && typeof p.testRunId === 'string' ? {check: p.check, run: p.testRunId} : null; };
  const latest = new Map<string, Artifact>();
  for (const x of artifacts) { const k = of(x); if (k && !((latest.get(k.check)?.createdAt ?? '') > x.createdAt)) latest.set(k.check, x); }
  return artifacts.filter(x => { const k = of(x); return !k || of(latest.get(k.check)!)!.run === k.run; });
}

/** `GET /approvals`: lo pendiente primero; cada elemento con su evidencia visual (vídeos e imágenes) y sus comentarios. */
export function listApprovals(db: DatabaseSync) {
  const all = db.prepare('select * from approvals order by created_at desc').all().map(decode), notes = comments(db);
  const items = all.toSorted((a, b) => Number(b.state === 'pending') - Number(a.state === 'pending')).map(a => {
    const task = requireTask(db, a.taskId), visual = (x: Artifact) => x.kind === 'video' || x.kind === 'screenshot';
    const evidence = latestCheck(listArtifacts(db, {taskId: a.taskId}).filter(visual))
      .toSorted((x, y) => Number(y.kind === 'video') - Number(x.kind === 'video') || y.createdAt.localeCompare(x.createdAt));
    // hito 28: la línea base trae sus imágenes (propuesta, actual, diff) por `/approvals/:id/baseline/…`
    if (a.baseline) return {...a, type: 'baseline', title: `Línea base: ${a.baseline.name.split('-').join(' ')}`, area: task.area,
      summary: `Propuesta desde «${task.title}». Hasta que la apruebes, esta comprobación visual informa sin fallar.`, evidence: [],
      comments: notes.filter(c => c.approvalId === a.id), blocked: null};
    return {...a, type: a.conflict ? 'conflict' : 'task', title: task.title, area: task.area, summary: summaryOf(task.spec), evidence, comments: notes.filter(c => c.approvalId === a.id),
      blocked: task.waitReason === noPlayableApproval ? noPlayableApproval : null};
  });
  return {pending: all.filter(a => a.state === 'pending').length, items, general: notes.filter(c => !c.approvalId)};
}
export const pendingCount = (db: DatabaseSync) => Number(db.prepare("select count(*) n from approvals where state='pending'").get()!.n);

/** Hito 25: tarea de cierre de hito, por rol o por título. */
export const isClosingTask = (task: Pick<Task, 'title' | 'assigneeRole'>) => task.assigneeRole === 'cierre' || /^\s*cierre/i.test(task.title);
export const noPlayableApproval = 'Falta tu aprobación sobre la build jugable';
/** Build estampada y un «Aprobar» del usuario posterior al último commit del responsable y a esa build. */
export function playableApproved(db: DatabaseSync, dataDir: string, taskId: string): boolean {
  const approved = db.prepare(`select seq,created_at at from events where type='approval.approved' and json_extract(payload,'$.taskId')=?
    order by seq desc limit 1`).get(taskId), run = implementer(db, taskId), build = latestBuild(dataDir, db).build;
  const finished = run ? db.prepare(`select max(seq) seq from events where type='run.finished' and json_extract(payload,'$.runId')=?`).get(run.id)?.seq : 0;
  return !!approved && !!build?.origin && Number(approved.seq) > Number(finished ?? 0) && Date.parse(approved.at as string) >= Date.parse(build.builtAt);
}

const noBuild = 'Hoy no hay build jugable aprobada';
/**
 * Hito 25: en jam, un cierre de hito con más de 24 h sin build aprobada (ni pregunta ya hecha) abre la Decisión de recortar.
 * Hito 26: cuenta desde la última aprobación de cualquier cierre o, sin ninguna, desde `jam.start` (no desde que se creó la tarea).
 */
export function jamSweep(db: DatabaseSync, config: SchedulerConfig, now = Date.now()): void {
  const jam = (config as {jam?: {enabled?: unknown; start?: string}}).jam;
  if (!jam?.enabled) return;
  const closing = filtered<Task>(db, 'tasks').filter(t => isClosingTask(t)), ids = new Set(closing.map(t => t.id));
  const approved = db.prepare("select payload,created_at at from events where type='approval.approved'").all()
    .filter(e => ids.has(JSON.parse(e.payload as string).taskId)).map(e => e.at as string).sort().at(-1);
  for (const task of closing.filter(t => t.state !== 'done')) {
    const asked = db.prepare('select max(created_at) at from decisions where task_id=? and reason=?').get(task.id, noBuild)!.at as string | null;
    const last = [approved, asked].filter((x): x is string => !!x).sort().at(-1) ?? jam.start ?? task.createdAt;
    if (now - Date.parse(last) > 24 * 3_600_000) openDecision(db, {taskId: task.id, reason: noBuild, options: [
      {id: 'recortar', label: 'Recortar', description: 'Aplica el siguiente recorte de «Recortes si falta tiempo» en docs/plan-jam.md'},
      {id: 'seguir', label: 'Seguir', description: 'Sigue sin recortar; se vuelve a preguntar tras otras 24 h sin aprobación'}]});
  }
}
