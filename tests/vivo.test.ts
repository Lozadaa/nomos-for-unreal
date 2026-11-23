import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorDe, colores, nombreDe, nombres } from '../service/src/vivo/identidad.ts';
import { agentes } from '../service/src/vivo/agentes.ts';
import { desde, ESPERA_MAX_MS, MAX_ACTORES, MAX_TEXTO, MEMORIA, publicar, soltarEsperas } from '../service/src/vivo/toques.ts';
import { esperaDe } from '../service/src/routes/vivo.ts';
import { createTask } from '../service/src/repo/tasks.ts';
import { finishRun, startRun } from '../service/src/repo/runs.ts';
import { acquire } from '../service/src/leases.ts';
import { fixture, requestJson } from './helpers.ts';

test('el nombre y el color de una run no cambian', () => {
  const run = {id: 'a1b2', taskId: 't1', role: 'implementacion'};
  assert.equal(nombreDe(run), nombreDe({...run}));
  assert.equal(colorDe(run), colorDe({...run}));
  assert.ok(nombres.includes(nombreDe(run)));
  assert.match(colorDe(run), /^#[0-9A-F]{6}$/);
});
test('el director se llama Director y lleva siempre el primer color', () => {
  const d = {id: 'x', taskId: 'director', role: 'director'};
  assert.equal(nombreDe(d), 'Director');
  assert.equal(colorDe(d), colores[0]);
});
test('100 runs seguidas usan al menos 20 nombres distintos', () => {
  const vistos = new Set(Array.from({length: 100}, (_, i) => nombreDe({id: `run-${i}`, taskId: 't', role: 'qa'})));
  assert.ok(vistos.size >= 20);
});
test('24 nombres sin repetir, 8 colores, y ninguna run de tarea usa el color del director', () => {
  assert.equal(new Set(nombres).size, 24);
  assert.equal(colores.length, 8);
  for (let i = 0; i < 200; i++) assert.notEqual(colorDe({id: `r${i}`, taskId: 't'}), colores[0]);
});

test('agentes: las runs en marcha con su tarea y sus reservas; la terminada no sale; sin token 401', async t => {
  const {server, db} = await fixture(t);
  const tarea = createTask(db, {title: 'Bajar la cámara', area: 'camara', state: 'implementando'});
  const obrero = startRun(db, {taskId: tarea.id, role: 'implementacion', provider: 'claude', startedAt: '2026-11-23T10:00:00.000Z'});
  const director = startRun(db, {taskId: 'director', role: 'director', provider: 'claude', startedAt: '2026-11-23T11:00:00.000Z'});
  const vieja = startRun(db, {taskId: tarea.id, role: 'revisor', provider: 'claude'});
  finishRun(db, vieja.id, 'done', 'ok');
  acquire(db, obrero.id, tarea.id, ['Content/Maps/L_Ring.umap', 'Source/Juego/Camara.cpp']);
  const lista = agentes(db);
  assert.deepEqual(lista.map(a => a.runId), [director.id, obrero.id], 'la más reciente primero');
  const [d, o] = lista;
  assert.deepEqual([d.nombre, d.color, d.taskId, d.titulo], ['Director', colores[0], 'director', '']);
  assert.equal(o.titulo, 'Bajar la cámara');
  assert.equal(o.nombre, nombreDe({id: obrero.id, taskId: tarea.id, role: 'implementacion'}));
  assert.deepEqual(o.archivos, ['Content/Maps/L_Ring.umap', 'Source/Juego/Camara.cpp']);
  assert.equal(o.desde, '2026-11-23T10:00:00.000Z');
  assert.equal(o.ahora, 'Implementando');
  const http = await requestJson(server, 'GET', '/vivo/agentes');
  assert.equal(http.status, 200);
  assert.deepEqual(await http.json(), lista);
  assert.equal((await requestJson(server, 'GET', '/vivo/agentes', undefined, 'x')).status, 401);
});

test('quien espera recibe el toque en cuanto se publica', async () => {
  const espera = desde(1e9, 5_000);
  publicar({runId: 'r1', nivel: '/Game/L_Uno', texto: 'mueve la cámara', actores: [], mas: 0});
  const {toques} = await espera;
  assert.equal(toques.length, 1);
  assert.equal(toques[0].texto, 'mueve la cámara');
});
test('desde n devuelve al momento lo publicado después de n', async () => {
  const n = publicar({runId: 'r1', nivel: '/Game/L_Uno', texto: 'uno', actores: [], mas: 0});
  publicar({runId: 'r1', nivel: '/Game/L_Uno', texto: 'dos', actores: [], mas: 0});
  const t0 = Date.now(), r = await desde(n, 5_000);
  assert.ok(Date.now() - t0 < 100);
  assert.deepEqual(r.toques.map(x => x.texto), ['dos']);
  assert.equal(r.n, n + 1);
});
test('sin toques, la espera vuelve vacía al cumplirse', async () => {
  const {n, toques} = await desde(999_999, 50);
  assert.deepEqual(toques, []);
  assert.ok(n >= 0);
});
test('un toque con 1000 actores guarda 50 y cuenta el resto', async () => {
  const actor = (i: number) => ({ruta: `/Game/L.L:A_${i}`, etiqueta: `A_${i}`, centro: [0, 0, 0] as [number, number, number], extension: [1, 1, 1] as [number, number, number]});
  const n = publicar({runId: 'r1', nivel: '/Game/L', texto: 'muchos', actores: Array.from({length: 1000}, (_, i) => actor(i)), mas: 0});
  const [t] = (await desde(n - 1, 0)).toques;
  assert.equal(t.actores.length, MAX_ACTORES);
  assert.equal(t.mas, 950);
});
test('un «desde» más viejo que la memoria devuelve lo que queda, sin fallar', async () => {
  const primero = publicar({runId: 'r', nivel: 'L', texto: '0', actores: [], mas: 0});
  for (let i = 1; i < 250; i++) publicar({runId: 'r', nivel: 'L', texto: String(i), actores: [], mas: 0});
  const {toques} = await desde(primero - 1, 0);
  assert.equal(toques.length, MEMORIA);
  assert.equal(toques.at(-1)!.texto, '249');
});
test('parar el servicio suelta las esperas abiertas', async () => {
  const t0 = Date.now(), espera = desde(1e9, 20_000);
  soltarEsperas();
  assert.deepEqual((await espera).toques, []);
  assert.ok(Date.now() - t0 < 100);
});
test('POST /vivo/toque recorta el texto, valida runId; GET /vivo/toques acota la espera', async t => {
  const {server} = await fixture(t);
  const ok = await requestJson(server, 'POST', '/vivo/toque', {runId: 'r9', nivel: '/Game/L', texto: 'x'.repeat(500), actores: []});
  assert.equal(ok.status, 201);
  const {n} = await ok.json();
  const leido = await (await requestJson(server, 'GET', `/vivo/toques?desde=${n - 1}&espera=0`)).json();
  assert.equal(leido.toques[0].texto.length, MAX_TEXTO);
  assert.equal(leido.toques[0].runId, 'r9');
  const malo = await requestJson(server, 'POST', '/vivo/toque', {runId: 7, nivel: 'L', texto: 'x', actores: []});
  assert.equal(malo.status, 400);
  assert.deepEqual(await malo.json(), {error: 'invalid_run'});
  assert.equal(esperaDe('600'), ESPERA_MAX_MS);
  assert.equal(esperaDe(null), 0);
  assert.equal((await requestJson(server, 'GET', '/vivo/toques?desde=0', undefined, 'x')).status, 401);
});
