import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { embed, embeddedSkills } from '../service/src/embed.ts';
import { removeDir } from './remove-dir.ts';

/** Nomos de mentira con lo mínimo que copia embed (y su Git), más el plugin de Unreal; un juego vacío al lado. */
function fuente(conPlugin = true) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-vivo-embed-')), source = join(root, 'nomos'), game = join(root, 'Juego');
  const file = (rel: string, text = 'x') => { mkdirSync(dirname(join(source, rel)), {recursive: true}); writeFileSync(join(source, rel), text); };
  for (const rel of ['service/src/cli.ts', 'panel/dist/index.html', 'plantillas/x.md', 'scripts/instalar-arranque.ps1', 'scripts/unirse.ps1',
    'scripts/unirse.sh', 'package.json', 'LICENSE', ...embeddedSkills.map(n => `skills/${n}/SKILL.md`)]) file(rel);
  if (conPlugin) { file('plugin/NomosLive/NomosLive.uplugin', '{}'); file('plugin/NomosLive/Binaries/x.dll'); file('plugin/NomosLive/Intermediate/y.obj'); }
  file('unity/com.nomos.live/package.json', '{"name":"com.nomos.live","version":"0.1.0"}');
  file('unity/com.nomos.live/Editor/Nomos.Live.Editor.asmdef', '{}');
  const git = (...args: string[]) => spawnSync('git', args, {cwd: source, windowsHide: true});
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('add', '-A'); git('commit', '-qm', 'nomos');
  mkdirSync(game);
  return {root, source, game, opts: {source, skills: join(source, 'skills')}, close: () => removeDir(root)};
}

test('embed lleva el plugin NomosLive a Plugins/, sin Binaries ni Intermediate, y no duplica el .gitignore', () => {
  const f = fuente();
  try {
    writeFileSync(join(f.game, 'Juego.uproject'), '{}');
    const lista = embed(f.game, f.opts);
    assert.ok(lista.includes('Plugins/NomosLive'));
    assert.ok(existsSync(join(f.game, 'Plugins/NomosLive/NomosLive.uplugin')));
    assert.ok(!existsSync(join(f.game, 'Plugins/NomosLive/Binaries')));
    assert.ok(!existsSync(join(f.game, 'Plugins/NomosLive/Intermediate')));
    // una copia anterior se borra entera (lo que ya no está en la fuente no se queda)
    writeFileSync(join(f.game, 'Plugins/NomosLive/viejo.txt'), 'x');
    embed(f.game, {...f.opts, update: true});
    assert.ok(!existsSync(join(f.game, 'Plugins/NomosLive/viejo.txt')));
    const lineas = readFileSync(join(f.game, '.gitignore'), 'utf8').split(/\r?\n/);
    for (const l of ['Plugins/NomosLive/Binaries/', 'Plugins/NomosLive/Intermediate/']) assert.equal(lineas.filter(x => x === l).length, 1, l);
    assert.ok(!existsSync(join(f.game, 'Packages')), 'un juego de Unreal no recibe el paquete de Unity');
  } finally { f.close(); }
});

test('un Nomos sin plugin/NomosLive (embebido antiguo) se salta sin error', () => {
  const f = fuente(false);
  try {
    writeFileSync(join(f.game, 'Juego.uproject'), '{}');
    assert.ok(!embed(f.game, f.opts).includes('Plugins/NomosLive'));
    assert.ok(!existsSync(join(f.game, 'Plugins')));
  } finally { f.close(); }
});

test('en un proyecto de Unity, embed lleva el paquete com.nomos.live a Packages/ y nada de Unreal', () => {
  const f = fuente();
  try {
    mkdirSync(join(f.game, 'ProjectSettings'));
    writeFileSync(join(f.game, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.32f1\n');
    const lista = embed(f.game, f.opts);
    assert.ok(lista.includes('Packages/com.nomos.live'));
    assert.ok(existsSync(join(f.game, 'Packages/com.nomos.live/package.json')));
    assert.ok(existsSync(join(f.game, 'Packages/com.nomos.live/Editor/Nomos.Live.Editor.asmdef')));
    assert.ok(!existsSync(join(f.game, 'Plugins/NomosLive')));
    assert.ok(!lista.includes('Plugins/NomosLive'));
    assert.deepEqual(readdirSync(join(f.game, '.claude', 'skills')).filter(n => n.startsWith('ue-')), []);
    assert.ok(existsSync(join(f.game, '.claude/skills/nomos/SKILL.md')));
    const ignore = readFileSync(join(f.game, '.gitignore'), 'utf8');
    assert.match(ignore, /^\.nomos\/$/m);
    assert.doesNotMatch(ignore, /NomosLive/);
    assert.match(readFileSync(join(f.game, 'CLAUDE.md'), 'utf8'), /Unity/);
    embed(f.game, {...f.opts, update: true});
    assert.ok(existsSync(join(f.game, 'Packages/com.nomos.live/package.json')), '--update lo renueva');
  } finally { f.close(); }
});

test('el paquete del repo se llama com.nomos.live, versión 0.1.0, con un solo ensamblado de editor', () => {
  const raiz = join(import.meta.dirname, '..', 'unity', 'com.nomos.live');
  const pkg = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8'));
  assert.deepEqual([pkg.name, pkg.version], ['com.nomos.live', '0.1.0']);
  const asm = JSON.parse(readFileSync(join(raiz, 'Editor', 'Nomos.Live.Editor.asmdef'), 'utf8'));
  assert.deepEqual(asm.includePlatforms, ['Editor']);
});
