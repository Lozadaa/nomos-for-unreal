import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorDe, colores, nombreDe, nombres } from '../service/src/vivo/identidad.ts';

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
