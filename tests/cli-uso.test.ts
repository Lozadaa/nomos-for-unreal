import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cliPath } from './cli-helpers.ts';
import { removeDir } from './remove-dir.ts';

// una opción que la orden no conoce da su uso en español, no el «Unknown option» de Node (no hace falta el servicio)
test('una opción mala en tablero, galeria, operacion y team da el uso de la orden en español', () => {
  const root = mkdtempSync(join(tmpdir(), 'nomos-uso-')), data = join(root, '.nomos');
  try {
    for (const [args, uso] of [
      [['tablero', 'listar', '--rara'], /Uso: nomos tablero/],
      [['galeria', 'listar', '--rara'], /Uso: nomos galeria/],
      [['operacion', '--rara', 'si'], /Uso: nomos operacion/],
      [['team', 'invitar', 'ana', '--rara'], /Uso: nomos team/],
      [['team', 'tarea', '--rara', 'x'], /Uso: nomos team/],
      [['team', 'recado', '--rara'], /Uso: nomos team/],
    ] as [string[], RegExp][]) {
      const r = spawnSync(process.execPath, [cliPath, ...args, '--data', data], {encoding: 'utf8'});
      assert.equal(r.status, 1, args.join(' '));
      assert.match(r.stderr, /No conozco la opción --rara\./, args.join(' '));
      assert.match(r.stderr, uso, args.join(' '));
      assert.doesNotMatch(r.stderr, /Unknown option/, args.join(' '));
    }
  } finally { removeDir(root); }
});
