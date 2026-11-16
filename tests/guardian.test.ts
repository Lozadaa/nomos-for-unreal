import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lockFile, stopFile, watch } from '../service/src/guardian.ts';
import { removeDir } from './remove-dir.ts';

/** `isAlive` responde con la lista; al agotarla deja `guardian.stop` (como `nomos stop`) y el guardián vuelve. */
function scripted(answers: boolean[], starts: (() => void)[] = []) {
  const dataDir = mkdtempSync(join(tmpdir(), 'nomos-guardian-'));
  const calls = {start: 0, sleeps: [] as number[], log: [] as string[]};
  const g = {dataDir,
    isAlive: async () => { if (!answers.length) writeFileSync(stopFile(dataDir), ''); return answers.shift() ?? true; },
    start: async () => { calls.start++; starts.shift()?.(); },
    sleep: async (ms: number) => { calls.sleeps.push(ms); },
    log: (line: string) => { calls.log.push(line); }};
  return {g, calls, dataDir, close: () => removeDir(dataDir)};
}

test('guardián: relanza tras tres fallos seguidos', async () => {
  const s = scripted([false, false, false, true]);
  try {
    assert.equal(await watch(s.g), 'parado');
    assert.equal(s.calls.start, 1);
    assert.equal(existsSync(lockFile(s.dataDir)), false, 'al volver suelta el cerrojo');
  } finally { s.close(); }
});

test('guardián: dos fallos y una respuesta no relanzan', async () => {
  const s = scripted([false, false, true, false, false, true]);
  try { assert.equal(await watch(s.g), 'parado'); assert.equal(s.calls.start, 0); } finally { s.close(); }
});

test('guardián: no relanza si existe guardian.stop', async () => {
  const s = scripted([false, false, false, false]);
  try {
    writeFileSync(stopFile(s.dataDir), '');
    assert.equal(await watch(s.g), 'parado');
    assert.equal(s.calls.start, 0);
  } finally { s.close(); }
});

test("guardián: un segundo guardián devuelve 'ocupado' mientras el pid del cerrojo vive; si murió, lo toma", async () => {
  const s = scripted([true]);
  try {
    writeFileSync(lockFile(s.dataDir), String(process.ppid));   // otro proceso vivo (quien lanzó esta prueba)
    assert.equal(await watch(s.g), 'ocupado');
    assert.equal(readFileSync(lockFile(s.dataDir), 'utf8'), String(process.ppid), 'no toca el cerrojo ajeno');
    const dead = spawnSync(process.execPath, ['-e', ''], {windowsHide: true}).pid!;
    writeFileSync(lockFile(s.dataDir), String(dead));
    assert.equal(await watch(s.g), 'parado');
  } finally { s.close(); }
});

test('guardián: si start falla, vuelve a intentarlo con espera creciente y una línea de log por intento', async () => {
  const boom = () => { throw new Error('puerto ocupado'); };
  const s = scripted([false, false, false, true], [boom, boom, boom, boom, boom, boom]);
  try {
    assert.equal(await watch({...s.g, intervalMs: 1}), 'parado');
    assert.equal(s.calls.start, 7);
    assert.deepEqual(s.calls.sleeps.filter(ms => ms > 1), [10_000, 20_000, 40_000, 80_000, 160_000, 300_000]);
    assert.equal(s.calls.log.length, 7);
    assert.match(s.calls.log[0], /no arrancó \(intento 1\): puerto ocupado; reintento en 10 s/);
    assert.match(s.calls.log[6], /relanzado \(intento 7\)/);
  } finally { s.close(); }
});

test('guardián de verdad: matar el servicio de esta prueba y /health vuelve en menos de 60 s', {timeout: 120_000}, async t => {
  const {cli, cliFixture} = await import('./cli-helpers.ts');
  const {readServiceInfo, isAlive} = await import('../service/src/service-info.ts');
  const {killTree} = await import('../service/src/orphans.ts');
  const {guardianPid} = await import('../service/src/guardian.ts');
  const {dataDir, port} = await cliFixture(t);   // su after hace `stop`, que también cierra el guardián
  assert.equal(cli(dataDir, 'start', '--port', String(port), '--no-open', '--guardian').status, 0);
  for (const end = Date.now() + 30_000; !guardianPid(dataDir) && Date.now() < end;) await new Promise(r => setTimeout(r, 100));
  const first = readServiceInfo(dataDir)!;
  killTree(first.pid);                             // el servidor que lanzó esta prueba
  const killed = Date.now();
  let back = false;
  while (!back && Date.now() - killed < 60_000) {
    await new Promise(r => setTimeout(r, 500));
    const info = readServiceInfo(dataDir);
    back = !!info && info.pid !== first.pid && await isAlive(info);
  }
  assert.ok(back, 'el guardián no lo relanzó en 60 s');
  assert.equal(readServiceInfo(dataDir)!.port, port, 'mismo puerto');
});
