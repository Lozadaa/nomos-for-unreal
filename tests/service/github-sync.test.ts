import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../service/src/db.ts';
import { createGitHub } from '../../service/src/github.ts';
import { githubTick, MAX_ESPERA_MS, marca, sincronizar, type GithubTick } from '../../service/src/github-sync.ts';
import { createTask, getTask, moveTask } from '../../service/src/repo/tasks.ts';
import { finishRun, startRun } from '../../service/src/repo/runs.ts';
import { listDecisions } from '../../service/src/repo/decisions.ts';
import { listEvents } from '../../service/src/store.ts';
import { fakeGh } from '../fakes/gh.ts';
import { removeDir } from '../remove-dir.ts';

const spec = '## Qué\nBarra de vida roja sobre el héroe.\n\n## Por qué\nSe pierde de vista.\n';
function setup() {
  const db = openDb(':memory:'), f = fakeGh({user: 'richard'}), gh = createGitHub(f.gh, f.state.repo);
  const sync = (equipo: string[] = ['ana']) => sincronizar(db, gh, {github: 'richard'}, {equipo});
  const events = (type: string) => listEvents(db, 0).filter(e => e.type === type).map(e => e.payload as Record<string, any>);
  const issueOf = (taskId: string) => (getTask(db, taskId) as unknown as {issueNumber: number}).issueNumber;
  return {db, f, gh, sync, events, issueOf};
}
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

test('sync: una tarea local sin issue crea uno con la sección Qué, la marca, su dueño y las etiquetas', async () => {
  const {db, f, sync, issueOf} = setup();
  const t = createTask(db, {title: 'Barra de vida', area: 'ui', spec, priority: 1});
  assert.deepEqual(await sync(), {creados: 1, actualizados: 0, entrantes: 0, correcciones: 0});
  const issue = f.state.issues.get(issueOf(t.id))!;
  assert.equal(issue.title, 'Barra de vida');
  assert.equal(issue.body, `Barra de vida roja sobre el héroe.\n\n${marca(t.id)}`);
  assert.deepEqual(issue.assignees, ['richard']); assert.deepEqual(issue.labels, ['nomos', 'P1', 'area:ui']);
});

test('sync: cada cambio de estado deja una frase y al terminar comenta el resumen y cierra el issue', async () => {
  const {db, f, sync, issueOf} = setup();
  const t = createTask(db, {title: 'Barra', area: 'ui', spec});
  await sync();
  moveTask(db, t.id, 'revisando');
  await sync();
  moveTask(db, t.id, 'cerrando', 'Integrada en main abc1234');
  finishRun(db, startRun(db, {taskId: t.id, role: 'implementacion', provider: 'claude'}).id, 'done', 'La barra se ve roja y late al recibir daño');
  await sync();
  moveTask(db, t.id, 'done');
  const r = await sync();
  assert.equal(r.actualizados, 1);
  const issue = f.state.issues.get(issueOf(t.id))!;
  assert.deepEqual(issue.comments.map(c => c.texto.split('\n')[0]), ['En revisión', 'Integrada en main', 'Hecha: La barra se ve roja y late al recibir daño']);
  assert.equal(issue.state, 'closed');
  // sin cambios, nada más se escribe
  const before = f.state.writes().length;
  await sync();
  assert.equal(f.state.writes().length, before);
});

test('sync: un issue asignado a mí entra como pendiente con team.task_received y su marca se rellena', async () => {
  const {db, f, sync, events} = setup();
  const issue = f.state.issue({title: 'Menú de pausa', body: 'Que se pueda pausar.\n\n<!-- nomos: -->', assignees: ['richard'], labels: ['nomos', 'P1', 'area:ui']});
  assert.equal((await sync()).entrantes, 1);
  const [received] = events('team.task_received'), t = getTask(db, received.taskId)!;
  assert.deepEqual([t.title, t.state, t.area, t.priority, t.spec], ['Menú de pausa', 'pendiente', 'ui', 1, 'Que se pueda pausar.']);
  assert.equal(issue.body, `Que se pueda pausar.\n\n${marca(t.id)}`);
  assert.equal(received.issue, issue.number);
  assert.equal(f.state.calls.filter(c => c.args[1] === 'create').length, 0, 'no crea un segundo issue para la tarea recibida');
});

test('sync: un issue asignado a otra persona del equipo se guarda como tarea ajena de solo lectura', async () => {
  const {db, f, sync, events} = setup();
  const issue = f.state.issue({title: 'Sonido de pasos', body: 'Pasos.', assignees: ['ana'], labels: ['nomos', 'area:audio']});
  await sync();
  const [row] = db.prepare('select id,owner,state,blocked_reason from tasks').all();
  assert.deepEqual([row.owner, row.state, row.blocked_reason], ['github:ana', 'pendiente', 'De ana en GitHub (solo lectura)']);
  assert.deepEqual(events('team.task_received'), []);
  f.state.edit(issue.number, {state: 'closed'}, later(1000));
  await sync();
  assert.equal(getTask(db, row.id as string)!.state, 'done');
  assert.equal(f.state.calls.filter(c => c.args[1] === 'create' || c.args[1] === 'comment').length, 0, 'una ajena no escribe nada');
});

test('sync: un comentario de una persona llega al worker en marcha como corrección (y al director si no hay worker)', async () => {
  const {db, f, sync, events, issueOf} = setup();
  const t = createTask(db, {title: 'Barra', area: 'ui', spec});
  await sync();
  const n = issueOf(t.id), run = startRun(db, {taskId: t.id, role: 'implementacion', provider: 'claude'});
  f.state.comment(n, 'ana', 'Más gruesa, por favor', later(1000));
  f.state.comment(n, 'richard', 'Y que parpadee', later(2000));
  assert.equal((await sync()).correcciones, 2);
  const sends = db.prepare("select payload from commands where type='worker.send'").all().map(r => JSON.parse(r.payload as string));
  assert.deepEqual(sends.map(s => s.runId), [run.id, run.id]);
  assert.match(sends[0].text, /Corrección de @ana en GitHub \(#\d+\):\n\nMás gruesa, por favor/);
  // los comentarios de Nomos no vuelven y repetir el pase no reenvía
  moveTask(db, t.id, 'revisando');
  await sync(); await sync();
  assert.equal(db.prepare("select count(*) n from commands where type='worker.send'").get()!.n, 2);
  finishRun(db, run.id, 'done', 'x');
  f.state.comment(n, 'ana', 'Otra cosa', later(3000));
  await sync();
  assert.match(String(db.prepare("select text from messages order by created_at desc limit 1").get()!.text), /Corrección de @ana.*\n\nOtra cosa/s);
  assert.equal(events('github.comment').length, 3);
});

test('sync: apurar sube la tarea a la primera de la cola y parar la detiene; las dos etiquetas se quitan', async () => {
  const {db, f, sync, issueOf} = setup();
  createTask(db, {title: 'Otra', area: 'ui', spec, priority: 3});
  const t = createTask(db, {title: 'Barra', area: 'ui', spec});
  await sync();
  const n = issueOf(t.id);
  f.state.edit(n, {labels: ['nomos', 'P2', 'area:ui', 'apurar', 'parar']}, later(1000));
  await sync();
  const after = getTask(db, t.id)!;
  assert.equal(after.priority, 4);
  assert.match(after.hold!.reason, /parar/);
  assert.deepEqual(f.state.issues.get(n)!.labels, ['nomos', 'P2', 'area:ui']);
});

test('sync: un issue cerrado a mano no cierra la tarea; abre una Decisión, una sola vez', async () => {
  const {db, f, sync, issueOf} = setup();
  const t = createTask(db, {title: 'Barra', area: 'ui', spec});
  await sync();
  f.state.edit(issueOf(t.id), {state: 'closed'}, later(1000));
  await sync(); await sync();
  assert.equal(getTask(db, t.id)!.state, 'pendiente');
  assert.deepEqual(listDecisions(db, 'open').map(d => [d.reason, d.seenCount]), [['La cerraron en GitHub: ¿la doy por hecha?', 1]]);
});

test('foco 1: editada en GitHub y en Nomos en el mismo intervalo gana lo más reciente y ningún comentario se pierde', async () => {
  const {db, f, sync, events, issueOf} = setup();
  const t = createTask(db, {title: 'Barra', area: 'ui', spec});
  await sync();
  const n = issueOf(t.id);
  // Nomos cambia el título antes; GitHub después y además comentan: gana GitHub
  db.prepare('update tasks set title=?,updated_at=? where id=?').run('Barra local', later(1000), t.id);
  f.state.edit(n, {title: 'Barra de GitHub'}, later(2000));
  f.state.comment(n, 'ana', 'Ojo con el contraste', later(2500));
  await sync();
  assert.equal(getTask(db, t.id)!.title, 'Barra de GitHub'); assert.equal(f.state.issues.get(n)!.title, 'Barra de GitHub');
  assert.equal(events('github.comment').length, 1);
  // ahora GitHub antes y Nomos después: gana Nomos, y el comentario también llega
  f.state.edit(n, {title: 'Barra vieja'}, later(3000));
  f.state.comment(n, 'ana', 'Y más alta', later(3500));
  db.prepare('update tasks set title=?,updated_at=? where id=?').run('Barra nueva', later(4000), t.id);
  await sync();
  assert.equal(getTask(db, t.id)!.title, 'Barra nueva'); assert.equal(f.state.issues.get(n)!.title, 'Barra nueva');
  assert.deepEqual(events('github.comment').map(e => e.commentId).length, 2);
});

test('foco 3: un issue asignado a alguien de fuera del equipo se ignora con una nota y el resto sigue', async () => {
  const {db, f, sync, events} = setup();
  f.state.issue({title: 'De un extraño', assignees: ['extrano'], labels: ['nomos']});
  f.state.issue({title: 'Mía', assignees: ['richard'], labels: ['nomos']});
  const t = createTask(db, {title: 'Local', area: 'ui', spec});
  const r = await sync();
  assert.deepEqual([r.entrantes, r.creados], [1, 1]);
  await sync();
  assert.deepEqual(events('github.ignored').map(e => e.reason), ['Asignado a extrano, que no está en el equipo']);
  assert.equal(db.prepare("select count(*) n from tasks where title='De un extraño'").get()!.n, 0);
  assert.ok(getTask(db, t.id));
});

test('foco 4: repetir el pase no crea otro issue, y un issue con la marca de la tarea se enlaza en vez de duplicarse', async () => {
  const {db, f, sync, issueOf} = setup();
  const t = createTask(db, {title: 'Barra', area: 'ui', spec});
  await sync(); await sync(); await sync();
  assert.equal(f.state.issues.size, 1);
  // se cortó un pase entre crear el issue y guardar su número
  const u = createTask(db, {title: 'Menú', area: 'ui', spec});
  const huerfano = f.state.issue({title: 'Menú', body: `Qué\n\n${marca(u.id)}`, assignees: ['richard'], labels: ['nomos']});
  await sync();
  assert.equal(issueOf(u.id), huerfano.number);
  assert.equal(f.state.issues.size, 2);
  assert.equal(issueOf(t.id), 1);
});

test('foco 2: sin red o sin sesión, lo local sigue, avisa una vez y reintenta con espera creciente', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nomos-gh-tick-'));
  const db = openDb(':memory:');
  try {
    execFileSync('git', ['-C', root, 'init', '-q'], {stdio: 'pipe'});
    execFileSync('git', ['-C', root, 'remote', 'add', 'origin', 'https://github.com/estudio/juego.git'], {stdio: 'pipe'});
    const dataDir = join(root, '.nomos'); mkdirSync(dataDir);
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({team: {enabled: true, name: 'Richard', frente: 'combate', github: 'richard'}, github: {enabled: true, pollSeconds: 15}}));
    const f = fakeGh(), s: GithubTick = {nextAt: 0, failures: 0, warned: false}, t0 = Date.now();
    const t = createTask(db, {title: 'Barra', area: 'ui', spec});
    f.state.fail('gh: To get started with GitHub CLI, please run:  gh auth login');
    assert.equal(await githubTick(db, dataDir, root, s, t0, f.gh), null);
    assert.equal(s.nextAt - t0, 30_000);
    assert.equal(await githubTick(db, dataDir, root, s, t0 + 10_000, f.gh), null, 'antes de la espera no lo intenta');
    assert.equal(f.state.calls.length, 1);
    await githubTick(db, dataDir, root, s, t0 + 30_000, f.gh);
    assert.equal(s.nextAt - (t0 + 30_000), 60_000);
    for (let i = 0; i < 5; i++) await githubTick(db, dataDir, root, s, s.nextAt, f.gh);
    const at = s.nextAt;
    await githubTick(db, dataDir, root, s, at, f.gh);
    assert.equal(s.nextAt - at, MAX_ESPERA_MS, 'la espera tiene techo (10 min)');
    const unavailable = listEvents(db, 0).filter(e => e.type === 'github.unavailable');
    assert.equal(unavailable.length, 1); assert.match(String(unavailable[0].payload.reason), /^github: gh: To get started/);
    // lo local sigue: la tarea se mueve sin GitHub
    moveTask(db, t.id, 'preparada');
    // vuelve la red: sincroniza, avisa que volvió y la espera vuelve al sondeo normal
    f.state.fail(null);
    const r = await githubTick(db, dataDir, root, s, s.nextAt, f.gh);
    assert.equal(r?.creados, 1);
    assert.deepEqual([s.failures, s.warned], [0, false]);
    assert.equal(listEvents(db, 0).filter(e => e.type === 'github.available').length, 1);
    // apagado: no llama
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({team: {enabled: true, name: 'Richard', frente: 'combate', github: 'richard'}}));
    const calls = f.state.calls.length;
    assert.equal(await githubTick(db, dataDir, root, s, s.nextAt + 1, f.gh), null);
    assert.equal(f.state.calls.length, calls);
  } finally { db.close(); removeDir(root); }
});

test('sync: un comentario que me menciona en «Recados del equipo» llega a mi director una vez; los demás no', async () => {
  const {db, f, sync, events} = setup();
  const recados = f.state.issue({title: 'Recados del equipo', labels: ['nomos']});
  f.state.comment(recados.number, 'ana', '@richard mira el HUD', later(1000));
  f.state.comment(recados.number, 'ana', '@german esto no es para ti', later(1500));
  await sync(); await sync();
  assert.equal(events('github.recado').length, 1);
  assert.match(String(db.prepare("select text from messages").get()!.text), /^Recado de @ana: mira el HUD$/);
  assert.equal(db.prepare('select count(*) n from tasks').get()!.n, 0, 'el issue de recados no es una tarea');
});
