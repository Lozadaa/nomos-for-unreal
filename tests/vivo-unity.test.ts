import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pasoUnity, unityCli, vivoDirUnity } from '../service/src/unity/vivo.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { motorDe, versionUnity } from '../service/src/motor.ts';
import { projectInfo, requireGameProject } from '../service/src/project-root.ts';
import { findUproject } from '../service/src/editor/caliente.ts';
import { abrirEnUnreal } from '../service/src/abrir-unreal.ts';
import { freePort } from './cli-helpers.ts';
import { removeDir } from './remove-dir.ts';

const cli = join(import.meta.dirname, '..', 'service', 'src', 'cli.ts');
/** Proyecto de Unity de mentira: solo lo que lo delata (ProjectSettings/ProjectVersion.txt). */
function unity() {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-unity-'));
  mkdirSync(join(dir, 'ProjectSettings'));
  writeFileSync(join(dir, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.32f1\nm_EditorVersionWithRevision: 6000.0.32f1 (b2e806cf271c)\n');
  return dir;
}

test('motorDe: Unity por ProjectVersion.txt, Unreal por .uproject, nada en una carpeta vacía', () => {
  const u = unity(), r = mkdtempSync(join(tmpdir(), 'nomos-ue-')), vacia = mkdtempSync(join(tmpdir(), 'nomos-nada-'));
  try {
    writeFileSync(join(r, 'Juego.uproject'), '{"EngineAssociation":"5.9"}');
    assert.equal(motorDe(u), 'unity');
    assert.equal(versionUnity(u), '6000.0.32f1');
    assert.equal(motorDe(r), 'unreal');
    assert.equal(versionUnity(r), null);
    assert.equal(motorDe(vacia), null);
    assert.deepEqual(projectInfo(join(r, '.nomos')), {name: 'Juego', uproject: 'Juego.uproject', motor: 'unreal', version: '5.9'});
    const nombre = u.split(/[\\/]/).pop();
    assert.deepEqual(projectInfo(join(u, '.nomos')), {name: nombre, uproject: null, motor: 'unity', version: '6000.0.32f1'});
  } finally { removeDir(u); removeDir(r); removeDir(vacia); }
});

test('en un proyecto de Unity, lo que solo vale para Unreal responde solo_unreal', async () => {
  const u = unity();
  try {
    assert.throws(() => findUproject(u), /solo_unreal/);
    assert.throws(() => abrirEnUnreal(join(u, '.nomos'), () => 1), /solo_unreal/);
    await assert.rejects(requireGameProject(u), /solo_unreal/);
  } finally { removeDir(u); }
});

test('nomos start arranca en un proyecto de Unity: /status dice unity y POST /messages funciona', async () => {
  const u = unity(), port = String(await freePort());
  const nomos = (...args: string[]) => spawnSync(process.execPath, [cli, ...args, '--data', join(u, '.nomos')], {cwd: u, encoding: 'utf8', windowsHide: true, timeout: 60_000});
  mkdirSync(join(u, '.nomos'));
  // Unreal no hace falta en un proyecto de Unity: aquí apunta a un motor que no existe
  writeFileSync(join(u, '.nomos', 'config.json'), JSON.stringify({unrealPath: join(u, 'no-existe', 'UnrealEditor-Cmd.exe')}));
  const started = spawnSync(process.execPath, [cli, 'start', '--no-open', '--no-guardian', '--port', port, '--data', join(u, '.nomos')],
    {cwd: u, encoding: 'utf8', windowsHide: true, timeout: 60_000});
  try {
    assert.equal(started.status, 0, started.stderr);
    const {token} = JSON.parse(readFileSync(join(u, '.nomos', 'service.json'), 'utf8'));
    const call = (path: string, body?: object) => fetch(`http://127.0.0.1:${port}${path}`, {method: body ? 'POST' : 'GET',
      headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: body && JSON.stringify(body)});
    const status = await call('/status');
    assert.equal(status.status, 200);
    const {project} = await status.json();
    assert.equal(project.motor, 'unity');
    assert.equal(project.version, '6000.0.32f1');
    assert.equal((await call('/messages', {text: 'hola', origin: 'unity'})).status, 201);
  } finally {
    const stop = nomos('stop');
    if (started.status === 0) assert.match(stop.stdout, /DETENIDO/, stop.stderr);
    removeDir(u);
  }
});

const pasoCs = 'using UnityEditor;\npublic static class Paso\n{\n    public static void Ejecutar() { }\n}\n';
const pasosEn = (u: string) => { const d = join(u, 'Assets', 'Editor', 'NomosPasos'); return existsSync(d) ? readdirSync(d) : []; };

test('unity paso sin latido: editor_cerrado en menos de 5 s y ningún .cs nuevo en Assets/', async () => {
  const u = unity();
  try {
    writeFileSync(join(u, 'mover.cs'), pasoCs);
    const t0 = Date.now();
    await assert.rejects(pasoUnity(u, join(u, 'mover.cs'), {runId: 'r1', texto: 'prueba'}), /editor_cerrado/);
    assert.ok(Date.now() - t0 < 5000);
    assert.deepEqual(pasosEn(u), []);
  } finally { removeDir(u); }
});

test('unity paso con latido: copia el script como Paso_<id> y el trabajo lleva clase, runId y texto', async () => {
  const u = unity(), cola = vivoDirUnity(u);
  try {
    writeFileSync(join(u, 'mover.cs'), pasoCs);
    mkdirSync(cola, {recursive: true});
    writeFileSync(join(cola, 'latido.json'), JSON.stringify({pid: process.pid, en: Date.now() / 1000}));
    let visto: any = null, cs = '';
    const consumidor = (async () => {
      for (let i = 0; i < 100 && !visto; i++, await sleep(20)) {
        const [f] = existsSync(join(cola, 'entrada')) ? readdirSync(join(cola, 'entrada')).filter(n => n.endsWith('.json')) : [];
        if (!f) continue;
        visto = JSON.parse(readFileSync(join(cola, 'entrada', f), 'utf8'));
        cs = readFileSync(join(u, 'Assets', 'Editor', 'NomosPasos', `${visto.clase}.cs`), 'utf8');
        rmSync(join(cola, 'entrada', f));
        mkdirSync(join(cola, 'salida'), {recursive: true});
        writeFileSync(join(cola, 'salida', `${visto.id}.json`), JSON.stringify({ok: true, salida: '', error: null, ms: 9}));
      }
    })();
    const r = await pasoUnity(u, join(u, 'mover.cs'), {runId: 'r1', texto: 'baja la cámara'});
    await consumidor;
    assert.equal(r.ok, true);
    assert.equal(visto.clase, `Paso_${visto.id}`);
    assert.match(visto.clase, /^Paso_[0-9a-f]{32}$/);
    assert.deepEqual([visto.runId, visto.texto], ['r1', 'baja la cámara']);
    assert.match(cs, new RegExp(`public static class ${visto.clase}\\b`));
    assert.doesNotMatch(cs, /class Paso\s*\n/);
  } finally { removeDir(u); }
});

test('unity paso: un script sin `class Paso` con Ejecutar se rechaza antes de tocar Assets/', async () => {
  const u = unity(), cola = vivoDirUnity(u);
  try {
    writeFileSync(join(u, 'malo.cs'), 'public static class Otra { public static void Hacer() {} }');
    mkdirSync(cola, {recursive: true});
    writeFileSync(join(cola, 'latido.json'), JSON.stringify({pid: process.pid, en: Date.now() / 1000}));
    await assert.rejects(pasoUnity(u, join(u, 'malo.cs'), {runId: 'r1', texto: 'x'}), /class Paso/);
    assert.deepEqual(pasosEn(u), []);
  } finally { removeDir(u); }
});

test('nomos unity paso sin --texto: error de uso que nombra --texto', async () => {
  await assert.rejects(unityCli(['unity', 'paso', 'mover.cs']), /--texto/);
  assert.equal(await unityCli(['status']), false, 'otra orden no es esta');
});

test('nomos unity probar encola una prueba y devuelve su resultado', async () => {
  const u = unity(), cola = vivoDirUnity(u);
  const {execFile} = await import('node:child_process');
  const probar = (...args: string[]) => new Promise<{code: number; stdout: string}>(r => execFile(process.execPath,
    [cli, 'unity', 'probar', ...args, '--proyecto', u, '--data', join(u, '.nomos')], {cwd: u, windowsHide: true, timeout: 60_000},
    (e, stdout) => r({code: e ? Number((e as any).code ?? 1) : 0, stdout})));
  const ultima = (s: string) => JSON.parse(s.trim().split('\n').at(-1)!);
  try {
    // sin latido: el editor está cerrado
    const cerrado = await probar();
    assert.equal(cerrado.code, 1);
    assert.deepEqual(ultima(cerrado.stdout), {ok: false, error: 'editor_cerrado'});

    mkdirSync(cola, {recursive: true});
    writeFileSync(join(cola, 'latido.json'), JSON.stringify({pid: process.pid, en: Date.now() / 1000}));
    let visto: any = null;
    const consumidor = (async () => {
      for (let i = 0; i < 300 && !visto; i++, await sleep(20)) {
        const [f] = existsSync(join(cola, 'entrada')) ? readdirSync(join(cola, 'entrada')).filter(n => n.endsWith('.json')) : [];
        if (!f) continue;
        visto = JSON.parse(readFileSync(join(cola, 'entrada', f), 'utf8'));
        rmSync(join(cola, 'entrada', f));
        mkdirSync(join(cola, 'salida'), {recursive: true});
        writeFileSync(join(cola, 'salida', `${visto.id}.json`), JSON.stringify({ok: false, errores: ['NullReferenceException: x'], objetos: {Tablero: true}, ms: 5100}));
      }
    })();
    const r = await probar('--segundos', '5', '--objeto', 'Tablero');
    await consumidor;
    assert.deepEqual([visto.tipo, visto.segundos, visto.objetos, visto.clase], ['prueba', 5, ['Tablero'], undefined]);
    assert.equal(visto.texto, 'Pruebo el juego 5 s');
    assert.equal(r.code, 1);
    assert.deepEqual(ultima(r.stdout), {ok: false, prueba: true, ms: 5100, errores: ['NullReferenceException: x'], objetos: {Tablero: true}});
  } finally { removeDir(u); }
});
