// Menos vueltas, tarea 4: la revisión visual no hace dar vueltas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checksFixture } from './checks-fixture.ts';
import { encodePng } from '../../service/src/checks/visual.ts';
import { listApprovals } from '../../service/src/approvals.ts';
import { baselineMode, limits, retryVisual } from '../../service/src/config.ts';
import { createTask, getTask, listTasks } from '../../service/src/repo/tasks.ts';
import { finishRun, startRun } from '../../service/src/repo/runs.ts';
import { insert } from '../../service/src/repo/rows.ts';
import { listDecisions } from '../../service/src/repo/decisions.ts';
import { addArtifact, recordTestRun } from '../../service/src/repo/artifacts.ts';
import { openDb } from '../../service/src/db.ts';
import { enqueue } from '../../service/src/commands.ts';
import { listEvents } from '../../service/src/store.ts';
import { workerSend } from '../../service/src/handlers/worker-send.ts';
import { reviewStart } from '../../service/src/handlers/review-start.ts';
import { reviewerBriefRules, citaCriterio, splitFindings } from '../../service/src/brief.ts';
import type { Launch } from '../../service/src/checks/run.ts';
import type { WorkerContext } from '../../service/src/runner.ts';
import { removeDir } from '../remove-dir.ts';

const png = (shade = 90) => encodePng({width: 64, height: 32, data: new Uint8Array(64 * 32 * 4).map((_, i) => i % 4 === 3 ? 255 : shade)});
const game = (image = png()) => async (exe: string): Promise<Launch> => {
  const saved = join(dirname(exe), 'Juego', 'Saved');
  mkdirSync(join(saved, 'Logs'), {recursive: true}); mkdirSync(join(saved, 'Screenshots', 'Windows'), {recursive: true});
  writeFileSync(join(saved, 'Logs', 'Juego.log'), '');
  writeFileSync(join(saved, 'Screenshots', 'Windows', 'HighresScreenshot00000.png'), image);
  return {exitCode: null, seconds: 30, killed: true};
};
const ini = '[/Script/EngineSettings.GameMapsSettings]\nGameDefaultMap=/Game/Mapas/L_Uno.L_Uno\n';
function build(config: object) {
  const f = checksFixture({files: ['Config/DefaultGame.ini'], deps: {launch: game()}});
  process.env.NOMOS_FAKE = 'ok';
  writeFileSync(join(f.projectDir, 'Config', 'DefaultEngine.ini'), ini);
  writeFileSync(join(f.dataDir, 'config.json'), JSON.stringify(config));
  return f;
}
const propuestas = (f: {projectDir: string}) => {
  const dir = join(f.projectDir, 'docs', 'baseline', 'propuestas');
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};

test('config: baseline apagada por defecto, rounds = el tope de correcciones, retryVisual encendido', () => {
  const env = process.env.NOMOS_BASELINE_DEFAULT, retry = process.env.NOMOS_RETRY_VISUAL_DEFAULT;
  delete process.env.NOMOS_BASELINE_DEFAULT; delete process.env.NOMOS_RETRY_VISUAL_DEFAULT;
  try {
    assert.equal(baselineMode({}), 'apagada');
    assert.equal(retryVisual({}), true);
    assert.equal(baselineMode({baseline: 'por-tarea'} as any), 'por-tarea');
    assert.equal(limits({rapido: true}).rounds, 1);
    assert.equal(limits({limits: {rounds: 2}} as any).corrections, 2, 'rounds manda sobre corrections');
    assert.equal(limits({limits: {rounds: 2}} as any).umgRetries, 2);
  } finally {
    if (env !== undefined) process.env.NOMOS_BASELINE_DEFAULT = env;
    if (retry !== undefined) process.env.NOMOS_RETRY_VISUAL_DEFAULT = retry;
  }
});

test('baseline apagada: el build no compara ni propone líneas base y no abre aprobaciones', async () => {
  const f = build({baseline: 'apagada'});
  try {
    assert.equal((await f.run()).passed, true);
    assert.deepEqual(propuestas(f), []);
    assert.equal(listApprovals(f.db).items.length, 0);
    assert.doesNotMatch(f.events('test.passed').at(-1)!.summary, /línea base/i);
  } finally { f.close(); delete process.env.NOMOS_FAKE; }
});

test('baseline por-tarea: el nombre lleva la tarea y la pantalla; aprobar la de una tarea no afecta a otra', async () => {
  const f = build({baseline: 'por-tarea'});
  try {
    assert.equal((await f.run()).passed, true);
    const name = `build-${f.task.id}-L_Uno-1280x720`;
    assert.deepEqual(propuestas(f), [`${name}.png`]);
    const [mine] = listApprovals(f.db).items.filter(i => i.baseline);
    assert.equal(mine.baseline!.name, name);
    // otra tarea del mismo juego: su propia propuesta, aunque la primera esté aprobada
    const other = createTask(f.db, {title: 'Menú', area: 'ui', state: 'probando'});
    const tree = insert<{id: string}>(f.db, 'worktrees', {taskId: other.id, path: f.projectDir, branch: 'nomos/menu', baseCommit: 'base000', state: 'active', closedReason: null});
    const impl = finishRun(f.db, startRun(f.db, {taskId: other.id, role: 'implementacion', provider: 'claude', metadata: {worktreeId: tree.id}}).id, 'done', 'Hecho');
    const {approve} = await import('../../service/src/approvals.ts');
    approve(f.db, mine.id);
    assert.equal((await f.run({taskId: other.id, runId: impl.id})).passed, true);
    assert.ok(propuestas(f).includes(`build-${other.id}-L_Uno-1280x720.png`));
    assert.ok(existsSync(join(f.projectDir, 'docs', 'baseline', `${name}.png`)), 'la aprobada de la primera sigue en su sitio');
  } finally { f.close(); delete process.env.NOMOS_FAKE; }
});

/** revisar_imagen falso: falla las `fallos` primeras veces y luego pasa; con `oscuras`, solo pasa si recibe --zonas-oscuras. */
function script(fallos: number, oscuras = false) {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-revisar-')), file = join(dir, 'revisar.py'), count = join(dir, 'n.txt');
  writeFileSync(count, '0');
  writeFileSync(file, `import sys\nn=int(open(${JSON.stringify(count)}).read())+1\nopen(${JSON.stringify(count)},'w').write(str(n))\n`
    + (oscuras ? `ok='--zonas-oscuras' in sys.argv\n` : `ok=n>${fallos}\n`)
    + `print('revisar_imagen: 0 fallos' if ok else 'FALLO mitad: negro puro en el 53% de la imagen')\nsys.exit(0 if ok else 1)\n`);
  return {file, count};
}
async function imagen(config: object, fake: {file: string}, spec?: string) {
  const f = checksFixture({files: ['Config/DefaultGame.ini'], deps: {imagen: true, imagenScript: fake.file}});
  writeFileSync(join(f.dataDir, 'config.json'), JSON.stringify(config));
  if (spec) f.db.prepare('update tasks set spec=? where id=?').run(spec, f.task.id);
  process.env.NOMOS_FAKE = 'ok';
  try { await f.run(); } finally { delete process.env.NOMOS_FAKE; }
  const filas = f.db.prepare("select check_id, result from test_runs where check_id='imagen'").all() as {check_id: string; result: string}[];
  return {f, filas};
}

test('una comprobación imagen que falla se repite una vez; si la segunda pasa, cuenta como pasada y lo dice', async () => {
  const fake = script(1), {f, filas} = await imagen({baseline: 'apagada', checks: {retryVisual: true}}, fake);
  try {
    assert.deepEqual(filas.map(r => r.result), ['passed'], 'una sola fila');
    assert.match(f.events('test.passed').find(e => e.check === 'imagen')!.summary, /pasó al repetir/);
    assert.equal(f.db.prepare("select count(*) n from commands where type='worker.send'").get()!.n, 0);
  } finally { f.close(); }
});

test('si falla también al repetir, cuenta como un solo fallo y una sola corrección', async () => {
  const fake = script(5), {f, filas} = await imagen({baseline: 'apagada', checks: {retryVisual: true}}, fake);
  try {
    assert.deepEqual(filas.map(r => r.result), ['failed']);
    assert.equal(f.db.prepare("select count(*) n from commands where type='worker.send'").get()!.n, 1);
  } finally { f.close(); }
});

test('## Zonas oscuras en la spec: imagen pasa --zonas-oscuras a revisar_imagen', async () => {
  const fake = script(0, true);
  const sin = await imagen({checks: {retryVisual: false}}, fake);
  try { assert.deepEqual(sin.filas.map(r => r.result), ['failed']); } finally { sin.f.close(); }
  const con = await imagen({checks: {retryVisual: false}}, fake, '## Qué\nUna cripta\n\n## Zonas oscuras\nLa cripta es negra a propósito.\n');
  try { assert.deepEqual(con.filas.map(r => r.result), ['passed']); } finally { con.f.close(); }
});

/** Tarea en revisando con su responsable entregado y ya en el tope de vueltas. */
function tope(cpp: 'passed' | 'failed' | null) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-tope-')), path = join(root, 'arbol'), dataDir = join(root, '.nomos');
  mkdirSync(path, {recursive: true}); mkdirSync(dataDir, {recursive: true});
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({limits: {rounds: 1}, rapido: false}));
  const db = openDb(':memory:');
  const task = createTask(db, {title: 'Brasa', area: 'gameplay', state: 'revisando', spec: 'Lanzarse', acceptance: ['Se lanza']});
  const tree = insert<{id: string}>(db, 'worktrees', {taskId: task.id, path, branch: 'nomos/brasa', baseCommit: 'base000', state: 'active', closedReason: null});
  db.prepare('update tasks set worktree_id=? where id=?').run(tree.id, task.id);
  const run = finishRun(db, startRun(db, {taskId: task.id, role: 'implementacion', provider: 'claude', sessionRef: 'proc:uno',
    metadata: {worktreeId: tree.id, correctionCount: 1}}).id, 'done', 'Hecho');
  if (cpp) recordTestRun(db, {taskId: task.id, runId: run.id, checkId: 'cpp', result: cpp});
  addArtifact(db, {taskId: task.id, runId: run.id, kind: 'screenshot', path: join(root, 'captura.png'), provenance: {check: 'umg'}}, dataDir);
  const ctx = {db, dataDir, projectDir: root, orca: {terminalSend: async () => {}}, git: {head: async () => 'abc'}} as unknown as WorkerContext;
  const send = () => workerSend({id: '0b1c2d3e-0000-4000-8000-0000000000a1', type: 'worker.send',
    payload: {runId: run.id, text: 'Correcciones de revisión:\n- Source/Brasa.cpp:3 la brasa no rebota'}} as any, ctx);
  return {db, ctx, task, run, send, close() { db.close(); removeDir(root); }};
}

test('al tope de vueltas con la compilación en verde: se acepta, se integra y nace sola «Ajuste: <título>» con lo pendiente; sin Decisión', async () => {
  const f = tope('passed');
  try {
    await f.send();
    assert.deepEqual(listDecisions(f.db, 'open'), [], 'sin «Máximo de correcciones»');
    assert.equal(getTask(f.db, f.task.id)!.reviewApproved, 1);
    assert.equal(listEvents(f.db, 0).filter(e => e.type === 'review.accepted_with_findings').length, 1);
    const ajuste = listTasks(f.db).find(t => t.title === 'Ajuste: Brasa')!;
    assert.ok(ajuste, 'tarea hija creada');
    assert.equal(ajuste.parentTaskId, f.task.id);
    assert.equal(ajuste.state, 'pendiente');
    assert.match(ajuste.spec, /la brasa no rebota/);
    assert.match(ajuste.spec, /captura\.png/);
  } finally { f.close(); }
});

test('al tope de vueltas sin compilación en verde: sí se abre la Decisión del máximo y no nace ningún ajuste', async () => {
  const f = tope('failed');
  try {
    await f.send();
    const [d] = listDecisions(f.db, 'open');
    assert.match(d.reason, /^Máximo de 1 correcciones alcanzado$/);
    assert.equal(listTasks(f.db).filter(t => t.title.startsWith('Ajuste:')).length, 0);
  } finally { f.close(); }
});

test('review.start con invalid_review_target reintenta una vez antes de fallar', async () => {
  const db = openDb(':memory:'), root = mkdtempSync(join(tmpdir(), 'nomos-rs-'));
  try {
    const task = createTask(db, {title: 'Brasa', area: 'gameplay', state: 'implementando'});
    const queued = enqueue(db, 'review.start', {taskId: task.id}, 'rs-1');
    const cmd = {id: queued.id, type: 'review.start', payload: {taskId: task.id}} as any;
    const ctx = {db, dataDir: root, projectDir: root} as unknown as WorkerContext;
    const first = await reviewStart(cmd, ctx) as any;
    assert.equal(first.deferred, true);
    assert.equal(listEvents(db, 0).filter(e => e.type === 'review.snapshot_retry').length, 1);
    await assert.rejects(reviewStart({...cmd, payload: JSON.parse(db.prepare('select payload from commands where id=?').get(queued.id)!.payload as string)}, ctx),
      /invalid_review_target/);
  } finally { db.close(); removeDir(root); }
});

test('el brief del revisor trae las reglas del CLAUDE.md del juego y pide citar el criterio; un hallazgo sin cita es observación', () => {
  const root = mkdtempSync(join(tmpdir(), 'nomos-reglas-'));
  try {
    writeFileSync(join(root, 'CLAUDE.md'), '## Iconos\n- Ningún worker dibuja iconos a mano.\n');
    const rules = reviewerBriefRules(root);
    assert.match(rules, /Ningún worker dibuja iconos a mano/);
    assert.match(rules, /"criterio"/);
    assert.equal(citaCriterio({file: 'a', line: 1, severity: 'error', note: 'x', criterio: 'Criterio 2: se lanza'} as any), true);
    assert.equal(citaCriterio({file: 'a', line: 1, severity: 'error', note: 'Me gustaría otro color'}), false);
    const {bloquean, observaciones} = splitFindings([{file: 'a', line: 1, severity: 'error', note: 'x', criterio: 'CLAUDE.md: Iconos'} as any,
      {file: 'b', line: 2, severity: 'error', note: 'Prefiero otro nombre'}]);
    assert.deepEqual([bloquean.length, observaciones.length], [1, 1]);
  } finally { removeDir(root); }
});
