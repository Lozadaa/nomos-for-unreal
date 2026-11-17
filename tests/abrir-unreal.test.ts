import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirEnUnreal } from '../service/src/abrir-unreal.ts';

test('abrir en Unreal lanza el .uproject del juego y no abre dos', () => {
  const juego = mkdtempSync(join(tmpdir(), 'nomos-abrir-')), data = join(juego, '.nomos');
  mkdirSync(data);
  assert.throws(() => abrirEnUnreal(data, () => 1), /sin_uproject/);
  writeFileSync(join(juego, 'Juego.uproject'), JSON.stringify({EngineAssociation: 'no-existe'}));
  const llamadas: string[][] = [];
  const out = abrirEnUnreal(data, (exe, args) => { llamadas.push([exe, ...args]); return process.pid; });
  assert.equal(llamadas.length, 1);
  assert.ok(llamadas[0].at(-1)!.endsWith('Juego.uproject'));
  if (out.pid) assert.throws(() => abrirEnUnreal(data, () => 1), /ya_abierto/);
});
