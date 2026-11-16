// Menos vueltas, tarea 3: un worker que termina, entrega; los mensajes no se pierden; el plazo pide «entrega ya».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { openDb } from '../../service/src/db.ts';
import { createTask, getTask } from '../../service/src/repo/tasks.ts';
import { finishRun, startRun } from '../../service/src/repo/runs.ts';
import { insert, read } from '../../service/src/repo/rows.ts';
import { recordTestRun } from '../../service/src/repo/artifacts.ts';
import { listDecisions, resolveDecision } from '../../service/src/repo/decisions.ts';
import { enqueue } from '../../service/src/commands.ts';
import { listEvents } from '../../service/src/store.ts';
import { entregaImplicita } from '../../service/src/handlers/worker-deliver.ts';
import { workerPoll } from '../../service/src/handlers/worker-poll.ts';
import { workerSend } from '../../service/src/handlers/worker-send.ts';
import { deliverNowText, sweepDeadlines, sweepStalls } from '../../service/src/stall.ts';
import { taskMinutes } from '../../service/src/config.ts';
import type { Run } from '../../service/src/model.ts';
import type { WorkerContext } from '../../service/src/runner.ts';
import { removeDir } from '../remove-dir.ts';

/** Repo real con el worktree de una tarea en implementando y su run `claude -p` en marcha. */
function arbol() {
  const root = mkdtempSync(join(tmpdir(), 'nomos-entrega-')), dir = join(root, 'Juego'), path = join(root, 'arbol');
  mkdirSync(join(dir, '.nomos'), {recursive: true});
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], {encoding: 'utf8', windowsHide: true, stdio: 'pipe'}).trim();
  git(root, 'init', '-q', '-b', 'master', dir); git(dir, 'config', 'user.name', 'Nomos test'); git(dir, 'config', 'user.email', 't@example.invalid');
  git(dir, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(dir, '.gitignore'), '.nomos/\n'); writeFileSync(join(dir, 'notas.txt'), 'uno\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'Base');
  git(dir, 'worktree', 'add', '-q', '-b', 'nomos/brasa', path);
  const base = git(path, 'rev-parse', 'HEAD');
  const db = openDb(':memory:');
  const task = createTask(db, {title: 'Brasa', area: 'gameplay', state: 'implementando', spec: 'Lanzarse', acceptance: ['Se lanza']});
  const tree = insert<{id: string}>(db, 'worktrees', {taskId: task.id, path, branch: 'nomos/brasa', baseCommit: base, state: 'active', closedReason: null});
  db.prepare('update tasks set worktree_id=? where id=?').run(tree.id, task.id);
  const run = startRun(db, {taskId: task.id, role: 'implementacion', provider: 'claude', sessionRef: 'proc:uno',
    metadata: {worktreeId: tree.id, sessionId: 's1', phase: 'running'}});
  const commit = (file: string, text: string, msg: string) => { mkdirSync(join(path, file, '..'), {recursive: true});
    writeFileSync(join(path, file), text); git(path, 'add', '.'); git(path, 'commit', '-qm', msg); return git(path, 'rev-parse', 'HEAD'); };
  const page = {text: '', cursor: '0'}, sent: string[] = [];
  const orca = {terminalRead: async () => ({...page, source: 'stream'}), terminalIsIdle: async () => true,
    terminalSend: async (_h: string, line: string) => { sent.push(line); }, terminalClose: async () => {}};
  const ctx = {db, orca, dataDir: join(dir, '.nomos'), projectDir: dir, git: {head: async () => git(path, 'rev-parse', 'HEAD'), log: async () => []},
    probe: () => ({freeGb: 16, editors: 0, tools: 0})} as unknown as WorkerContext;
  const poll = () => workerPoll({id: 'p', type: 'worker.poll', payload: {runId: run.id,
    generation: read<Run>(db, 'runs', run.id)!.metadata.pollGeneration ?? 0}} as any, ctx);
  const ends = (text: string) => { page.text = text; page.cursor = String(Number(page.cursor) + text.length); };
  const sends = () => (db.prepare(`select payload from commands where type='worker.send'`).all() as {payload: string}[]).map(r => JSON.parse(r.payload));
  const events = (type: string) => listEvents(db, 0).filter(e => e.type === type).map(e => e.payload as Record<string, any>);
  return {root, dir, path, git, db, ctx, task, run, commit, poll, ends, sends, sent, events, current: () => read<Run>(db, 'runs', run.id)!,
    close() { db.close(); removeDir(root); }};
}

test('entregaImplicita: nunca sin commits nuevos ni con el árbol sucio; con Source/ exige la compilación en verde de ese commit', () => {
  const f = arbol();
  try {
    assert.deepEqual(entregaImplicita(f.db, f.run.id), {entrega: false, motivo: 'sin commits nuevos'});
    f.commit('docs/hecho/brasa.md', 'hecho\n', 'Brasa lista');
    writeFileSync(join(f.path, 'suelto.txt'), 'x\n');
    assert.match(entregaImplicita(f.db, f.run.id).motivo, /^cambios sin commitear: suelto\.txt/);
    f.git(f.path, 'add', '.'); f.git(f.path, 'commit', '-qm', 'Lo suelto también');
    assert.deepEqual(entregaImplicita(f.db, f.run.id), {entrega: true, motivo: 'commits nuevos y árbol limpio',
      commit: f.git(f.path, 'rev-parse', 'HEAD'), asunto: 'Lo suelto también'});
    const head = f.commit('Source/Brasa.cpp', 'int brasa;\n', 'Brasa en C++');
    assert.equal(entregaImplicita(f.db, f.run.id).entrega, false, 'toca Source/ sin compilar');
    recordTestRun(f.db, {taskId: f.task.id, runId: f.run.id, checkId: 'cpp', result: 'passed', commit: 'otro'});
    assert.equal(entregaImplicita(f.db, f.run.id).entrega, false, 'compiló otro commit');
    recordTestRun(f.db, {taskId: f.task.id, runId: f.run.id, checkId: 'cpp', result: 'passed', commit: head});
    assert.equal(entregaImplicita(f.db, f.run.id).entrega, true);
    f.db.prepare("update runs set metadata=json_set(metadata,'$.correctionHead',?) where id=?").run(head, f.run.id);
    assert.deepEqual(entregaImplicita(f.db, f.run.id), {entrega: false, motivo: 'sin commits tras la corrección'});
  } finally { f.close(); }
});

test('el turno acaba sin NOMOS_DONE pero con commits y árbol limpio: entregado sin marcador y la tarea pasa a revisión', async () => {
  const f = arbol();
  try {
    f.commit('docs/hecho/brasa.md', 'hecho\n', 'La brasa ya se lanza');
    f.ends('He terminado la brasa.');
    await f.poll();
    assert.equal(f.current().state, 'done');
    assert.equal(f.current().summary, 'Entregado sin marcador: La brasa ya se lanza');
    assert.equal(getTask(f.db, f.task.id)!.state, 'revisando');
    assert.equal(f.events('worker.implicit_done').length, 1);
    assert.deepEqual(f.sends(), [], 'nada que reenviar');
  } finally { f.close(); }
});

test('sin commits nuevos: una vez «te falta entregar» sin contar turno perdido; después, el aviso de siempre', async () => {
  const f = arbol();
  try {
    f.ends('Pensando.'); await f.poll();
    assert.deepEqual(f.sends().map(s => s.text), ['Te falta entregar: escribe NOMOS_DONE o di qué te bloquea (NOMOS_ASK).']);
    assert.equal(f.current().metadata.nudges ?? 0, 0);
    assert.equal(f.current().state, 'running');
    f.ends('Sigo.'); await f.poll();
    assert.equal(f.current().metadata.nudges, 1);
  } finally { f.close(); }
});

test('worker.send a una run fallida: espera en cola mientras se retoma y va a la run que la sucede', async () => {
  const f = arbol();
  try {
    finishRun(f.db, f.run.id, 'failed', 'terminal_handle_stale');
    enqueue(f.db, 'worker.recover', {taskId: f.task.id, runId: f.run.id}, `worker.recover:${f.run.id}`);
    const send = (id: string) => workerSend({id, type: 'worker.send', payload: {runId: f.run.id, text: 'Recuerda el sonido'}} as any, f.ctx);
    const first = await send('0b1c2d3e-0000-4000-8000-000000000001');
    assert.equal((first as any).deferred, true, 'en cola, no invalid_worker_state');
    f.db.prepare("update commands set state='done' where type='worker.recover'").run();
    const next = startRun(f.db, {taskId: f.task.id, role: 'implementacion', provider: 'claude', sessionRef: 'proc:dos',
      metadata: {worktreeId: f.current().metadata.worktreeId, recoveredFrom: f.run.id, phase: 'running'}});
    await send('0b1c2d3e-0000-4000-8000-000000000002');
    assert.equal(f.sent.length, 1, 'entregado al terminal del sucesor');
    assert.deepEqual(f.events('worker.message_sent').map(e => e.runId), [next.id]);
  } finally { f.close(); }
});

test('worker.send a una run cancelada sin sucesor ni relanzamiento sigue siendo invalid_worker_state', async () => {
  const f = arbol();
  try {
    finishRun(f.db, f.run.id, 'cancelled', 'Seguimiento detenido');
    await assert.rejects(workerSend({id: '0b1c2d3e-0000-4000-8000-000000000003', type: 'worker.send', payload: {runId: f.run.id, text: 'Otra'}} as any, f.ctx),
      /invalid_worker_state/);
  } finally { f.close(); }
});

test('plazo: a los minutos previstos, una sola vez «entrega ya»; al doble, Decisión con «Aceptar lo que hay» primero, que da por entregado lo commiteado', async () => {
  const f = arbol();
  try {
    assert.equal(taskMinutes({}), 90); assert.equal(taskMinutes({limits: {taskMinutes: 30}} as any), 30); assert.equal(taskMinutes({}, 45), 45);
    const start = Date.parse(f.run.startedAt);
    sweepDeadlines(f.ctx, start + 89 * 60_000);
    assert.deepEqual(f.sends(), []);
    sweepDeadlines(f.ctx, start + 91 * 60_000); sweepDeadlines(f.ctx, start + 95 * 60_000);
    assert.deepEqual(f.sends().map(s => [s.text, s.cierre]), [[deliverNowText, true]], 'una sola vez');
    assert.deepEqual(listDecisions(f.db, 'open'), []);
    sweepDeadlines(f.ctx, start + 181 * 60_000); sweepDeadlines(f.ctx, start + 185 * 60_000);
    const [decision] = listDecisions(f.db, 'open');
    assert.equal(listDecisions(f.db, 'open').length, 1);
    assert.deepEqual(decision.options.map(o => o.label), ['Aceptar lo que hay', 'Dejarle seguir']);
    f.commit('docs/hecho/brasa.md', 'a medias\n', 'Brasa a medias');
    resolveDecision(f.db, decision.id, 'aceptar_lo_que_hay', 'director');
    await sweepStalls(f.ctx, start + 186 * 60_000);
    assert.equal(f.current().state, 'done');
    assert.equal(f.current().summary, 'Entregado sin marcador: Brasa a medias');
    assert.equal(getTask(f.db, f.task.id)!.state, 'revisando');
  } finally { f.close(); }
});
