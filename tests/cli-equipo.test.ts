import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../service/src/db.ts';
import { createServer } from '../service/src/server.ts';
import { requestJson, token } from './helpers.ts';
import { removeDir } from './remove-dir.ts';
import { equipoFixture } from './equipo-helpers.ts';

test('team tarea: persona desconocida dice a quién conoce y no llama a GitHub', () => {
  const f = equipoFixture();
  try {
    writeFileSync(join(f.root, 'que.md'), 'Algo');
    const r = f.run('team', 'tarea', '--para', 'Pepe', '--title', 'X', '--file', join(f.root, 'que.md'));
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim(), 'No conozco a Pepe. Están: Richard (@richard), German (@german)');
    assert.deepEqual(f.calls(), []);
  } finally { f.close(); }
});

test('team tarea: crea el issue asignado, con etiquetas, minutos y la marca nomos: vacía, e imprime su URL', () => {
  const f = equipoFixture();
  try {
    writeFileSync(join(f.root, 'que.md'), 'Menú de pausa con mando.\n');
    const r = f.run('team', 'tarea', '--para', 'german', '--title', 'Menú de pausa', '--file', join(f.root, 'que.md'),
      '--prioridad', '1', '--area', 'ui', '--minutes', '60');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'https://github.com/estudio/juego/issues/1');
    const [issue] = f.gh().issues;
    assert.deepEqual([issue.title, issue.assignees, issue.labels], ['Menú de pausa', ['german'], ['nomos', 'P1', 'area:ui']]);
    assert.equal(issue.body, 'Menú de pausa con mando.\n\nMinutos previstos: 60\n\n<!-- nomos: -->');
    const bad = f.run('team', 'tarea', '--para', 'German', '--title', 'Y', '--file', join(f.root, 'que.md'), '--area', 'cocina');
    assert.equal(bad.status, 1); assert.match(bad.stderr, /área desconocida/);
  } finally { f.close(); }
});

test('team recado: comenta mencionando a la persona en «Recados del equipo», que se crea una sola vez', () => {
  const f = equipoFixture();
  try {
    const one = f.run('team', 'recado', '--para', 'German', '--', 'mira el HUD');
    assert.equal(one.status, 0, one.stderr);
    assert.equal(f.run('team', 'recado', '--para', '@german', '--', 'y el menú').status, 0);
    const issues = f.gh().issues;
    assert.deepEqual(issues.map(i => [i.title, i.labels]), [['Recados del equipo', ['nomos']]]);
    assert.deepEqual(issues[0].comments.map(c => c.texto), ['@german mira el HUD\n\n— Richard', '@german y el menú\n\n— Richard']);
    assert.equal(one.stdout.trim(), 'https://github.com/estudio/juego/issues/1');
  } finally { f.close(); }
});

test('POST /team/tareas y /team/recados hacen lo mismo por HTTP; persona desconocida es 400', async t => {
  const f = equipoFixture(), db = openDb(join(f.dataDir, 'nomos.db')), web = mkdtempSync(join(tmpdir(), 'nomos-web-'));
  const previous = {NOMOS_GH: process.env.NOMOS_GH, FAKE_GH_STATE: process.env.FAKE_GH_STATE, FAKE_GH_LOG: process.env.FAKE_GH_LOG};
  Object.assign(process.env, {NOMOS_GH: f.env.NOMOS_GH, FAKE_GH_STATE: f.env.FAKE_GH_STATE, FAKE_GH_LOG: f.env.FAKE_GH_LOG});
  const server = createServer(db, token, web, f.dataDir);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections(); await new Promise<void>(r => server.close(() => r()));
    for (const [k, v] of Object.entries(previous)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    db.close(); removeDir(web); f.close();
  });
  const unknown = await requestJson(server, 'POST', '/team/tareas', {para: 'Pepe', title: 'X', que: 'Y'});
  assert.equal(unknown.status, 400);
  assert.match((await unknown.json()).error, /^invalid_team_person: No conozco a Pepe/);
  const created = await requestJson(server, 'POST', '/team/tareas', {para: 'German', title: 'Sonido de pasos', que: 'Pasos en piedra', prioridad: 3, area: 'audio'});
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), {url: 'https://github.com/estudio/juego/issues/1', number: 1});
  const sent = await requestJson(server, 'POST', '/team/recados', {para: 'German', texto: 'Ya está'});
  assert.equal(sent.status, 201);
  const issues = f.gh().issues;
  assert.deepEqual(issues.map(i => [i.title, i.assignees, i.labels]), [['Sonido de pasos', ['german'], ['nomos', 'P3', 'area:audio']], ['Recados del equipo', [], ['nomos']]]);
  assert.equal(issues[1].comments[0].texto, '@german Ya está\n\n— Richard');
});
