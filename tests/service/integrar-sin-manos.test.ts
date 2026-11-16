// Menos vueltas, tarea 2: la integración no necesita manos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { integrateRun } from '../../service/src/handlers/integrate.ts';
import { integrateManual, integrarAManoBloqueo, requestManualIntegration } from '../../service/src/integration/manual.ts';
import { fusionarMain, limpiarCopiaDeIntegracion } from '../../service/src/integration/workspace.ts';
import { filtered } from '../../service/src/repo/rows.ts';
import { getTask } from '../../service/src/repo/tasks.ts';
import { finishRun, startRun } from '../../service/src/repo/runs.ts';
import { recordTestRun } from '../../service/src/repo/artifacts.ts';
import { renderBrief } from '../../service/src/brief.ts';
import { enqueue } from '../../service/src/commands.ts';
import { listDecisions } from '../../service/src/repo/decisions.ts';
import type { Command, Run } from '../../service/src/model.ts';
import { integrationFixture } from './integration-fixture.ts';

type F = ReturnType<typeof integrationFixture>;
const integrate = (f: F, taskId: string, id = `int-${taskId}`) =>
  integrateRun(f.command('integrate.run', {taskId}, id), f.ctx) as Promise<Record<string, any>>;
const commands = (f: F, type: string) => filtered<Command>(f.db, 'commands', {type}).map(c => ({...c, payload: JSON.parse(c.payload as unknown as string)}));
/** La comprobación encolada terminó bien. */
function checksPassed(f: F, taskId: string) {
  const command = commands(f, 'checks.run').filter(c => c.payload.taskId === taskId).at(-1)!;
  f.db.prepare("update commands set state='done' where id=?").run(command.id);
  recordTestRun(f.db, {taskId, checkId: 'cpp', result: 'passed'});
}
/** Integra hasta terminar, dando por buena la recomprobación si la pide. */
async function integrateAll(f: F, taskId: string) {
  let result = await integrate(f, taskId);
  for (let i = 0; i < 3 && result.deferred && /Recomprobando/.test(result.reason); i++) { checksPassed(f, taskId); result = await integrate(f, taskId); }
  return result;
}
const ws = (f: F) => join(f.dataDir, 'integration', 'Juego');

test('la copia de integración con cambios locales y una fusión a medias se limpia antes de fusionar, y la integración termina', async () => {
  const f = integrationFixture();
  try {
    const a = f.addTask('uno', {'Source/Uno.cpp': 'int uno;\n'}), b = f.addTask('dos', {'Source/Dos.cpp': 'int dos;\n'});
    assert.equal((await integrate(f, a.task.id)).integrated, true);
    // lo que dejaría una recomprobación o una fusión cortada a medias
    writeFileSync(join(ws(f), 'notas.txt'), 'basura local\n'); writeFileSync(join(ws(f), 'suelto.txt'), 'x\n');
    const result = await integrateAll(f, b.task.id);
    assert.equal(result.integrated, true);
    assert.equal(f.repo.git(ws(f), 'status', '--porcelain'), '');
    assert.equal(f.repo.git(f.repo.dir, 'show', 'master:notas.txt'), 'uno\ndos\ntres', 'nada de la basura llega a master');
  } finally { f.close(); }
});

test('limpiarCopiaDeIntegracion solo actúa en la copia de integración: el worktree de una tarea y el checkout del juego lanzan', async () => {
  const f = integrationFixture();
  try {
    const a = f.addTask('limpia');
    writeFileSync(join(a.path, 'trabajo.txt'), 'sin commitear\n');
    assert.throws(() => limpiarCopiaDeIntegracion(a.path), /not_integration_copy/);
    assert.throws(() => limpiarCopiaDeIntegracion(f.repo.dir), /not_integration_copy/);
    assert.equal(readFileSync(join(a.path, 'trabajo.txt'), 'utf8'), 'sin commitear\n', 'el trabajo del worker sigue ahí');
  } finally { f.close(); }
});

test('docs/hecho.md en conflicto se une con las líneas de los dos lados y la integración sigue', async () => {
  const f = integrationFixture();
  try {
    f.repo.commitMaster({'docs/hecho.md': '# Hecho\n- base\n'});
    const a = f.addTask('hecho', {'docs/hecho.md': '# Hecho\n- base\n- de la tarea\n'});
    f.repo.commitMaster({'docs/hecho.md': '# Hecho\n- base\n- de main\n'});
    const result = await integrateAll(f, a.task.id);
    assert.equal(result.integrated, true);
    const text = f.repo.git(f.repo.dir, 'show', 'master:docs/hecho.md');
    assert.match(text, /- de main/); assert.match(text, /- de la tarea/); assert.doesNotMatch(text, /<<<<<<<|>>>>>>>/);
    assert.deepEqual(f.events('integration.trivial_resolved').map(e => e.files), [['docs/hecho.md']]);
    assert.deepEqual(listDecisions(f.db, 'open'), [], 'sin Decisión de conflicto');
  } finally { f.close(); }
});

test('un PNG de docs/capturas en conflicto toma el de la rama de la tarea', async () => {
  const f = integrationFixture();
  try {
    f.repo.commitMaster({'docs/capturas/final.png': Buffer.from([137, 80, 78, 71, 0, 1])});
    const a = f.addTask('captura', {'docs/capturas/final.png': Buffer.from([137, 80, 78, 71, 0, 2])});
    f.repo.commitMaster({'docs/capturas/final.png': Buffer.from([137, 80, 78, 71, 0, 3])});
    const result = await integrateAll(f, a.task.id);
    assert.equal(result.integrated, true);
    assert.deepEqual([...readFileSync(join(f.repo.dir, 'docs', 'capturas', 'final.png'))], [137, 80, 78, 71, 0, 2]);
  } finally { f.close(); }
});

test('fusionarMain: sin conflicto fusiona main en la rama; con conflicto en un .cpp aborta entera y devuelve la lista', async () => {
  const f = integrationFixture();
  try {
    const a = f.addTask('fusion', {'Source/Vida.cpp': 'int vida = 100;\n', 'docs/hecho.md': 'tarea\n'});
    f.repo.commitMaster({'Otro.txt': 'de main\n', 'docs/hecho.md': 'main\n'});
    const ok = await fusionarMain(a.path, 'master');
    assert.equal(ok.ok, true);
    assert.match(readFileSync(join(a.path, 'docs', 'hecho.md'), 'utf8'), /tarea[\s\S]*main|main[\s\S]*tarea/);
    const before = f.repo.git(a.path, 'rev-parse', 'HEAD');
    writeFileSync(join(a.path, 'Source', 'Vida.cpp'), 'int vida = 50;\n'); f.repo.git(a.path, 'commit', '-qam', 'Vida 50');
    f.repo.commitMaster({'Source/Vida.cpp': 'int vida = 7;\n'});
    const head = f.repo.git(a.path, 'rev-parse', 'HEAD');
    assert.notEqual(head, before);
    const bad = await fusionarMain(a.path, 'master');
    assert.deepEqual(bad, {ok: false, conflictos: ['Source/Vida.cpp']});
    assert.equal(f.repo.git(a.path, 'rev-parse', 'HEAD'), head, 'la rama queda como estaba');
    assert.equal(f.repo.git(a.path, 'status', '--porcelain'), '');
  } finally { f.close(); }
});

test('integrar a mano se niega con un run vivo y dice cuál; sin él fusiona main, compila y pide la integración, que deja la tarea done', async () => {
  const f = integrationFixture();
  try {
    const a = f.addTask('mano', {'Source/Mano.cpp': 'int mano;\n'}, 'implementando');
    const live = startRun(f.db, {taskId: a.task.id, role: 'implementacion', provider: 'claude', sessionRef: 'term_vivo', metadata: {worktreeId: a.tree.id}});
    assert.throws(() => requestManualIntegration(f.db, a.task.id), new RegExp(`invalid_manual_integration: Run vivo: ${live.id.slice(0, 8)}`));
    finishRun(f.db, live.id, 'failed', 'terminal_handle_stale');
    f.db.prepare('update tasks set blocked_reason=? where id=?').run('El worker terminó 3 turnos sin entregar', a.task.id);
    f.repo.commitMaster({'Otro.txt': 'de main\n'});
    assert.equal(integrarAManoBloqueo(f.db, a.task.id), null);
    const {commandId} = requestManualIntegration(f.db, a.task.id);
    const manual = () => integrateManual({...commands(f, 'integrate.manual').find(c => c.id === commandId)!} as unknown as Command, f.ctx) as Promise<Record<string, any>>;
    assert.deepEqual(await manual(), {deferred: true, reason: 'Integrar a mano: compilando'});
    assert.match(f.repo.git(a.path, 'log', '-1', '--format=%s'), /^Fusionar master \(Nomos\)/, 'main fusionado en la rama de la tarea');
    checksPassed(f, a.task.id);
    const done = await manual();
    assert.ok(done.integrationCommandId);
    const task = getTask(f.db, a.task.id)!;
    assert.deepEqual([task.state, task.reviewApproved, task.blockedReason], ['integrando', 1, null]);
    const implementer = filtered<Run>(f.db, 'runs', {taskId: a.task.id}).filter(r => r.provider === 'claude').at(-1)!;
    assert.equal(implementer.state, 'done');
    assert.deepEqual(f.events('integration.manual').map(e => e.previous), ['failed']);
    // la integración de siempre: publica en master y encola el cierre
    assert.equal((await integrateAll(f, a.task.id)).integrated, true);
    assert.equal(getTask(f.db, a.task.id)!.state, 'cerrando');
    assert.equal(commands(f, 'finalize.run').length, 1);
    assert.match(f.repo.git(f.repo.dir, 'show', 'master:Source/Mano.cpp'), /int mano/);
  } finally { f.close(); }
});

test('integrar a mano con una orden de integración viva se niega y dice cuál', async () => {
  const f = integrationFixture();
  try {
    const a = f.addTask('orden');
    const live = enqueue(f.db, 'integrate.run', {taskId: a.task.id}, `viva:${a.task.id}`);
    assert.equal(integrarAManoBloqueo(f.db, a.task.id), `Orden viva: integrate.run ${live.id.slice(0, 8)} (pending)`);
    assert.throws(() => requestManualIntegration(f.db, a.task.id), /invalid_manual_integration: Orden viva: integrate\.run/);
  } finally { f.close(); }
});

test('el brief del worker pide docs/hecho/<id>.md y las capturas en docs/capturas/<id>/', () => {
  const f = integrationFixture();
  try {
    const a = f.addTask('brief');
    const brief = renderBrief(a.task, a.implementer);
    assert.ok(brief.includes(`docs/hecho/${a.task.id}.md`));
    assert.ok(brief.includes(`docs/capturas/${a.task.id}/`));
    assert.ok(brief.includes(`capturar.ps1 -Demo -Tarea ${a.task.id}`));
  } finally { f.close(); }
});
