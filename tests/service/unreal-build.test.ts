import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUnrealCmd } from '../../service/src/adapters/unreal-cmd.ts';
import { spawn } from 'node:child_process';
import { buildCookRun, buildEditorTarget } from '../../service/src/adapters/unreal-build.ts';
import { cerrarEditorPropio, editoresDe } from '../../service/src/editor/propio.ts';
import { waitFor } from './wait.ts';
import { removeDir } from '../remove-dir.ts';

const fakeCmd = join(import.meta.dirname, '..', 'fakes', 'unreal-cmd.mjs');
const fakeBuild = join(import.meta.dirname, '..', 'fakes', 'unreal-build.mjs');
const uproject = 'C:/Unreal Projects/Juego Prueba/Juego.uproject';
// el cierre del editor propio se prueba aparte: aquí no lista los procesos del PC
const build = {bin: process.execPath, baseArgs: [fakeBuild], cerrarEditor: async () => 0};

test('render quita -NullRHI y fija la resolución; sin render el modo por lotes no cambia', async () => {
  process.env.NOMOS_FAKE = 'ok';
  const cmd = createUnrealCmd({bin: process.execPath, baseArgs: [fakeCmd]});
  const batch = (await cmd.runPython(uproject, 'x.py')).reportJson!.args as string[];
  assert.ok(batch.includes('-NullRHI'));
  assert.ok(!batch.some(a => a.startsWith('-ResX')));
  const shown = (await cmd.runPython(uproject, 'x.py', {}, 5000, {render: {width: 1280, height: 720}})).reportJson!.args as string[];
  assert.ok(!shown.includes('-NullRHI'));
  for (const arg of ['-ResX=1280', '-ResY=720', '-windowed', '-ForceRes', '-unattended']) assert.ok(shown.includes(arg), arg);
});

test('máquina: un -game de Nomos lleva su propio -abslog y no se frena en segundo plano; dos lanzamientos, dos logs', async () => {
  process.env.NOMOS_FAKE = 'ok';
  const cmd = createUnrealCmd({bin: process.execPath, baseArgs: [fakeCmd]});
  const game = async () => (await cmd.runPython(uproject, 'x.py', {}, 5000, {render: {width: 1280, height: 720}})).reportJson!.args as string[];
  const [a, b] = [await game(), await game()];
  for (const args of [a, b]) {
    assert.ok(args.includes('-ini:EditorSettings:[/Script/UnrealEd.EditorPerformanceSettings]:bThrottleCPUWhenNotForeground=False'));
    assert.match(args.find(x => x.startsWith('-abslog='))!, /juego-nomos-unreal-.+\.log$/);
  }
  assert.notEqual(a.find(x => x.startsWith('-abslog=')), b.find(x => x.startsWith('-abslog=')));
  const batch = (await cmd.runPython(uproject, 'x.py')).reportJson!.args as string[];
  assert.ok(!batch.some(x => x.startsWith('-abslog=')), 'sin -game no cambia');
});

test('el tiempo agotado conserva el log en el error', async () => {
  process.env.NOMOS_FAKE = 'hang';
  const cmd = createUnrealCmd({bin: process.execPath, baseArgs: [fakeCmd]});
  const error = await cmd.runPython(uproject, 'x.py', {}, 1000).catch(e => e);
  assert.equal(error.message, 'unreal_timeout');
  assert.match(error.log, /LogPython/);
});

test('engineVersion lee Build.version del motor sin arrancar el editor; sin archivo, null', () => {
  const engine = mkdtempSync(join(tmpdir(), 'nomos-engine-'));
  try {
    mkdirSync(join(engine, 'Build'), {recursive: true});
    writeFileSync(join(engine, 'Build', 'Build.version'), JSON.stringify({MajorVersion: 5, MinorVersion: 8, PatchVersion: 3}));
    assert.equal(createUnrealCmd({bin: process.execPath, engineDir: engine}).engineVersion(uproject), '5.8.3');
    assert.equal(createUnrealCmd({bin: process.execPath, engineDir: join(engine, 'no')}).engineVersion(uproject), null);
  } finally { removeDir(engine); }
});

test('buildEditorTarget: éxito, y fallo con las líneas de error separadas del log completo', async () => {
  process.env.NOMOS_FAKE = 'ok';
  const ok = await buildEditorTarget(uproject, build);
  assert.equal(ok.ok, true);
  assert.match(ok.log, /JuegoEditor Win64 Development/);
  assert.ok(ok.log.includes(`-Project=${uproject}`));
  process.env.NOMOS_FAKE = 'fail';
  const failed = await buildEditorTarget(uproject, build);
  assert.equal(failed.ok, false);
  assert.equal(failed.errors.length, 400);
  assert.match(failed.errors[0], /error C2065/);
  assert.match(failed.log, /Result: Failed/);
});

test('buildEditorTarget respeta el tiempo máximo y mata el proceso', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-build-hang-')), pidFile = join(dir, 'pid');
  try {
    process.env.NOMOS_FAKE = 'hang'; process.env.NOMOS_FAKE_PID = pidFile;
    await assert.rejects(buildEditorTarget(uproject, {...build, timeoutMs: 1000}), /unreal_timeout/);
    const pid = Number(readFileSync(pidFile, 'utf8'));
    await waitFor(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 5000);
  } finally { delete process.env.NOMOS_FAKE_PID; removeDir(dir); }
});

test('buildCookRun empaqueta en outDir y devuelve el ejecutable; sin motor, unreal_missing', async () => {
  const out = mkdtempSync(join(tmpdir(), 'nomos-cook-'));
  try {
    process.env.NOMOS_FAKE = 'ok';
    const result = await buildCookRun(uproject, out, build);
    assert.equal(result.ok, true);
    assert.equal(result.exePath, join(out, 'Windows', 'Juego.exe'));
    assert.match(result.log, /BuildCookRun .*-archivedirectory=/);
    await assert.rejects(buildEditorTarget(uproject, {bin: 'C:/no/existe/Build.bat'}), /unreal_missing/);
  } finally { removeDir(out); }
});

test('máquina: Build.bat lleva -NoHotReloadFromIDE y antes cierra el editor de su copia', async () => {
  process.env.NOMOS_FAKE = 'ok';
  const orden: string[] = [];
  const result = await buildEditorTarget(uproject, {...build, cerrarEditor: async (u: string) => { orden.push(`cerrar ${u}`); return 1; }});
  assert.deepEqual(orden, [`cerrar ${uproject}`]);
  assert.match(result.log, /Running .*-Project=.*-NoHotReloadFromIDE/);
  assert.match(result.log, /Nomos cerró 1 editor de esta copia/);
});

test('máquina: RunUAT lleva -ubtargs=-NoHotReloadFromIDE', async () => {
  const out = mkdtempSync(join(tmpdir(), 'nomos-cook-'));
  try {
    process.env.NOMOS_FAKE = 'ok';
    assert.match((await buildCookRun(uproject, out, build)).log, /Running BuildCookRun .*-ubtargs=-NoHotReloadFromIDE/);
  } finally { removeDir(out); }
});

test('máquina: editoresDe elige por la ruta entera del .uproject, sin mayúsculas ni barras', () => {
  const propio = 'C:/Juegos/Elsefall-wt/r12/Elsefall.uproject';
  const lista = [
    {pid: 1, commandLine: '"C:\\UE\\UnrealEditor-Cmd.exe" "c:\\juegos\\elsefall-wt\\R12\\Elsefall.uproject" -unattended'},
    {pid: 2, commandLine: '"C:\\UE\\UnrealEditor.exe" "C:\\Juegos\\Elsefall\\Elsefall.uproject"'},            // la persona, otra copia
    {pid: 3, commandLine: '"C:\\UE\\UnrealEditor.exe" "C:\\Juegos\\Elsefall-wt\\r12b\\Elsefall.uproject"'},  // misma raíz, otra copia
    {pid: 4, commandLine: 'UnrealEditor.exe C:/Juegos/Elsefall-wt/r12/Elsefall.uproject.bak'},                     // la ruta es prefijo
    {pid: 5, commandLine: 'UnrealEditor.exe D:/copia/C:/Juegos/Elsefall-wt/r12/Elsefall.uproject'},                // la ruta es sufijo
    {pid: 6, commandLine: 'UnrealEditor-Cmd.exe -Project=C:/Juegos/Elsefall-wt/r12/Elsefall.uproject -game'},
  ];
  assert.deepEqual(editoresDe(propio, lista), [1, 6]);
  assert.deepEqual(editoresDe('C:/Juegos/Otro/Otro.uproject', lista), []);
});

test('máquina: cerrarEditorPropio cierra solo el desatendido de su copia (no el de la persona) y espera a la DLL', async () => {
  const propio = 'C:/Juegos/Juego-wt/a/Juego.uproject';
  // proceso falso creado por la prueba: es el único que se mata de verdad
  const hijo = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio: 'ignore', windowsHide: true});
  await new Promise(r => hijo.once('spawn', r));
  const vivo = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  let comprobaciones = 0;
  try {
    const cerrados = await cerrarEditorPropio(propio, {
      listar: () => [
        {pid: hijo.pid!, commandLine: `UnrealEditor-Cmd.exe "${propio}" -RenderOffscreen -unattended -nopause`},
        {pid: 999_999_1, commandLine: `UnrealEditor.exe "${propio}"`},  // la persona, mismo proyecto, sin -unattended
        {pid: 999_999_2, commandLine: 'UnrealEditor-Cmd.exe "C:/Juegos/Juego-wt/b/Juego.uproject" -unattended'},
      ],
      vivo, dllLibre: () => ++comprobaciones > 2, esperaMs: 10_000,
    });
    assert.equal(cerrados, 1);
    await waitFor(() => !vivo(hijo.pid!), 5000);
    assert.ok(comprobaciones > 2, 'esperó a que la DLL quedara libre');
    const matados: number[] = [];
    assert.equal(await cerrarEditorPropio(propio, {listar: () => [{pid: 7, commandLine: `UnrealEditor.exe "${propio}"`}],
      matar: pid => matados.push(pid), vivo: () => true, esperaMs: 100}), 0);
    assert.deepEqual(matados, []);
  } finally { if (vivo(hijo.pid!)) hijo.kill(); }
});
