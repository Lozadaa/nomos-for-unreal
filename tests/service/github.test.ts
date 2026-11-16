import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGitHub, etiquetasFijas, realGh, repoDe, type Gh } from '../../service/src/github.ts';
import { fakeGh } from '../fakes/gh.ts';
import { removeDir } from '../remove-dir.ts';

/** `gh` que devuelve lo que se le dé y apunta argumentos y entrada. */
function stub(...replies: string[]) {
  const calls: {args: string[]; input?: string}[] = [];
  const gh: Gh = async (args, o) => { calls.push({args, ...(o?.input !== undefined ? {input: o.input} : {})}); return replies.shift() ?? ''; };
  return {gh, calls};
}
const repo = 'estudio/juego';

test('github: listar arma gh issue list con --search desde y traduce estados, asignados y etiquetas', async () => {
  const s = stub(JSON.stringify([{number: 7, title: 'Barra', body: 'Qué', state: 'CLOSED', assignees: [{login: 'ana'}],
    labels: [{name: 'nomos'}, {name: 'P1'}], updatedAt: '2026-11-16T10:00:00Z', url: 'https://github.com/estudio/juego/issues/7'}]));
  const issues = await createGitHub(s.gh, repo).listar('2026-11-16T09:00:00.123Z');
  assert.deepEqual(s.calls[0].args, ['issue', 'list', '--repo', repo, '--state', 'all', '--limit', '500', '--json',
    'number,title,body,state,assignees,labels,updatedAt,url', '--search', 'updated:>=2026-11-16T09:00:00Z']);
  assert.deepEqual(issues, [{number: 7, title: 'Barra', body: 'Qué', state: 'closed', assignees: ['ana'], labels: ['nomos', 'P1'],
    updatedAt: '2026-11-16T10:00:00Z', url: 'https://github.com/estudio/juego/issues/7'}]);
  const sin = stub('[]');
  await createGitHub(sin.gh, repo).listar();
  assert.equal(sin.calls[0].args.includes('--search'), false);
});

test('github: crear manda el cuerpo por la entrada estándar y saca el número de la URL', async () => {
  const s = stub('https://github.com/estudio/juego/issues/12\n');
  const issue = await createGitHub(s.gh, repo).crear({title: 'Menú $(rm -rf)', body: 'Qué\n<!-- nomos:t1 -->', assignees: ['ana'], labels: ['nomos', 'P2']});
  assert.deepEqual(s.calls[0], {args: ['issue', 'create', '--repo', repo, '--title', 'Menú $(rm -rf)', '--body-file', '-', '--assignee', 'ana', '--label', 'nomos,P2'],
    input: 'Qué\n<!-- nomos:t1 -->'});
  assert.equal(issue.number, 12); assert.equal(issue.url, 'https://github.com/estudio/juego/issues/12'); assert.equal(issue.state, 'open');
  const sinNadie = stub('https://github.com/estudio/juego/issues/13');
  await createGitHub(sinNadie.gh, repo).crear({title: 'T', body: 'B', assignees: [], labels: []});
  assert.deepEqual(sinNadie.calls[0].args, ['issue', 'create', '--repo', repo, '--title', 'T', '--body-file', '-']);
});

test('github: editar es un PATCH con JSON por la entrada; comentar y comentarios', async () => {
  const s = stub('{}', '', JSON.stringify([{id: 55, user: {login: 'ana'}, body: 'Más rojo', created_at: '2026-11-16T10:00:00Z'}]));
  const g = createGitHub(s.gh, repo);
  await g.editar(3, {state: 'closed', labels: ['nomos']});
  await g.editar(3, {});
  await g.comentar(3, 'En revisión');
  const comentarios = await g.comentarios(3, '2026-11-16T09:00:00Z');
  assert.deepEqual(s.calls, [
    {args: ['api', '-X', 'PATCH', `repos/${repo}/issues/3`, '--input', '-'], input: '{"state":"closed","labels":["nomos"]}'},
    {args: ['issue', 'comment', '3', '--repo', repo, '--body-file', '-'], input: 'En revisión'},
    {args: ['api', `repos/${repo}/issues/3/comments?per_page=100&since=2026-11-16T09%3A00%3A00Z`]},
  ]);
  assert.deepEqual(comentarios, [{id: '55', autor: 'ana', texto: 'Más rojo', creado: '2026-11-16T10:00:00Z'}]);
});

test('github: asegurarEtiquetas usa --force (repetir no duplica) e incluye las fijas y una por área', async () => {
  const s = stub();
  await createGitHub(s.gh, repo).asegurarEtiquetas(etiquetasFijas(['ui']));
  assert.deepEqual(s.calls.map(c => c.args[2]), ['nomos', 'P1', 'P2', 'P3', 'apurar', 'parar', 'area:ui']);
  assert.deepEqual(s.calls[0].args, ['label', 'create', 'nomos', '--repo', repo, '--color', '5319e7', '--description', 'Tarea de Nomos', '--force']);
});

test('github: invitar devuelve invitado o ya estaba, y rechaza un usuario raro sin llamar a gh', async () => {
  const f = fakeGh();
  const g = createGitHub(f.gh, repo);
  assert.equal(await g.invitar('german'), 'invitado');
  assert.deepEqual(f.state.calls[0].args, ['api', '-X', 'PUT', `repos/${repo}/collaborators/german`, '-f', 'permission=push']);
  f.state.collaborators.add('ana');
  assert.equal(await g.invitar('ana'), 'ya estaba');
  const viejo = createGitHub(async () => { throw Object.assign(new Error('x'), {stderr: 'HTTP 422: User is already a collaborator'}); }, repo);
  assert.equal(await viejo.invitar('ana'), 'ya estaba');
  await assert.rejects(g.invitar('ana; rm'), /github: usuario de GitHub no válido/);
  assert.equal(f.state.calls.length, 2);
});

test('github: un fallo de gh sale como Error("github: <primera línea de stderr>")', async () => {
  const f = fakeGh();
  f.state.fail('error connecting to api.github.com\ncheck your internet connection');
  await assert.rejects(createGitHub(f.gh, repo).listar(), {message: 'github: error connecting to api.github.com'});
  await assert.rejects(createGitHub(async () => 'no es json', repo).listar(), /github: respuesta ilegible/);
});

test('github: realGh con NOMOS_GH ejecuta el falso con este Node y pasa la entrada', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-gh-'));
  try {
    const script = join(dir, 'gh.mjs');
    writeFileSync(script, `let input='';process.stdin.on('data',c=>input+=c);process.stdin.on('end',()=>{
      if(process.argv[2]==='falla'){process.stderr.write('gh: no hay sesión\\nmás');process.exit(4);}
      process.stdout.write(JSON.stringify({args:process.argv.slice(2),input}));});`);
    const gh = realGh({...process.env, NOMOS_GH: script});
    assert.deepEqual(JSON.parse(await gh(['issue', 'list'], {input: 'hola'})), {args: ['issue', 'list'], input: 'hola'});
    await assert.rejects(createGitHub(async a => gh(['falla', ...a]), repo).comentar(1, 'x'), {message: 'github: gh: no hay sesión'});
  } finally { removeDir(dir); }
});

test('github: repoDe lee owner/name del remoto origin (https o ssh) y null si no es de GitHub', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-repo-'));
  try {
    const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], {stdio: 'pipe'});
    git('init', '-q');
    assert.equal(await repoDe(dir), null);
    git('remote', 'add', 'origin', 'https://github.com/estudio/mi-juego.git');
    assert.equal(await repoDe(dir), 'estudio/mi-juego');
    git('remote', 'set-url', 'origin', 'git@github.com:estudio/otro.juego.git');
    assert.equal(await repoDe(dir), 'estudio/otro.juego');
    git('remote', 'set-url', 'origin', 'https://gitlab.com/estudio/juego.git');
    assert.equal(await repoDe(dir), null);
  } finally { removeDir(dir); }
});
