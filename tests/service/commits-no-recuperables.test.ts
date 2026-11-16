// Tarea 1 de «menos vueltas»: por qué fallaban los cierres con «Commits no recuperables en main».
// Ver docs/investigacion-commits-no-recuperables.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createFinalize } from '../../service/src/handlers/finalize.ts';
import { getTask } from '../../service/src/repo/tasks.ts';
import type { Command } from '../../service/src/model.ts';
import { teamFixture } from './team-fixture.ts';

type Clone = ReturnType<ReturnType<typeof teamFixture>['clone']>;
const finalize = (c: Clone, taskId: string, id = `fin-${taskId}`) => createFinalize()({id, type: 'finalize.run', payload: {taskId},
  idempotencyKey: id} as unknown as Command, {...c.ctx, orca: {async terminalClose() {}, async terminalAlive() { return false; },
  async worktreeRemove() {}}} as any) as Promise<Record<string, any>>;

test('en equipo, un archivo sin seguir en el checkout del usuario ya no deja main local atrás ni el cierre en «Commits no recuperables»', async () => {
  const t = teamFixture();
  try {
    const yo = t.clone('richard', 'gameplay');
    // el checkout del juego casi nunca está limpio: capturas, logs, .blend sin seguir…
    writeFileSync(join(yo.dir, 'captura-suelta.png'), 'png');
    const a = yo.task('vida', {'Source/Vida.cpp': 'int vida = 100;\n'});
    const result = await yo.integrate(a.task.id);
    assert.equal(result.integrated, true);
    const commit = yo.events('integration.completed')[0].commit as string;
    assert.equal(t.git(t.bare, 'rev-parse', 'refs/heads/master'), commit, 'origin recibe la integración');
    assert.equal(t.git(yo.dir, 'rev-parse', 'refs/heads/master'), commit, 'main local avanza: lo sin seguir no lo impide');
    const closed = await finalize(yo, a.task.id);
    assert.notEqual(closed.reason, 'Commits no recuperables en master');
    assert.equal(getTask(yo.db, a.task.id)!.state, 'done');
  } finally { t.close(); }
});

test('en equipo, con cambios del usuario en un archivo que la integración también trae, main local no se toca', async () => {
  const t = teamFixture();
  try {
    const yo = t.clone('richard', 'gameplay');
    writeFileSync(join(yo.dir, 'notas.txt'), 'mío sin commitear\n');
    const a = yo.task('notas', {'notas.txt': 'de la tarea\n'});
    assert.equal((await yo.integrate(a.task.id)).integrated, true);
    const commit = yo.events('integration.completed')[0].commit as string;
    assert.notEqual(t.git(yo.dir, 'rev-parse', 'refs/heads/master'), commit, 'no se pisa lo del usuario');
    assert.equal(t.git(yo.dir, 'show', ':notas.txt').trim(), 'uno');
    assert.equal(yo.events('integration.local_behind').length, 1, 'queda dicho que main local se quedó atrás');
  } finally { t.close(); }
});
