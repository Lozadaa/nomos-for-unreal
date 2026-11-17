import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../service/src/db.ts';
import { migratePlannedMinutes } from '../../service/src/migrations.ts';
import { createTask, requireTask } from '../../service/src/repo/tasks.ts';
import { startRun } from '../../service/src/repo/runs.ts';
import { enqueue } from '../../service/src/commands.ts';
import { ahora, motivo } from '../../service/src/ahora.ts';
import { appendEvent } from '../../service/src/store.ts';
import { myCard, teamCli } from '../../service/src/team.ts';
import { fixture } from './route-fixture.ts';
import { removeDir } from '../remove-dir.ts';

test('panel PO: la migración añade planned_minutes sin perder filas', () => {
  const db = openDb(':memory:');
  try {
    const t = createTask(db, {title: 'Antes de la columna', area: 'qa', priority: 2});
    db.exec('alter table tasks drop column planned_minutes');
    migratePlannedMinutes(db);
    migratePlannedMinutes(db); // dos veces no rompe
    assert.ok(db.prepare('pragma table_info(tasks)').all().some(r => r.name === 'planned_minutes'));
    const row = requireTask(db, t.id);
    assert.equal(row.title, 'Antes de la columna'); assert.equal(row.priority, 2); assert.equal(row.plannedMinutes, null);
  } finally { db.close(); }
});

test('panel PO: POST /tasks guarda plannedMinutes; la lista y el detalle traen plannedMinutes, startedAt y ahora', async () => {
  const f = await fixture(true);
  try {
    const created = await (await f.request('/tasks', {title: 'Botín en cofres', area: 'gameplay', spec: '', acceptance: [], plannedMinutes: 45})).json() as any;
    assert.equal(created.plannedMinutes, 45);
    for (const plannedMinutes of [0, -5, 1.5, '45']) assert.equal((await f.request('/tasks', {title: 'x', area: 'qa', spec: '', acceptance: [], plannedMinutes})).status, 400);
    const sin = await (await f.request('/tasks', {title: 'Sin previsión', area: 'qa', spec: '', acceptance: []})).json() as any;
    assert.equal(sin.plannedMinutes, null);

    f.db.prepare("update tasks set state='probando' where id=?").run(created.id);
    const run = startRun(f.db, {taskId: created.id, role: 'implementacion', provider: 'claude'});
    startRun(f.db, {taskId: created.id, role: 'revisor', provider: 'codex'});
    enqueue(f.db, 'checks.run', {taskId: created.id, runId: run.id}, `checks:${created.id}`);
    const list = await (await f.request('/tasks')).json() as any[];
    const mine = list.find(t => t.id === created.id);
    assert.equal(mine.plannedMinutes, 45);
    assert.equal(mine.startedAt, run.startedAt, 'el comienzo es el del implementador, no el del revisor');
    assert.equal(mine.ahora, 'Compilando y comprobando');
    const other = list.find(t => t.id === sin.id);
    assert.equal(other.startedAt, null); assert.equal(other.ahora, 'Pendiente');
    const detail = await (await f.request(`/tasks/${created.id}`)).json() as any;
    assert.equal(detail.task.ahora, 'Compilando y comprobando'); assert.equal(detail.task.startedAt, run.startedAt);
  } finally { await f.close(); }
});

test('panel PO: ahora() dice qué hace la tarea en una frase de persona', () => {
  const casos: [Parameters<typeof ahora>[0], Parameters<typeof ahora>[1], string][] = [
    [{state: 'implementando'}, {type: 'worker.start', state: 'running'}, 'Implementando'],
    [{state: 'implementando'}, {type: 'worker.poll', state: 'done'}, 'Implementando'],
    [{state: 'probando'}, {type: 'checks.run', state: 'pending'}, 'Compilando y comprobando'],
    [{state: 'probando'}, {type: 'ui.cycle', state: 'running'}, 'Capturando la pantalla'],
    [{state: 'revisando'}, {type: 'review.start', state: 'pending'}, 'El revisor mira el trabajo'],
    [{state: 'revisando'}, {type: 'review.poll', state: 'running'}, 'El revisor mira el trabajo'],
    [{state: 'integrando'}, {type: 'integrate.run', state: 'running'}, 'Integrando en main'],
    [{state: 'integrando'}, {type: 'integrate.lfs', state: 'pending'}, 'Integrando en main'],
    [{state: 'cerrando'}, {type: 'finalize.run', state: 'running'}, 'Cerrando'],
    [{state: 'probando', waitReason: 'Esperando turno de Unreal'}, {type: 'checks.run', state: 'pending'}, 'Esperando turno de Unreal'],
    [{state: 'preparada'}, undefined, 'En cola'],
    [{state: 'preparada', waitReason: '  '}, undefined, 'En cola'],
    [{state: 'revisando'}, {type: 'checks.run', state: 'done'}, 'En revisión'],
    [{state: 'done'}, undefined, 'Hecha'],
    [{state: 'pendiente'}, {type: 'worker.start', state: 'running'}, 'Pendiente'],
  ];
  for (const [task, orden, frase] of casos) assert.equal(ahora(task, orden), frase, JSON.stringify([task, orden]));
});

test('panel PO: team init --github lo guarda y sale en la ficha del equipo y en GET /team', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nomos-po-equipo-')), dataDir = join(root, '.nomos');
  const log = console.log;
  try {
    execFileSync('git', ['init', '-q', root], {stdio: 'pipe'});
    mkdirSync(dataDir, {recursive: true});
    console.log = () => {};
    const open = (dir: string) => openDb(join(dir, 'nomos.db'));
    await assert.rejects(teamCli(['team', 'init', '--name', 'Richard', '--frente', 'interfaz', '--github', 'no vale', '--data', dataDir], open));
    await teamCli(['team', 'init', '--name', 'Richard', '--frente', 'interfaz', '--github', 'richard-l', '--data', dataDir], open);
    console.log = log;
    assert.equal(JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')).team.github, 'richard-l');
    const db = open(dataDir);
    try { assert.equal(myCard(db, dataDir).github, 'richard-l'); } finally { db.close(); }
  } finally { console.log = log; removeDir(root); }

  const f = await fixture();
  try {
    writeFileSync(join(f.dir, 'config.json'), JSON.stringify({team: {enabled: true, name: 'Ana', frente: 'arena', github: 'ana'}}));
    const team = await (await f.request('/team')).json() as any;
    assert.equal(team.me.name, 'Ana'); assert.equal(team.me.github, 'ana');
  } finally { await f.close(); }
});

test('panel PO: motivo() traduce cada atasco interno a una frase; lo desconocido, «Se quedó parada»', () => {
  assert.equal(motivo(null), null);
  assert.equal(motivo('orca: cli_error: git worktree add: Preparing worktree (new branch nomos/r116)'), 'No pudo preparar su copia de trabajo');
  assert.equal(motivo('orca: cli_error: Terminal proc:abc cerrado o desconocido'), 'Se cortó al caerse Nomos');
  assert.equal(motivo('Commits no recuperables en main'), 'Falta poner al día tu main para cerrarla');
  assert.equal(motivo('Máximo de tres correcciones alcanzado'), 'Llegó al tope de vueltas');
  assert.equal(motivo('archive_no_space'), 'Sin espacio en disco');
  assert.equal(motivo('ENOSPC: no space left on device'), 'Sin espacio en disco');
  assert.equal(motivo('Algo que nadie previó'), 'Se quedó parada');
});

test('panel PO: GET /tasks trae motivo de las atascadas y closedAt del cierre (no de updated_at)', async () => {
  const f = await fixture(true);
  try {
    const a = await (await f.request('/tasks', {title: 'Atascada', area: 'qa', spec: '', acceptance: []})).json() as any;
    const b = await (await f.request('/tasks', {title: 'Hecha', area: 'qa', spec: '', acceptance: []})).json() as any;
    f.db.prepare("update tasks set blocked_reason='orca: cli_error: git worktree add: Preparing worktree' where id=?").run(a.id);
    f.db.prepare("update tasks set state='done',updated_at=? where id=?").run(new Date().toISOString(), b.id);
    appendEvent(f.db, 'task.moved', null, {taskId: b.id, from: 'cerrando', state: 'done', reason: null});
    f.db.prepare("update events set created_at='2026-11-13T10:00:00.000Z' where type='task.moved'").run();
    const list = await (await f.request('/tasks')).json() as any[];
    const x = list.find(t => t.id === a.id), y = list.find(t => t.id === b.id);
    assert.equal(x.motivo, 'No pudo preparar su copia de trabajo'); assert.equal(x.closedAt, null);
    assert.equal(y.motivo, null); assert.equal(y.closedAt, '2026-11-13T10:00:00.000Z');
  } finally { await f.close(); }
});
