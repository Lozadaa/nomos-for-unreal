import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './worker-fixture.ts';
import { reviewFixture } from './review-fixture.ts';
import { getTask } from '../../service/src/repo/tasks.ts';
import { listEvents } from '../../service/src/store.ts';

// Hito 22: el renombrado salió sin J1.5 ni J2.1 porque su worktree nació de una base vieja.
test('el worktree de un worker nuevo nace de la punta de main aunque Orca lo cree desde una base vieja', async t => {
  const f = fixture(t);
  const old = f.git('rev-parse', 'HEAD').trim();
  writeFileSync(join(f.projectDir, 'j15.txt'), 'J1.5\n'); f.git('add', 'j15.txt'); f.git('commit', '-m', 'J1.5 integrada');
  const tip = f.git('rev-parse', 'HEAD').trim();
  writeFileSync(f.file, JSON.stringify({...f.state(), createBase: old}));
  await f.start();
  const tree = f.tree();
  assert.equal(tree.baseCommit, tip);
  assert.equal(f.git('-C', tree.path, 'rev-parse', 'HEAD').trim(), tip);
  const rebased = listEvents(f.db, 0).filter(e => e.type === 'worktree.rebased').map(e => e.payload);
  assert.deepEqual(rebased, [{taskId: f.task.id, from: old, to: tip}]);
});

// menos vueltas: 207 `review.needs_main` en Elsefall solo para fusionar main; ahora lo fusiona el servicio y la revisión sigue
test('con la rama detrás de main sin conflicto, el servicio fusiona main en la rama y la revisión arranca', async t => {
  const f = await reviewFixture(t);
  writeFileSync(join(f.projectDir, 'j21.txt'), 'J2.1\n'); f.git('add', 'j21.txt'); f.git('commit', '-m', 'J2.1 integrada');
  const tip = f.git('rev-parse', 'HEAD').trim();
  const result = await f.startReview() as any;
  assert.notEqual(result.needsMain, true);
  assert.ok(f.reviewer(), 'arranca el revisor');
  const tree = f.implementerTree.path;
  f.git('-C', tree, 'merge-base', '--is-ancestor', tip, 'HEAD');
  assert.equal(f.db.prepare("select count(*) n from commands where type='worker.send'").get()!.n, 0, 'nada vuelve al worker');
  assert.deepEqual(listEvents(f.db, 0).filter(e => e.type === 'review.needs_main'), []);
  assert.equal(listEvents(f.db, 0).filter(e => e.type === 'review.main_merged').length, 1);
});

test('con conflicto de código al fusionar main, la tarea vuelve al worker con la lista y la rama queda como estaba', async t => {
  const f = await reviewFixture(t);
  const tree = f.implementerTree.path;
  writeFileSync(join(tree, 'base.txt'), 'de la tarea\n'); f.git('-C', tree, 'commit', '-qam', 'Tarea cambia base');
  const before = f.git('-C', tree, 'rev-parse', 'HEAD').trim();
  writeFileSync(join(f.projectDir, 'base.txt'), 'de main\n'); f.git('commit', '-qam', 'Main cambia base');
  const result = await f.startReview() as any;
  assert.equal(result.needsMain, true);
  assert.equal(f.reviewer(), undefined, 'ningún revisor');
  const send = f.db.prepare("select payload from commands where type='worker.send'").all().map(r => JSON.parse(r.payload as string));
  assert.equal(send.length, 1); assert.equal(send[0].runId, f.implementer.id);
  assert.match(send[0].text, /Chocan: base\.txt/);
  assert.equal(getTask(f.db, f.task.id)!.state, 'implementando');
  assert.equal(f.git('-C', tree, 'rev-parse', 'HEAD').trim(), before, 'la fusión se abortó entera');
  assert.equal(f.git('-C', tree, 'status', '--porcelain', '--untracked-files=no').trim(), '');
  assert.deepEqual(listEvents(f.db, 0).filter(e => e.type === 'review.needs_main').map(e => (e.payload as any).conflicts), [['base.txt']]);
});
