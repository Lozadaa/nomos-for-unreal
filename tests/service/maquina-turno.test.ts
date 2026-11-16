import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { caducaTurnoMs, conTurnoMaquina, latirTurno, pedirTurno, soltarTurno, turnoDe } from '../../service/src/machine.ts';
import { removeDir } from '../remove-dir.ts';

const conDir = (fn: (dir: string) => Promise<void> | void) => async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-maquina-'));
  try { await fn(dir); } finally { removeDir(dir); }
};
const a = {id: 'T1', titulo: 'R12 Empaquetar la demo'}, b = {id: 'T2', titulo: 'R13 Menú'};

test('máquina: dos peticiones de uat, la segunda espera con el título de la primera; al soltar entra la segunda', conDir(dir => {
  assert.deepEqual(pedirTurno('uat', a, {dir}), {concedido: true});
  assert.deepEqual(pedirTurno('uat', b, {dir}), {concedido: false, motivo: 'Empaquetando otra tarea: R12 Empaquetar la demo'});
  assert.deepEqual(pedirTurno('uat', a, {dir}), {concedido: true}, 'pedirlo otra vez siendo suyo no lo pierde');
  assert.equal(soltarTurno('uat', b, {dir}), false, 'quien no lo tiene no lo suelta');
  assert.equal(soltarTurno('uat', a, {dir}), true);
  assert.deepEqual(pedirTurno('uat', b, {dir}), {concedido: true});
  assert.equal(turnoDe('uat', {dir})?.id, 'T2');
}));

test('máquina: sin latido 90 s el turno caduca solo; con latido no', conDir(dir => {
  const t0 = 1_000_000;
  pedirTurno('uat', a, {dir, now: t0});
  assert.equal(pedirTurno('uat', b, {dir, now: t0 + caducaTurnoMs - 1000}).concedido, false);
  assert.ok(latirTurno('uat', a, {dir, now: t0 + 60_000}));
  assert.equal(pedirTurno('uat', b, {dir, now: t0 + caducaTurnoMs + 1000}).concedido, false, 'latió a los 60 s: sigue siendo suyo');
  assert.equal(turnoDe('uat', {dir, now: t0 + 60_000 + caducaTurnoMs}), null);
  assert.deepEqual(pedirTurno('uat', b, {dir, now: t0 + 60_000 + caducaTurnoMs}), {concedido: true}, 'murió sin soltarlo: entra el siguiente');
  assert.equal(latirTurno('uat', a, {dir}), false, 'el viejo ya no puede latir sobre el turno ajeno');
}));

test('máquina: el turno uat y el de editor son independientes', conDir(dir => {
  assert.ok(pedirTurno('uat', a, {dir}).concedido);
  assert.ok(pedirTurno('editor', b, {dir}).concedido);
  assert.equal(pedirTurno('editor', a, {dir}).motivo, 'Unreal abierto por otra tarea: R13 Menú');
}));

test('máquina: conTurnoMaquina espera, avisa el motivo una vez, y suelta aunque falle', conDir(async dir => {
  pedirTurno('uat', a, {dir});
  const motivos: string[] = [], orden: string[] = [];
  const segundo = conTurnoMaquina('uat', b, async () => { orden.push('b'); return 7; }, {dir, cadaMs: 20, espera: m => motivos.push(m)});
  await new Promise(r => setTimeout(r, 150));
  orden.push('suelta a');
  soltarTurno('uat', a, {dir});
  assert.equal(await segundo, 7);
  assert.deepEqual(orden, ['suelta a', 'b']);
  assert.deepEqual(motivos, ['Empaquetando otra tarea: R12 Empaquetar la demo']);
  assert.equal(turnoDe('uat', {dir}), null, 'al terminar lo suelta');
  await assert.rejects(conTurnoMaquina('uat', a, async () => { throw new Error('UAT falló'); }, {dir}), /UAT falló/);
  assert.equal(turnoDe('uat', {dir}), null, 'también si falla');
}));
