import type { DatabaseSync } from 'node:sqlite';
import type { Handler } from '../runner.ts';
import type { Command, Run, Worktree } from '../model.ts';
import { filtered, read } from '../repo/rows.ts';
import { moveTask, requireTask } from '../repo/tasks.ts';
import { finishRun } from '../repo/runs.ts';
import { updateRun } from '../repo/worker.ts';
import { enqueue } from '../commands.ts';
import { appendEvent } from '../store.ts';
import { checkGate } from '../checks/gate.ts';
import { commandRun } from '../handlers/asset-run.ts';
import { requestIntegration } from '../routes/task-closing.ts';
import { fusionarMain, targetBranch } from './workspace.ts';

/** Órdenes que, vivas, tocan la rama o la copia de integración de la tarea: con una en marcha no se integra a mano. */
const vivas = ['integrate.run', 'integrate.lfs', 'checks.run', 'ui.cycle', 'finalize.run', 'review.start', 'worker.send', 'integrate.manual'];
const workers = ['claude', 'codex', 'opencode'];

/**
 * Menos vueltas: por qué no se puede integrar a mano ahora, o null. Un run `running` de la tarea (worker, revisor o
 * comprobación) o una orden viva que la toca: se dice cuál. `except`: la propia orden de integrar a mano.
 */
export function integrarAManoBloqueo(db: DatabaseSync, taskId: string, except?: string): string | null {
  const task = requireTask(db, taskId);
  if (task.state === 'done') return 'La tarea ya está terminada';
  if (!task.worktreeId) return 'La tarea no tiene worktree que integrar';
  const run = filtered<Run>(db, 'runs', {taskId}).find(r => r.state === 'running' && (except === undefined || r.metadata.commandId !== except));
  if (run) return `Run vivo: ${run.id.slice(0, 8)} (${run.role}, ${run.provider})`;
  const runs = new Set(filtered<Run>(db, 'runs', {taskId}).map(r => r.id));
  const command = db.prepare(`select id,type,state,payload from commands where state in ('pending','running') and type in (${vivas.map(() => '?').join(',')})
    order by rowid`).all(...vivas).find(c => {
      const p = JSON.parse(c.payload as string) as {taskId?: string; runId?: string};
      return c.id !== except && (p.taskId === taskId || !!p.runId && runs.has(p.runId));
    });
  return command ? `Orden viva: ${command.type} ${String(command.id).slice(0, 8)} (${command.state})` : null;
}

/** `POST /tasks/:id/integrar-a-mano` → orden `integrate.manual`. Lanza `invalid_manual_integration: <motivo>` si no se puede. */
export function requestManualIntegration(db: DatabaseSync, taskId: string): {commandId: string; state: string} {
  const blocked = integrarAManoBloqueo(db, taskId);
  if (blocked) throw new Error(`invalid_manual_integration: ${blocked}`);
  const n = db.prepare("select count(*) n from commands where type='integrate.manual' and json_extract(payload,'$.taskId')=?").get(taskId)!.n;
  const command = enqueue(db, 'integrate.manual', {taskId}, `integrar-a-mano:${taskId}:${n}`);
  return {commandId: command.id, state: command.state};
}

/**
 * `nomos task integrar-a-mano <id>`: el camino oficial cuando la integración automática no salió, sin tocar la base a mano.
 * 1) fusiona main en la rama de la tarea (`fusionarMain`; ante conflicto, no toca nada y lo dice);
 * 2) compila con la comprobación existente (`checks.run` sobre el worktree de la tarea);
 * 3) da la revisión por buena y pide la integración de siempre (`integrate.run`), que publica en main y encola el cierre
 *    (`finalize.run`), que cierra terminales, reservas y worktrees y deja la tarea `done`.
 * Si el último run del responsable no terminó en `done` (falló o se canceló), se da por terminado con su commit actual:
 * el cierre lo exige, y queda registrado en `integration.manual`.
 */
export const integrateManual: Handler = async (command: Command, ctx) => {
  const payload = command.payload as {taskId?: unknown};
  if (typeof payload.taskId !== 'string') throw new Error('invalid_command_payload');
  const task = requireTask(ctx.db, payload.taskId);
  // al entrar por primera vez (al volver de esperar la compilación, la comprobación viva es la suya)
  const own = ctx.db.prepare(`select 1 from runs where json_extract(metadata,'$.commandId')=? and state='running'`).get(command.id);
  const blocked = own ? null : integrarAManoBloqueo(ctx.db, task.id, command.id);
  if (blocked) throw new Error(`invalid_manual_integration: ${blocked}`);
  const tree = read<Worktree>(ctx.db, 'worktrees', task.worktreeId!)!;
  let {run} = commandRun(ctx, command, {title: `Integrar a mano ${task.title}`, provider: 'nomos', role: 'integrador', taskId: task.id});
  const fail = (reason: string, extra: object = {}) => {
    appendEvent(ctx.db, 'integration.manual_failed', null, {taskId: task.id, runId: run.id, reason, ...extra});
    finishRun(ctx.db, run.id, 'failed', reason);
    return {integrated: false, reason, ...extra};
  };
  if (!run.metadata.manual) {
    const main = await targetBranch(ctx);
    const merged = await fusionarMain(tree.path, main);
    if (!merged.ok) return fail(merged.conflictos.length ? `Conflicto al fusionar ${main}: ${merged.conflictos.join(', ')}`
      : `No se pudo fusionar ${main}: cambios sin commitear en el worktree`, {conflicts: merged.conflictos});
    const implementer = filtered<Run>(ctx.db, 'runs', {taskId: task.id}).filter(r => r.role !== 'revisor' && workers.includes(r.provider)).at(-1);
    if (!implementer) return fail('La tarea no tiene run de responsable');
    const previous = implementer.state;
    if (previous !== 'done') {
      updateRun(ctx.db, implementer.id, {}, {state: 'running'});
      finishRun(ctx.db, implementer.id, 'done', `Integrada a mano (antes ${previous})`);
    }
    appendEvent(ctx.db, 'integration.manual', null, {taskId: task.id, runId: run.id, implementerRunId: implementer.id, previous,
      ...(merged.commit ? {mergedMain: merged.commit} : {})});
    run = updateRun(ctx.db, run.id, {manual: {implementerRunId: implementer.id, head: await ctx.git.head(tree.path)}});
  }
  const {implementerRunId, head} = run.metadata.manual as {implementerRunId: string; head: string};
  // compila: la comprobación de siempre sobre el worktree de la tarea, ya con main dentro
  const checks = read<Command>(ctx.db, 'commands', enqueue(ctx.db, 'checks.run', {taskId: task.id, runId: implementerRunId, dir: tree.path, recheck: true},
    `integrar-a-mano.checks:${run.id}:${head}`).id)!;
  if (checks.state === 'pending' || checks.state === 'running') return {deferred: true, reason: 'Integrar a mano: compilando'};
  const gate = checkGate(ctx.db, task.id);
  if (checks.state === 'failed' || !gate.ok) return fail(`No compila con ${await targetBranch(ctx)} dentro: ${gate.ok ? checks.error : gate.reason}`);
  ctx.db.prepare('update tasks set review_approved=1,blocked_reason=null,wait_reason=null,updated_at=? where id=?').run(new Date().toISOString(), task.id);
  const current = requireTask(ctx.db, task.id);
  if (current.state !== 'integrando') moveTask(ctx.db, task.id, 'integrando', 'Integrar a mano');
  const integration = requestIntegration(ctx.db, task.id);
  finishRun(ctx.db, run.id, 'done', 'Integración pedida a mano');
  return {integrationCommandId: integration.commandId};
};
