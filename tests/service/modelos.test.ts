import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modelosDe, ponerModelos } from '../../service/src/modelos.ts';
import { readConfig, roleModel } from '../../service/src/config.ts';

const carpeta = () => mkdtempSync(join(tmpdir(), 'nomos-modelos-'));

test('sin config: el orquestador va con sonnet, las tareas con opus, y se elige entre los permitidos', () => {
  assert.deepEqual(modelosDe(carpeta()), {permitidos: ['sonnet', 'opus', 'haiku'], orquestador: 'sonnet', tarea: 'opus'});
});

test('elegir un modelo lo guarda en config.json sin tocar lo demás y vale para el siguiente turno', () => {
  const dir = carpeta();
  writeFileSync(join(dir, 'config.json'), JSON.stringify({team: {enabled: true}, models: {qa: 'haiku'}}));
  assert.deepEqual(ponerModelos(dir, {orquestador: 'opus'}), {permitidos: ['sonnet', 'opus', 'haiku'], orquestador: 'opus', tarea: 'opus'});
  ponerModelos(dir, {tarea: 'sonnet'});
  const guardado = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'));
  assert.deepEqual(guardado, {team: {enabled: true}, models: {qa: 'haiku', director: 'opus', implementacion: 'sonnet'}});
  assert.equal(roleModel(readConfig(dir), 'director'), 'opus');
  assert.equal(roleModel(readConfig(dir), 'implementacion'), 'sonnet');
});

test('un modelo fuera de la lista no se guarda; con modelosPermitidos ampliado, sí', () => {
  const dir = carpeta();
  assert.throws(() => ponerModelos(dir, {orquestador: 'fable'}), /no está en modelosPermitidos/);
  assert.throws(() => ponerModelos(dir, {}), /invalid_modelos/);
  writeFileSync(join(dir, 'config.json'), JSON.stringify({modelosPermitidos: ['sonnet', 'opus', 'haiku', 'fable']}));
  assert.equal(ponerModelos(dir, {orquestador: 'fable'}).orquestador, 'fable');
});
