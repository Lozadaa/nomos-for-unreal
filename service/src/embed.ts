import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gameSkills, nomosSkills } from './skills-install.ts';

/** Hito 30: Nomos viaja dentro del repo del juego (`Tools/Nomos`, `.claude/skills`, envoltorios y sección en CLAUDE.md). */
const own = resolve(import.meta.dirname, '..', '..');
// jam 2026-11-10: con la semilla, un Nomos embebido también puede hacer `nomos nuevo`
const parts = ['service', 'panel/dist', 'plantillas', 'scripts/instalar-arranque.ps1', 'scripts/unirse.ps1', 'scripts/unirse.sh', 'package.json', 'LICENSE'];
const compilado = /[\\/]__pycache__([\\/]|$)|\.pyc$/i;
/** Lo que el juego deja fuera de Git: los datos de Nomos y el Python compilado. */
export const ignorados = ['.nomos/', '__pycache__/', '*.pyc'];
export const embeddedSkills = ['nomos', ...gameSkills];
/** El plugin de editor de Unreal viaja a `Plugins/NomosLive`; lo que compila el juego no va a Git. */
export const pluginIgnorado = ['Plugins/NomosLive/Binaries/', 'Plugins/NomosLive/Intermediate/'];
export const claudeSection = `## Nomos

Nomos for Unreal viaja en este repo: servicio y panel en \`Tools/Nomos/\` (versión en \`Tools/Nomos/VERSION\`), skills en \`.claude/skills/\`.
- \`/nomos\` carga la skill del director: «levanta el entorno», «/nomos estado», «/nomos cerrar».
- Donde la skill dice \`nomos …\`, usa el envoltorio de la raíz: \`.\\nomos.cmd …\` (PowerShell/cmd) o \`./nomos.sh …\` (Git Bash); ejecutan \`node Tools/Nomos/service/src/cli.ts …\`.
- Arranque: \`nomos start --data .nomos\`; \`nomos doctor --data .nomos\` dice qué falta (Git, Node ≥ 25, Claude Code, Unreal).
- \`.nomos/\` son datos locales de cada persona y quedan fuera de Git.
- No edites \`Tools/Nomos/\` a mano: se renueva con \`nomos embed <juego> --update\` desde el repo de Nomos.
`;

/** Copia Nomos al juego; no hace commit. Sin `update`, un `Tools/Nomos` existente es un error. */
export function embed(game: string, {update = false, source = own, skills = nomosSkills} = {}): string[] {
  const tools = join(game, 'Tools', 'Nomos');
  if (existsSync(tools) && !update) throw new Error('Tools/Nomos ya existe: usa --update');
  if (!existsSync(join(source, 'panel', 'dist', 'index.html'))) throw new Error('Falta panel/dist: ejecuta npm run build en Nomos');
  rmSync(tools, {recursive: true, force: true});
  // máquina y reglas: los .pyc que deja el Python de Unreal al ejecutar service/unreal no viajan al juego (salían en su git status)
  for (const part of parts) cpSync(join(source, part), join(tools, part), {recursive: true, filter: path => !compilado.test(path)});
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {cwd: source, encoding: 'utf8', windowsHide: true}).trim();
  writeFileSync(join(tools, 'VERSION'), `${commit} ${new Date().toISOString().slice(0, 10)}\n`);
  for (const name of embeddedSkills) {
    const dest = join(game, '.claude', 'skills', name);
    rmSync(dest, {recursive: true, force: true});
    cpSync(join(skills, name), dest, {recursive: true, filter: path => !/[\/]node_modules$/.test(path) && !compilado.test(path)});
  }
  const plugin = join(source, 'plugin', 'NomosLive'), conPlugin = existsSync(plugin);
  if (conPlugin) {
    const dest = join(game, 'Plugins', 'NomosLive');
    rmSync(dest, {recursive: true, force: true});
    cpSync(plugin, dest, {recursive: true, filter: path => !/^(Binaries|Intermediate)([\\/]|$)/.test(relative(plugin, path)) && !compilado.test(path)});
  }
  writeFileSync(join(game, 'nomos.cmd'), '@echo off\r\nnode "%~dp0Tools\\Nomos\\service\\src\\cli.ts" %*\r\n');
  writeFileSync(join(game, 'nomos.sh'), '#!/bin/sh\nexec node "$(dirname "$0")/Tools/Nomos/service/src/cli.ts" "$@"\n', {mode: 0o755});
  const claude = join(game, 'CLAUDE.md'), text = existsSync(claude) ? readFileSync(claude, 'utf8') : '';
  const section = /^## Nomos[ \t]*\r?\n[\s\S]*?(?=^## |(?![\s\S]))/m;
  writeFileSync(claude, section.test(text) ? text.replace(section, claudeSection + '\n').replace(/\n+$/, '\n')
    : (text ? text.replace(/\s*$/, '\n\n') : '') + claudeSection);
  const ignore = join(game, '.gitignore'), lines = existsSync(ignore) ? readFileSync(ignore, 'utf8') : '';
  const faltan = [...ignorados, ...(conPlugin ? pluginIgnorado : [])].filter(l => !lines.split(/\r?\n/).some(x => x.trim().replace(/^\//, '') === l || l === '.nomos/' && /^\/?\.nomos\/?$/.test(x.trim())));
  if (faltan.length) writeFileSync(ignore, (lines ? lines.replace(/\s*$/, '\n') : '') + faltan.join('\n') + '\n');
  return ['Tools/Nomos', ...embeddedSkills.map(name => `.claude/skills/${name}`), ...(conPlugin ? ['Plugins/NomosLive'] : []), 'nomos.cmd', 'nomos.sh', 'CLAUDE.md', '.gitignore'];
}

/** `nomos embed <juego> [--update]`. */
export function embedCli(argv: string[]): boolean {
  if (argv[0] !== 'embed') return false;
  const {values, positionals} = parseArgs({args: argv.slice(1), allowPositionals: true,
    options: {update: {type: 'boolean', default: false}, data: {type: 'string'}}});
  if (positionals.length !== 1) throw new Error('Uso: nomos embed <juego> [--update]');
  const game = resolve(positionals[0]);
  if (!existsSync(game)) throw new Error(`No existe ${game}`);
  for (const path of embed(game, {update: values.update})) console.log(path);
  console.log('Listo para commit en el juego (Nomos no hace commit).');
  return true;
}
