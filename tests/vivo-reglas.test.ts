import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../service/src/db.ts';
import { createServer } from '../service/src/server.ts';
import { createMessage, ackEvent } from '../service/src/store.ts';
import { renderDirectorBrief } from '../service/src/director.ts';
import { anotarCorreccion, PREGUNTA_REGLA } from '../service/src/reglas.ts';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { baseUrl, token } from './helpers.ts';
import { removeDir } from './remove-dir.ts';

/** Juego de Unity de mentira con su servidor en memoria (como en vivo-directa.test.ts). */
async function juego(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-reglas-')), dataDir = join(root, '.nomos');
  mkdirSync(dataDir); mkdirSync(join(root, 'ProjectSettings'));
  writeFileSync(join(root, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.32f1\n');
  const db = openDb(':memory:'), web = mkdtempSync(join(tmpdir(), 'nomos-web-'));
  writeFileSync(join(web, 'index.html'), '<!doctype html>');
  const server = createServer(db, token, web, dataDir);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); db.close(); removeDir(root); removeDir(web); });
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(baseUrl(server) + path, {method, headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, body: await r.json() as any};
  };
  const leido = (text: string) => { const m = createMessage(db, text, 'unity'); ackEvent(db, m.seq, 'director'); return m.messageId; };
  const mensaje = async (id: string) => (await call('GET', '/messages')).body.find((m: any) => m.id === id);
  const despertares = () => Number(db.prepare("select count(*) n from commands where type='director.wake'").get()!.n);
  const archivo = join(root, 'docs', 'nomos-reglas.md');
  return {root, dataDir, db, call, leido, mensaje, despertares, archivo, port: Number(new URL(baseUrl(server)).port)};
}
const regla = 'Los textos del pie, más pequeños que el cuerpo';

test('la primera corrección solo se anota', async t => {
  const g = await juego(t), m = g.leido('más pequeño el texto de abajo');
  const r = anotarCorreccion(g.db, g.dataDir, {texto: regla, cita: 'más pequeño el texto de abajo', messageId: m});
  assert.deepEqual([r.veces, r.estado, r.propuesta], [1, 'anotada', false]);
  assert.deepEqual((await g.mensaje(m)).replies, []);
});

test('la segunda propone la regla en el chat', async t => {
  const g = await juego(t), m1 = g.leido('más pequeño el texto de abajo');
  const r1 = (await g.call('POST', '/reglas/correccion', {texto: regla, cita: 'más pequeño el texto de abajo', messageId: m1})).body;
  const m2 = g.leido('otra vez, el texto de abajo más chico');
  const r2 = anotarCorreccion(g.db, g.dataDir, {reglaId: r1.id, cita: 'otra vez, el texto de abajo más chico'});
  assert.deepEqual([r2.id, r2.veces, r2.estado, r2.propuesta], [r1.id, 2, 'propuesta', true]);
  const replies = (await g.mensaje(m2)).replies;
  assert.equal(replies.length, 1);
  assert.equal(replies[0].text, PREGUNTA_REGLA);
  const b = replies[0].bloques[0];
  assert.deepEqual([b.tipo, b.id, b.reglaId, b.texto, b.estado, b.cita], ['regla', `regla-${r1.id}`, r1.id, regla, 'propuesta', 'otra vez, el texto de abajo más chico']);
  assert.equal((await g.mensaje(m1)).replies.length, 0, 'la pregunta va en el mensaje de la segunda corrección');
  const mal = await g.call('POST', `/messages/${m2}/reply`, {text: 'x', bloques: [{tipo: 'regla', id: 'r', reglaId: 'no-existe'}]});
  assert.equal(mal.status, 400);
  assert.match(mal.body.error, /invalid_bloque/);
});

test('decir que sí la activa y la escribe', async t => {
  const g = await juego(t), m = g.leido('más pequeño el texto de abajo');
  const {id} = anotarCorreccion(g.db, g.dataDir, {texto: regla, cita: 'más pequeño', messageId: m});
  anotarCorreccion(g.db, g.dataDir, {reglaId: id, cita: 'te dije más pequeño', messageId: m});
  const antes = g.despertares();
  const r = await g.call('POST', `/reglas/${id}`, {estado: 'activa'});
  assert.deepEqual([r.status, r.body], [200, {id, estado: 'activa'}]);
  assert.ok(existsSync(g.archivo));
  const md = readFileSync(g.archivo, 'utf8');
  assert.match(md, /Lo escribe Nomos; cámbialo desde la ventana/);
  assert.match(md, new RegExp(`- ${regla}.*te dije más pequeño`));
  const brief = renderDirectorBrief(g.db, g.dataDir);
  assert.match(brief, new RegExp(`## Reglas de esta persona\\n\\n- ${regla}`));
  assert.ok(brief.split('\n').length <= 60);
  assert.equal(g.despertares(), antes, 'contestar no despierta al director');
  assert.equal((await g.mensaje(m)).replies[0].bloques[0].estado, 'activa');
  assert.deepEqual((await g.call('GET', '/reglas')).body.activas.map((x: any) => [x.id, x.texto, x.cita]), [[id, regla, 'te dije más pequeño']]);
  assert.equal((await g.call('POST', `/reglas/${id}`, {estado: 'anotada'})).status, 400);
  assert.equal((await g.call('POST', '/reglas/no-existe', {estado: 'activa'})).status, 404);
});

test('decir que no no vuelve a preguntar', async t => {
  const g = await juego(t), m = g.leido('más pequeño el texto de abajo');
  const {id} = anotarCorreccion(g.db, g.dataDir, {texto: regla, cita: 'a', messageId: m});
  anotarCorreccion(g.db, g.dataDir, {reglaId: id, cita: 'b', messageId: m});
  await g.call('POST', `/reglas/${id}`, {estado: 'rechazada'});
  const m2 = g.leido('el texto de abajo, más pequeño');
  const r = anotarCorreccion(g.db, g.dataDir, {reglaId: id, cita: 'c', messageId: m2});
  assert.deepEqual([r.veces, r.estado, r.propuesta], [3, 'rechazada', false]);
  assert.equal((await g.mensaje(m2)).replies.length, 0);
  assert.ok(!existsSync(g.archivo));
});

test('quitar la última regla borra el archivo', async t => {
  const g = await juego(t), m = g.leido('x');
  const {id} = anotarCorreccion(g.db, g.dataDir, {texto: regla, cita: 'a', messageId: m});
  anotarCorreccion(g.db, g.dataDir, {reglaId: id, cita: 'b', messageId: m});
  await g.call('POST', `/reglas/${id}`, {estado: 'activa'});
  assert.ok(existsSync(g.archivo));
  assert.equal((await g.call('DELETE', `/reglas/${id}`)).status, 200);
  assert.ok(!existsSync(g.archivo));
  assert.deepEqual((await g.call('GET', '/reglas')).body.activas, []);
  assert.doesNotMatch(renderDirectorBrief(g.db, g.dataDir), /## Reglas de esta persona/);
});

test('el brief enseña las correcciones anotadas', async t => {
  const g = await juego(t), m = g.leido('x');
  const {id} = anotarCorreccion(g.db, g.dataDir, {texto: regla, cita: 'a', messageId: m});
  const brief = renderDirectorBrief(g.db, g.dataDir);
  assert.match(brief, new RegExp(`## Correcciones anotadas\\n\\n- ${id} · ${regla} · 1 vez`));
  assert.match(brief, /nomos regla anotar --id/);
  // en su propia línea y con ejemplos: en el recorrido real el director no la siguió dentro del párrafo de componentes
  assert.match(brief, /^Si el mensaje corrige algo que ya hiciste \(«otra vez…»/m);
});

test('nomos regla: anotar, anotar --id, lista y quitar por la CLI', async t => {
  const g = await juego(t), m = g.leido('más pequeño el texto de abajo');
  writeFileSync(join(g.dataDir, 'service.json'), JSON.stringify({pid: process.pid, port: g.port, token, startedAt: 'x'}));
  const nomos = async (...args: string[]) => JSON.parse((await promisify(execFile)(process.execPath,
    [join(import.meta.dirname, '..', 'service', 'src', 'cli.ts'), 'regla', ...args, '--data', g.dataDir], {windowsHide: true})).stdout);
  const a = await nomos('anotar', regla, '--cita', 'más pequeño', '--mensaje', m);
  assert.equal(a.veces, 1);
  assert.equal((await nomos('anotar', '--id', a.id, '--cita', 'otra vez')).propuesta, true);
  await g.call('POST', `/reglas/${a.id}`, {estado: 'activa'});
  assert.deepEqual((await nomos('lista')).activas.map((x: any) => x.id), [a.id]);
  assert.deepEqual(await nomos('quitar', a.id), {id: a.id, estado: 'rechazada'});
  assert.ok(!existsSync(g.archivo));
});
