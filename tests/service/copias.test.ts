import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gameRepo } from './integration-fixture.ts';
import { espacioLibreGb, recortarCopia, retirarCopia } from '../../service/src/retention.ts';
import { openDb } from '../../service/src/db.ts';
import { createTask } from '../../service/src/repo/tasks.ts';
import { insert, read } from '../../service/src/repo/rows.ts';
import { finishRun, startRun } from '../../service/src/repo/runs.ts';
import { retirarRevision } from '../../service/src/handlers/review-finish.ts';
import { recortarAlRevisar } from '../../service/src/handlers/worker-poll.ts';
import { listEvents } from '../../service/src/store.ts';
import type { Worktree } from '../../service/src/model.ts';
import type { WorkerContext } from '../../service/src/runner.ts';

/** Repo con espacios en la ruta (como `Unreal Projects`) y una copia `nomos/<name>`. */
function copia(name: string) {
  const repo = gameRepo(), path = join(repo.root, 'Mis Copias', name);
  mkdirSync(join(repo.root, 'Mis Copias'), {recursive: true});
  repo.git(repo.dir, 'worktree', 'add', '-q', '-b', `nomos/${name}`, path);
  return {repo, path, listed: () => repo.git(repo.dir, 'worktree', 'list').includes(name)};
}

test('retirarCopia: limpia se va (rama intacta); con cambios se queda; ya borrada solo poda; ruta con espacios', () => {
  const c = copia('limpia');
  try {
    // lo que genera Unreal sin ignorar no cuenta como trabajo
    mkdirSync(join(c.path, 'Binaries'), {recursive: true}); writeFileSync(join(c.path, 'Binaries', 'Juego.dll'), 'x');
    assert.deepEqual(retirarCopia(c.repo.dir, c.path), {retirada: true});
    assert.equal(existsSync(c.path), false); assert.equal(c.listed(), false);
    assert.match(c.repo.git(c.repo.dir, 'branch', '--list', 'nomos/limpia'), /nomos\/limpia/);
    assert.deepEqual(retirarCopia(c.repo.dir, c.path), {retirada: false, motivo: 'no existe'});
  } finally { c.repo.close(); }
  const d = copia('sucia');
  try {
    writeFileSync(join(d.path, 'trabajo.txt'), 'sin commit');
    assert.deepEqual(retirarCopia(d.repo.dir, d.path), {retirada: false, motivo: 'cambios sin registrar'});
    assert.ok(existsSync(join(d.path, 'trabajo.txt')), 'nunca borra trabajo');
    writeFileSync(join(d.path, 'notas.txt'), 'cambiado');
    assert.equal(retirarCopia(d.repo.dir, d.path).retirada, false);
  } finally { d.repo.close(); }
});

test('recortarCopia borra Intermediate y Binaries y nada más; espacioLibreGb mide o da null', async () => {
  const c = copia('recorte');
  try {
    for (const dir of ['Intermediate', 'Binaries', 'Saved', 'Content']) { mkdirSync(join(c.path, dir), {recursive: true}); writeFileSync(join(c.path, dir, 'f'), 'x'); }
    await recortarCopia(c.path);
    assert.deepEqual(['Intermediate', 'Binaries', 'Saved', 'Content'].map(d => existsSync(join(c.path, d))), [false, false, true, true]);
    assert.ok(espacioLibreGb(c.path)! > 0);
    assert.equal(espacioLibreGb(join(c.path, 'no', 'existe')), null);
  } finally { c.repo.close(); }
});

function revision(opts: {dirty?: boolean} = {}) {
  const c = copia('vida-review-1234'), db = openDb(':memory:'), closed: string[] = [];
  const task = createTask(db, {title: 'Vida', area: 'ui', state: 'revisando'});
  const own = insert<Worktree>(db, 'worktrees', {taskId: task.id, path: join(c.repo.root, 'propia'), branch: 'nomos/vida', baseCommit: '', state: 'active', closedReason: null});
  const tree = insert<Worktree>(db, 'worktrees', {taskId: task.id, path: c.path, branch: 'nomos/vida-review-1234', baseCommit: '', state: 'active', closedReason: null});
  const impl = finishRun(db, startRun(db, {taskId: task.id, role: 'implementacion', provider: 'claude', metadata: {worktreeId: own.id}}).id, 'done', 'ok');
  const rev = finishRun(db, startRun(db, {taskId: task.id, role: 'revisor', provider: 'claude', sessionRef: 'term_rev', metadata: {worktreeId: tree.id}}).id, 'done', 'Aprobado');
  if (opts.dirty) writeFileSync(join(c.path, 'apunte.txt'), 'x');
  const ctx = {db, projectDir: c.repo.dir, dataDir: join(c.repo.dir, '.nomos'), orca: {terminalClose: async (h: string) => { closed.push(h); }}} as unknown as WorkerContext;
  return {c, db, ctx, impl, rev, own, tree, closed, close() { db.close(); c.repo.close(); }};
}

test('al terminar una revisión se cierra el terminal del revisor y su copia se retira; la del responsable no', async () => {
  const r = revision();
  try {
    await retirarRevision(r.ctx, r.rev.id, r.impl.id);
    assert.deepEqual(r.closed, ['term_rev']);
    assert.equal(r.c.listed(), false);
    assert.deepEqual([read<Worktree>(r.db, 'worktrees', r.tree.id)!.state, read<Worktree>(r.db, 'worktrees', r.own.id)!.state], ['closed', 'active']);
    // la del responsable nunca, aunque llegue como copia del revisor
    await retirarRevision(r.ctx, r.impl.id, r.impl.id);
    assert.equal(read<Worktree>(r.db, 'worktrees', r.own.id)!.state, 'active');
  } finally { r.close(); }
});

test('una copia de revisión con cambios sin registrar se queda y se avisa con worktree.kept', async () => {
  const r = revision({dirty: true});
  try {
    await retirarRevision(r.ctx, r.rev.id, r.impl.id);
    assert.equal(r.c.listed(), true);
    assert.equal(read<Worktree>(r.db, 'worktrees', r.tree.id)!.state, 'active');
    assert.deepEqual(listEvents(r.db, 0).filter(e => e.type === 'worktree.kept').map(e => (e.payload as {motivo: string}).motivo), ['cambios sin registrar']);
  } finally { r.close(); }
});

test('disk.trimOnReview: al pasar a revisión se recorta la copia del responsable; con false, no', async () => {
  const r = revision();
  try {
    const own = read<Worktree>(r.db, 'worktrees', r.own.id)!;
    mkdirSync(join(own.path, 'Intermediate'), {recursive: true}); mkdirSync(join(own.path, 'Content'), {recursive: true});
    mkdirSync(r.ctx.dataDir, {recursive: true});
    writeFileSync(join(r.ctx.dataDir, 'config.json'), JSON.stringify({disk: {trimOnReview: false}}));
    await recortarAlRevisar(r.ctx, r.impl);
    assert.equal(existsSync(join(own.path, 'Intermediate')), true);
    writeFileSync(join(r.ctx.dataDir, 'config.json'), '{}');
    await recortarAlRevisar(r.ctx, r.impl);
    assert.deepEqual([existsSync(join(own.path, 'Intermediate')), existsSync(join(own.path, 'Content'))], [false, true]);
  } finally { r.close(); }
});
