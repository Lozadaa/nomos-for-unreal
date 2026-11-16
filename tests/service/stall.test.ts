import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../service/src/db.ts';
import { enqueue } from '../../service/src/commands.ts';
import { createTask, moveTask, requireTask } from '../../service/src/repo/tasks.ts';
import { sweepStalls, stalledTasks } from '../../service/src/stall.ts';
import { doctor } from '../../service/src/doctor.ts';
import { removeDir } from '../remove-dir.ts';

// recorrido del hito 7: QA visual aprobado y la tarea quedó en «revisando» sin ningún comando ni run
test('atasco: estado activo sin comando pendiente ni run viva → doctor lo marca y se abre una sola Decisión', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-stall-'));
  const db = openDb(join(dir, 'nomos.db')); t.after(() => { db.close(); removeDir(dir); });
  const task = createTask(db, {title: 'HUD de vida', area: 'ui'});
  moveTask(db, task.id, 'revisando');
  const later = Date.now() + 11 * 60_000;
  assert.deepEqual(stalledTasks(db, Date.now()), [], 'recién movida no es atasco');
  assert.deepEqual(stalledTasks(db, later).map(s => [s.taskId, s.state]), [[task.id, 'revisando']]);

  const pending = enqueue(db, 'review.start', {taskId: task.id}, 'k1');
  assert.deepEqual(stalledTasks(db, later), [], 'con un paso encolado no es atasco');
  db.prepare("update commands set state='done' where id=?").run(pending.id);

  const row = (await doctor(dir, db, {orca: {isRunning: async () => true}}, later)).find(r => r.id === 'stalls')!;
  assert.equal(row.state, 'falla');
  assert.match(row.detail, /HUD de vida · revisando · 11 min/);

  assert.equal(await sweepStalls({db} as any, later), 1);
  assert.match(requireTask(db, task.id).blockedReason ?? '', /parada en «revisando»/);
  assert.equal(await sweepStalls({db} as any, later), 0, 'con la Decisión abierta ya no se repite');
});

test('implementando con la run del responsable caída (envío fallido) y sin comandos también es atasco', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-stall-'));
  const db = openDb(join(dir, 'nomos.db')); t.after(() => { db.close(); removeDir(dir); });
  const task = createTask(db, {title: 'HUD de vida', area: 'ui'});
  moveTask(db, task.id, 'implementando');
  assert.deepEqual(stalledTasks(db, Date.now() + 11 * 60_000).map(s => s.state), ['implementando']);
});

test('máquina: «Tarea parada en probando/cerrando» lanza su orden sola (comprobar, cerrar) y deja el evento; implementando sigue preguntando', async t => {
  const {startRun, finishRun} = await import('../../service/src/repo/runs.ts');
  const dir = mkdtempSync(join(tmpdir(), 'nomos-stall-'));
  const db = openDb(join(dir, 'nomos.db')); t.after(() => { db.close(); removeDir(dir); });
  const later = Date.now() + 11 * 60_000;
  const probando = createTask(db, {title: 'Comprobar', area: 'gameplay'});
  const run = startRun(db, {taskId: probando.id, provider: 'claude', role: 'implementacion'});
  finishRun(db, run.id, 'done', 'Terminado');
  moveTask(db, probando.id, 'probando');
  const cerrando = createTask(db, {title: 'Cerrar', area: 'gameplay'});
  moveTask(db, cerrando.id, 'cerrando');
  const implementando = createTask(db, {title: 'Implementar', area: 'gameplay'});
  moveTask(db, implementando.id, 'implementando');
  await sweepStalls({db} as any, later);
  const commands = db.prepare("select type, json_extract(payload,'$.taskId') task from commands").all().map(r => `${r.type}:${r.task}`);
  assert.ok(commands.includes(`checks.run:${probando.id}`), 'comprobar');
  assert.ok(commands.includes(`finalize.run:${cerrando.id}`), 'cerrar');
  const steps = db.prepare("select payload from events where type='stall.auto_step'").all().map(r => JSON.parse(r.payload as string));
  assert.deepEqual(steps.map(s => s.step).sort(), ['cerrar', 'comprobar']);
  assert.equal(requireTask(db, probando.id).decisionId, null);
  assert.match(requireTask(db, implementando.id).blockedReason ?? '', /parada en «implementando»/, 'sin texto de corrección no hay orden que lanzar');
});
