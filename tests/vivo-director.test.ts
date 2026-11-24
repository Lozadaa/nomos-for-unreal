import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../service/src/db.ts';
import { createMessage, heartbeat, listEvents } from '../service/src/store.ts';
import { directorTick, ESPERA_PERSONA_MS, DESPERTARES_MAX, REINTENTO_DESPERTAR_MS } from '../service/src/director.ts';
import { removeDir } from './remove-dir.ts';
import { fixture, requestJson } from './helpers.ts';

function juego(t: TestContext, director: object) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-vivo-dir-')), dataDir = join(root, '.nomos');
  mkdirSync(dataDir, {recursive: true});
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({director}));
  const db = openDb(join(dataDir, 'nomos.db'));
  t.after(() => { db.close(); removeDir(root); });
  const ctx = {db, dataDir};
  const wakes = () => db.prepare("select count(*) n from commands where type='director.wake'").get()!.n as number;
  const creado = (seq: number) => Date.parse(listEvents(db, seq - 1, 1)[0].createdAt);
  return {db, ctx, wakes, creado};
}

test('un mensaje de Unreal guarda su origen y su contexto', async t => {
  const {server, db} = await fixture(t);
  const r = await requestJson(server, 'POST', '/messages', {text: 'baja la cámara', origin: 'unreal', contexto: {nivel: 'L_Ring', seleccion: ['BP_Trompo']}});
  assert.equal(r.status, 201);
  const [e] = listEvents(db, 0).filter(e => e.type === 'message.received');
  assert.equal(e.payload.origin, 'unreal');
  assert.match(String(e.payload.text), /^baja la cámara\n\[Unreal\] nivel: L_Ring · selección: BP_Trompo$/);
});

test('de Unity: [Unity] y, con más de 5 seleccionados, la cuenta del resto', async t => {
  const {server, db} = await fixture(t);
  await requestJson(server, 'POST', '/messages', {text: 'en fila', origin: 'unity', contexto: {nivel: 'Assets/Scenes/Main.unity', seleccion: ['a', 'b', 'c', 'd', 'e', 'f', 'g']}});
  const [e] = listEvents(db, 0).filter(e => e.type === 'message.received');
  assert.equal(e.payload.origin, 'unity');
  assert.match(String(e.payload.text), /\n\[Unity\] escena: Assets\/Scenes\/Main\.unity · selección: a, b, c, d, e y 2 más$/);
});

test('origen desconocido: 400 invalid_origin', async t => {
  const {server, db} = await fixture(t);
  const r = await requestJson(server, 'POST', '/messages', {text: 'hola', origin: 'equipo'});
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), {error: 'invalid_origin'});
  assert.equal(listEvents(db, 0).length, 0);
});

test('modo sesion, sin nadie escuchando: el mensaje de una persona encola director.wake a los 5 s', t => {
  const f = juego(t, {mode: 'sesion'});
  const {seq} = createMessage(f.db, 'bájala 40 cm', 'unreal');
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS - 1000);
  assert.equal(f.wakes(), 0);
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS);
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS + 1000);
  assert.equal(f.wakes(), 1);
});

test('modo sesion, unity cuenta igual que unreal', t => {
  const f = juego(t, {mode: 'sesion'});
  const {seq} = createMessage(f.db, 'en fila', 'unity');
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS);
  assert.equal(f.wakes(), 1);
});

test('modo sesion, con un director escuchando: no se lanza otro', t => {
  const f = juego(t, {mode: 'sesion'});
  heartbeat(f.db, 'sesion-viva');
  const {seq} = createMessage(f.db, 'hola', 'web');
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS);
  assert.equal(f.wakes(), 0);
});

test('un mensaje de origen «equipo» no despierta en modo sesion', t => {
  const f = juego(t, {mode: 'sesion'});
  const {seq} = createMessage(f.db, 'recado', 'equipo');
  directorTick(f.ctx, f.creado(seq) + 3_600_000);
  assert.equal(f.wakes(), 0);
});

test('modo sesion: un mensaje de persona despierta aunque haya eventos pendientes antes', t => {
  const f = juego(t, {mode: 'sesion'});
  createMessage(f.db, 'recado', 'equipo');
  const {seq} = createMessage(f.db, 'bájala', 'unreal');
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS);
  assert.equal(f.wakes(), 1);
});

test('modo evento: el mensaje de una persona no espera los 60 s', t => {
  const f = juego(t, {mode: 'evento', debounceSeconds: 60});
  const {seq} = createMessage(f.db, 'hola', 'web');
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS);
  assert.equal(f.wakes(), 1);
});

test('GET /messages da el texto limpio y el contexto del motor aparte', async t => {
  const { server } = await fixture(t);
  await requestJson(server, 'POST', '/messages', { text: 'bájala 40 cm', origin: 'unity', contexto: { nivel: 'Ring', seleccion: ['Main Camera'] } });
  await requestJson(server, 'POST', '/messages', { text: 'hola desde la web' });
  const lista = await (await requestJson(server, 'GET', '/messages')).json();
  assert.equal(lista[0].text, 'bájala 40 cm');
  assert.equal(lista[0].contexto, 'escena: Ring · selección: Main Camera');
  assert.equal(lista[1].text, 'hola desde la web');
  assert.equal(lista[1].contexto, null);
});

test('un despertar que falla se reintenta: tres como mucho por mensaje, separados 30 s', t => {
  const f = juego(t, {mode: 'sesion'});
  const {seq} = createMessage(f.db, 'bájala 40 cm', 'unity');
  const t0 = f.creado(seq) + ESPERA_PERSONA_MS;
  const fallar = (en: number) => f.db.prepare("update commands set state='failed', finished_at=? where type='director.wake' and state!='failed'")
    .run(new Date(en).toISOString());
  directorTick(f.ctx, t0);
  assert.equal(f.wakes(), 1);
  directorTick(f.ctx, t0 + 1000);
  assert.equal(f.wakes(), 1, 'pendiente o en marcha: no se duplica');
  fallar(t0);
  directorTick(f.ctx, t0 + REINTENTO_DESPERTAR_MS - 1000);
  assert.equal(f.wakes(), 1, 'antes de 30 s no se reintenta');
  directorTick(f.ctx, t0 + REINTENTO_DESPERTAR_MS);
  assert.equal(f.wakes(), 2);
  fallar(t0 + REINTENTO_DESPERTAR_MS);
  directorTick(f.ctx, t0 + 2 * REINTENTO_DESPERTAR_MS);
  assert.equal(f.wakes(), 3);
  fallar(t0 + 2 * REINTENTO_DESPERTAR_MS);
  directorTick(f.ctx, t0 + 10 * REINTENTO_DESPERTAR_MS);
  assert.equal(f.wakes(), DESPERTARES_MAX, 'sin bucle: no pasa de tres');
});

test('un despertar que terminó bien no se repite', t => {
  const f = juego(t, {mode: 'sesion'});
  const {seq} = createMessage(f.db, 'hola', 'web');
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS);
  f.db.prepare("update commands set state='done', finished_at=? where type='director.wake'").run(new Date().toISOString());
  directorTick(f.ctx, f.creado(seq) + ESPERA_PERSONA_MS + 5 * REINTENTO_DESPERTAR_MS);
  assert.equal(f.wakes(), 1);
});
