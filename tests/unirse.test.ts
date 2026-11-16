import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { removeDir } from './remove-dir.ts';
import { equipoFixture, ghFake } from './equipo-helpers.ts';

/**
 * Alta de una persona: `nomos team invitar` (quien invita) y scripts/unirse.ps1 | unirse.sh (quien entra), con `gh`, `git`,
 * `nomos` y un `node` viejo falsos en el PATH de la prueba. Nada llama a GitHub ni instala nada.
 */
const herramienta = join(import.meta.dirname, 'fakes', 'herramienta.ts'), scripts = join(import.meta.dirname, '..', 'scripts');
const posix = (p: string) => p.replaceAll('\\', '/');
const win = process.platform === 'win32';
// Git Bash «crudo» (usr/bin): el de bin/ antepone su propio git al PATH y taparía el falso
const bash = win ? ['C:/Program Files/Git/usr/bin/bash.exe'].find(existsSync) : 'bash';
const powershell = win ? 'powershell.exe' : undefined;

function juego() {
  const root = mkdtempSync(join(tmpdir(), 'nomos-unirse-')), bin = join(root, 'bin'), viejo = join(root, 'node-viejo');
  const dir = join(root, 'juego'), destino = join(dir, 'Tools', 'Nomos', 'scripts');
  for (const d of [bin, viejo, destino]) mkdirSync(d, {recursive: true});
  for (const s of ['unirse.sh', 'unirse.ps1']) copyFileSync(join(scripts, s), join(destino, s));
  const wrap = (where: string, name: string, script: string, tool: string) => {
    writeFileSync(join(where, name), `#!/bin/sh\nexec "${posix(process.execPath)}" "${posix(script)}" ${tool} "$@"\n`); chmodSync(join(where, name), 0o755);
    writeFileSync(join(where, `${name}.cmd`), `@"${process.execPath}" "${script}" ${tool} %*\r\n`);
  };
  wrap(bin, 'gh', ghFake, ''); wrap(bin, 'git', herramienta, 'git'); wrap(viejo, 'node', herramienta, 'node');
  writeFileSync(join(dir, 'nomos.sh'), `#!/bin/sh\nexec "${posix(process.execPath)}" "${posix(herramienta)}" nomos "$@"\n`); chmodSync(join(dir, 'nomos.sh'), 0o755);
  writeFileSync(join(dir, 'nomos.cmd'), `@"${process.execPath}" "${herramienta}" nomos %*\r\n`);
  const files = {gh: join(root, 'gh.json'), ghLog: join(root, 'gh.jsonl'), tools: join(root, 'tools.jsonl'), nomos: join(root, 'nomos.json')};
  const run = (shell: 'sh' | 'ps', nombre: string, frente: string, extra: Record<string, string> = {}, nodeViejo = false) => {
    const path = [...nodeViejo ? [viejo] : [], bin, ...(win && shell === 'sh' ? ['C:\\Program Files\\Git\\usr\\bin'] : []), process.env.PATH].join(delimiter);
    const env = {...process.env, PATH: path, Path: path, FAKE_GH_STATE: files.gh, FAKE_GH_LOG: files.ghLog, FAKE_GH_USER: 'german', FAKE_GH_INVITE: 'estudio/juego',
      FAKE_TOOLS_LOG: files.tools, FAKE_NOMOS_STATE: files.nomos, ...extra};
    const [cmd, args] = shell === 'sh' ? [bash!, [join(destino, 'unirse.sh'), '--nombre', nombre, '--frente', frente]]
      : [powershell!, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(destino, 'unirse.ps1'), '-Nombre', nombre, '-Frente', frente]];
    return spawnSync(cmd, args, {cwd: dir, env, encoding: 'utf8', timeout: 300_000, windowsHide: true});
  };
  const lines = (file: string) => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  return {root, dir, run, nomos: () => JSON.parse(readFileSync(files.nomos, 'utf8')), ghCalls: () => lines(files.ghLog), tools: () => lines(files.tools),
    close: () => removeDir(root)};
}

for (const shell of ['sh', 'ps'] as const) {
  const skip = shell === 'sh' ? !bash && 'sin bash' : !powershell && 'PowerShell solo en Windows';
  test(`unirse.${shell === 'sh' ? 'sh' : 'ps1'}: con todo instalado acepta la invitación, se une, enciende GitHub, arranca y acaba con tres líneas`, {skip}, () => {
    const j = juego();
    try {
      const r = j.run(shell, 'Ana María', 'UI');
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.deepEqual(r.stdout.trim().split(/\r?\n/).slice(-3), ['En el equipo contigo: Richard (combate)', 'Panel: http://127.0.0.1:8780/#token=prueba',
        'Ya puedes pedir tu primera tarea']);
      assert.match(r.stdout, /Invitación a estudio\/juego aceptada/);
      assert.deepEqual(j.nomos(), {team: {name: 'Ana María', frente: 'UI', github: 'german'}, github: true, starts: 1, peers: [{name: 'Richard', frente: 'combate'}]});
      const patches = j.ghCalls().filter(c => c.args.includes('PATCH')).map(c => c.args.at(-1));
      // sin «/» delante: Git Bash convertiría `/user/...` en una ruta de Windows
      assert.deepEqual(patches, ['user/repository_invitations/77'], 'solo la invitación de este repo');
      assert.ok(j.tools().some(t => t.tool === 'git' && t.args.join(' ') === 'lfs pull'));
    } finally { j.close(); }
  });

  test(`unirse.${shell === 'sh' ? 'sh' : 'ps1'}: con Node viejo para y dice qué instalar, sin tocar el equipo`, {skip}, () => {
    const j = juego();
    try {
      const r = j.run(shell, 'Ana', 'UI', {}, true);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /Falta lo necesario para unirte:\r?\n {2}- instala Node 25 o más reciente \(tienes v24\.11\.0\): https:\/\/nodejs\.org/);
      assert.deepEqual(j.tools().filter(t => t.tool === 'nomos'), []);
      assert.equal(j.ghCalls().some(c => c.args.includes('PATCH')), false);
    } finally { j.close(); }
  });

  test(`unirse.${shell === 'sh' ? 'sh' : 'ps1'}: sin sesión de gh, sin Claude Code ni Unreal lo lista todo y para`, {skip}, () => {
    const j = juego();
    try {
      const r = j.run(shell, 'Ana', 'UI', {FAKE_GH_AUTH: 'off', FAKE_FALTA: 'claude,unreal,lfs'});
      assert.equal(r.status, 1, r.stdout + r.stderr);
      for (const want of ['instala Git LFS', 'inicia sesión en GitHub: gh auth login', 'instala Claude Code', 'instala el Unreal Engine'])
        assert.ok(r.stdout.includes(want), `falta «${want}» en:\n${r.stdout}`);
      assert.deepEqual(j.tools().filter(t => t.tool === 'nomos').map(t => t.args[0]), ['doctor']);
    } finally { j.close(); }
  });

  test(`unirse.${shell === 'sh' ? 'sh' : 'ps1'}: ejecutado dos veces no duplica ni pisa el nombre y el frente ya puestos`, {skip}, () => {
    const j = juego();
    try {
      assert.equal(j.run(shell, 'Ana', 'UI').status, 0);
      const r = j.run(shell, 'Otra', 'audio');
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /Ya estabas en el equipo como Ana \(UI\); lo dejo así\./);
      assert.deepEqual(j.nomos().team, {name: 'Ana', frente: 'UI', github: 'german'});
      assert.equal(j.ghCalls().filter(c => c.args.includes('PATCH')).length, 1, 'la invitación se acepta una vez');
      assert.deepEqual(j.tools().filter(t => t.tool === 'nomos' && t.args[1] === 'init').map(t => t.args[t.args.indexOf('--name') + 1]), ['Ana', 'Ana']);
    } finally { j.close(); }
  });
}

test('team invitar: invita, asegura las etiquetas, apunta a la persona como invitada e imprime la línea con repo, nombre y frente', () => {
  const f = equipoFixture({invitados: []});
  try {
    const r = f.run('team', 'invitar', 'german', '--frente', 'UI y menús', '--nombre', "German O'Neil");
    assert.equal(r.status, 0, r.stderr);
    const [aviso, windows, unix] = r.stdout.trim().split(/\r?\n/);
    assert.equal(aviso, 'Invitación enviada a @german en estudio/juego. Mándale esta línea:');
    assert.equal(windows, "gh repo clone estudio/juego; cd juego; powershell -ExecutionPolicy Bypass -File Tools/Nomos/scripts/unirse.ps1 -Nombre 'German O''Neil' -Frente 'UI y menús'");
    assert.equal(unix, "(en Mac o Linux: gh repo clone estudio/juego && cd juego && bash Tools/Nomos/scripts/unirse.sh --nombre 'German O'\\''Neil' --frente 'UI y menús')");
    const gh = f.gh();
    assert.deepEqual(gh.invited, ['german']);
    assert.ok(['nomos', 'P1', 'P2', 'P3', 'apurar', 'parar', 'area:ui', 'area:audio'].every(l => gh.labels.some(([name]) => name === l)));
    const team = JSON.parse(readFileSync(join(f.dataDir, 'config.json'), 'utf8')).team;
    assert.deepEqual(team.invitados.map((i: any) => [i.github, i.nombre, i.frente]), [['german', "German O'Neil", 'UI y menús']]);
    assert.equal(team.name, 'Richard', 'no toca lo demás del equipo');
    // repetirla no duplica la invitada
    assert.equal(f.run('team', 'invitar', 'german', '--frente', 'UI').status, 0);
    assert.equal(JSON.parse(readFileSync(join(f.dataDir, 'config.json'), 'utf8')).team.invitados.length, 1);
  } finally { f.close(); }
});

test('team quitar la marca fuera sin revocar GitHub (da la orden); team github on|off enciende la sincronización', () => {
  const f = equipoFixture();
  try {
    const r = f.run('team', 'quitar', 'German');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'German queda fuera del equipo en tu ficha. No le quito el acceso a GitHub; para hacerlo: gh api -X DELETE repos/estudio/juego/collaborators/german');
    const config = () => JSON.parse(readFileSync(join(f.dataDir, 'config.json'), 'utf8'));
    assert.deepEqual([config().team.fuera, config().team.invitados], [['German', 'german'], []]);
    writeFileSync(join(f.root, 'que.md'), 'x');
    assert.match(f.run('team', 'tarea', '--para', 'German', '--title', 'X', '--file', join(f.root, 'que.md')).stderr, /No conozco a German/);
    assert.match(f.run('team', 'quitar', 'Richard').stderr, /nomos team leave/);
    assert.deepEqual(f.calls(), [], 'quitar no llama a GitHub');
    assert.equal(f.run('team', 'github', 'on').status, 0);
    assert.deepEqual(config().github, {enabled: true});
    assert.equal(f.run('team', 'github', 'off').status, 0);
    assert.deepEqual(config().github, {enabled: false});
  } finally { f.close(); }
});
