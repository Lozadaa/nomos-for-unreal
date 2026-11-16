import { randomUUID } from 'node:crypto';
import type { Handler, WorkerContext } from '../runner.ts';
import type { Run } from '../model.ts';
import type { WorkerProvider } from '../config.ts';
import { readConfig, maxWorkerMinutes } from '../config.ts';
import { filtered, transaction } from '../repo/rows.ts';
import { finishRun, startRun } from '../repo/runs.ts';
import { requireRun, runTree, updateRun, queuePoll } from '../repo/worker.ts';
import { getTask, requireTask, setTaskWait } from '../repo/tasks.ts';
import { enqueue } from '../commands.ts';
import { acquire } from '../leases.ts';
import { appendEvent } from '../store.ts';
import { schedulingBlocked } from '../scheduler-admission.ts';
import { isHeavy, machineReason } from '../unreal-turn.ts';
import { probeMachine } from '../machine.ts';
import { briefLine, launchCommand } from './worker-launch.ts';
import { continuationBrief } from './worker-relay.ts';
import { claudeSession } from './worker-deliver.ts';

export const staleCause = 'terminal_handle_stale';
const workers = ['claude', 'codex', 'opencode'];

/**
 * Hito 22: al arrancar el servicio (tras un reinicio del PC), las runs en marcha cuyo terminal ya no existe en Orca
 * pasan a `failed` con `terminal_handle_stale`; si la tarea sigue en `implementando`, se encola su relanzamiento.
 * Orca sin responder lanza y no toca nada: el runner lo reintenta en la siguiente pasada.
 */
export async function recoverDeadRuns(ctx: WorkerContext): Promise<number> {
  const {db, orca} = ctx;
  let dead = 0;
  for (const run of filtered<Run>(db, 'runs').filter(r => r.state === 'running' && r.sessionRef && workers.includes(r.provider))) {
    if (run.metadata.terminalLost) continue; // ya se está retomando su sesión
    if (await orca.terminalAlive(run.sessionRef!)) continue;
    // menos vueltas: un Claude con conversación conocida se retoma una vez en la misma run (`--resume`) antes de darla por fallida
    if (resumable(ctx, run)) {
      transaction(db, () => {
        updateRun(db, run.id, {terminalLost: true, pollGeneration: (run.metadata.pollGeneration ?? 0) + 1});
        enqueue(db, 'worker.recover', {taskId: run.taskId, runId: run.id, resume: true}, `worker.recover:${run.id}`);
      });
      dead++;
      continue;
    }
    transaction(db, () => {
      finishRun(db, run.id, 'failed', staleCause);
      updateRun(db, run.id, {phase: 'finished', waiting: false, terminalClosed: true, pollGeneration: (run.metadata.pollGeneration ?? 0) + 1});
      if (run.role !== 'revisor' && run.metadata.worktreeId && getTask(db, run.taskId)?.state === 'implementando')
        enqueue(db, 'worker.recover', {taskId: run.taskId, runId: run.id}, `worker.recover:${run.id}`);
    });
    dead++;
  }
  return dead;
}

/** La conversación de Claude de esa run: la que fijó al lanzarse (`--session-id`) o la más reciente de su árbol. */
function sessionOf(db: WorkerContext['db'], run: Run): string | undefined {
  if (run.provider !== 'claude') return undefined;
  if (run.metadata.sessionId) return run.metadata.sessionId;
  try { return claudeSession(runTree(db, run).path); } catch { return undefined; }
}
const resumable = (ctx: WorkerContext, run: Run) => run.role !== 'revisor' && !!run.metadata.worktreeId && !run.metadata.sessionResumed
  && !!ctx.orca.terminalCreate && getTask(ctx.db, run.taskId)?.state === 'implementando' && !!sessionOf(ctx.db, run);
export const resumeLine = 'Tu terminal anterior se cerró (reinicio o caída). Sigue donde ibas; al acabar, NOMOS_DONE como siempre.';

/** Relanza en el mismo worktree con nota de continuación, como el relevo del hito 19; respeta cupos, reservas y la RAM.
 *  Menos vueltas: con `resume`, antes retoma la misma conversación en la misma run; si no se puede, la run falla y se relanza. */
export const workerRecover: Handler = async (cmd, ctx) => {
  const {db, orca, git} = ctx, payload = cmd.payload as {runId: string; resume?: boolean};
  let old = requireRun(db, payload.runId);
  const task = requireTask(db, old.taskId);
  if (payload.resume && old.state === 'running' && old.metadata.terminalLost) {
    // la misma run sigue: ya ocupa su plaza y sus reservas, no pasa otra vez por la admisión
    const others = filtered<Run>(db, 'runs', {taskId: task.id}).some(r => r.state === 'running' && r.id !== old.id);
    const session = sessionOf(db, old);
    try {
      if (task.state !== 'implementando' || others || !session || !orca.terminalCreate) throw new Error('no se puede retomar');
      const tree = runTree(db, old);
      const handle = await orca.terminalCreate(tree.path, `nomos-${task.id.slice(0, 8)}`,
        `${launchCommand('claude', old.metadata.model)} --resume ${session} "${resumeLine}"`);
      transaction(db, () => {
        const run = updateRun(db, old.id, {terminalLost: undefined, sessionResumed: true, cursor: undefined, screenFingerprint: undefined,
          markerBuffer: '', markerFence: '', waiting: false, pollGeneration: (old.metadata.pollGeneration ?? 0) + 1}, {sessionRef: handle});
        acquire(db, run.id, task.id, task.leases);
        setTaskWait(db, task.id, null);
        appendEvent(db, 'worker.session_resumed', null, {taskId: task.id, runId: run.id, previous: old.sessionRef, terminal: handle, session});
        queuePoll(db, run);
      });
      return {runId: old.id, resumed: true};
    } catch (error) {
      // no se pudo: como antes, la run falla con la causa y la tarea se relanza en el mismo árbol
      transaction(db, () => {
        finishRun(db, old.id, 'failed', staleCause);
        updateRun(db, old.id, {phase: 'finished', waiting: false, terminalClosed: true, terminalLost: undefined, sessionResumed: true,
          pollGeneration: (old.metadata.pollGeneration ?? 0) + 1});
        appendEvent(db, 'worker.resume_failed', null, {taskId: task.id, runId: old.id, reason: (error instanceof Error ? error.message : String(error)).split('\n')[0]});
      });
      old = requireRun(db, old.id);
    }
  }
  if (task.state !== 'implementando' || filtered<Run>(db, 'runs', {taskId: task.id}).some(r => r.state === 'running')) return {skipped: true};
  const waiting = schedulingBlocked(ctx, task, old.provider as WorkerProvider, cmd.id)
    ?? (isHeavy(task) ? machineReason(db, readConfig(ctx.dataDir), ctx.probe ?? probeMachine, task.id, {slots: true}) : null);
  if (waiting) { setTaskWait(db, task.id, waiting); return {deferred: true, reason: waiting}; }
  const tree = runTree(db, old), head = await git.head(tree.path);
  const subject = (await git.log(tree.path, tree.baseCommit).catch(() => [])).find(c => c.sha === head)?.subject ?? '';
  continuationBrief(tree.path, old, head, subject, '## Continuación tras un reinicio',
    'El PC se reinició mientras otro worker hacía esta tarea en este mismo árbol; su terminal ya no existe.');
  const model = old.metadata.model, sessionId = old.provider === 'claude' ? randomUUID() : undefined;
  const title = `nomos-${task.id.slice(0, 8)}`, command = launchCommand(old.provider, model, title, sessionId);
  if (!orca.terminalCreate) throw new Error('orca: no puede abrir un terminal nuevo para continuar');
  const handle = await orca.terminalCreate(tree.path, title, old.provider === 'opencode' ? command : `${command} "${briefLine}"`);
  const fresh = transaction(db, () => {
    const max = maxWorkerMinutes(readConfig(ctx.dataDir));
    const next = startRun(db, {taskId: task.id, role: old.role, provider: old.provider, sessionRef: handle, attempt: old.attempt, skills: old.skills,
      model: old.model, metadata: {worktreeId: tree.id, recoveredFrom: old.id, phase: 'running', pollGeneration: 0,
        correctionCount: old.metadata.correctionCount ?? 0, deadlineAt: new Date(Date.now() + max * 60_000).toISOString(), ...(model ? {model} : {}), ...(sessionId ? {sessionId} : {})}});
    acquire(db, next.id, task.id, task.leases);
    setTaskWait(db, task.id, null);
    appendEvent(db, 'run.recovered', null, {taskId: task.id, oldRun: old.id, newRun: next.id});
    queuePoll(db, next);
    return next;
  });
  return {runId: fresh.id};
};
