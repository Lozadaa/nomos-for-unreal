import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
