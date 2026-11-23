import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorDe, colores, nombreDe, nombres } from '../service/src/vivo/identidad.ts';
import { agentes } from '../service/src/vivo/agentes.ts';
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
