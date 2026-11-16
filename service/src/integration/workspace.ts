import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile, execFileSync } from 'node:child_process';
import type { WorkerContext } from '../runner.ts';
import { readConfig } from '../config.ts';
import { targetProject } from '../handlers/asset-run.ts';

const gitEnv = {...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C'};
const gitSync = (dir: string, args: string[]) => execFileSync('git', ['-c', 'core.quotepath=false', '-C', dir, ...args],
  {encoding: 'utf8', windowsHide: true, stdio: 'pipe', env: gitEnv});
const git = (dir: string, args: string[]) => new Promise<string>((accept, reject) =>
  execFile('git', ['-c', 'core.quotepath=false', '-C', dir, ...args], {windowsHide: true, env: gitEnv, maxBuffer: 64 * 2 ** 20},
    (error, stdout, stderr) => error ? reject(new Error(String(stderr || error.message))) : accept(String(stdout))));
const z = (out: string) => out.split('\0').filter(Boolean);

/**
 * Menos vueltas: la copia de integración vuelve limpia antes de cada fusión (13 integraciones fallaron por cambios
 * locales que dejó una fusión o una recomprobación a medias). Solo actúa sobre una copia de integración: un worktree
 * enlazado (`.git` es un archivo) en `<datos>/integration/<proyecto>` y en HEAD separada. Cualquier otra ruta lanza:
 * nunca toca la copia de trabajo de una tarea ni el checkout del juego. `git clean -fd` sin `-x`: lo ignorado (la caché
 * de compilación de la recomprobación) se queda.
 */
export function limpiarCopiaDeIntegracion(path: string): void {
  const dir = resolve(path), dotGit = join(dir, '.git');
  if (basename(dirname(dir)) !== 'integration' || !existsSync(dotGit) || !statSync(dotGit).isFile())
    throw new Error(`not_integration_copy: ${dir}`);
  if (gitSync(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim() !== 'HEAD') throw new Error(`not_integration_copy: ${dir} no está en HEAD separada`);
  try { gitSync(dir, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']); gitSync(dir, ['merge', '--abort']); } catch { /* sin fusión a medias */ }
  gitSync(dir, ['reset', '--quiet', '--hard']);
  gitSync(dir, ['clean', '-fdq']);
}

/** Conflictos que no son de código, resueltos por el servicio: `docs/hecho.md` (y `docs/hecho/*.md`) se unen con las
 *  líneas de los dos lados; un PNG bajo `docs/capturas/` toma el de la rama de la tarea (`tarea`: «ours» si se fusiona
 *  main en la rama de la tarea, «theirs» si se integra la rama en main). Devuelve los conflictos que quedan. */
const hecho = /^docs\/hecho(\.md|\/[^/]+\.md)$/, captura = /^docs\/capturas\/.+\.png$/i;
export const conflictoTrivial = (file: string) => hecho.test(file) || captura.test(file);
export async function resolverConflictosTriviales(dir: string, tarea: 'ours' | 'theirs'): Promise<string[]> {
  const pendientes: string[] = [];
  const stages = new Map<string, Record<string, string>>();
  for (const record of z(await git(dir, ['ls-files', '-u', '-z']))) {
    const [meta, path] = record.split('\t'), [, sha, stage] = meta.split(' ');
    stages.set(path, {...stages.get(path), [stage]: sha});
  }
  for (const [file, s] of stages) {
    if (hecho.test(file) && s['2'] && s['3']) {
      const tmp = mkdtempSync(join(tmpdir(), 'nomos-union-'));
      try {
        const blob = async (sha?: string) => sha ? git(dir, ['cat-file', 'blob', sha]) : '';
        const [base, ours, theirs] = await Promise.all([blob(s['1']), blob(s['2']), blob(s['3'])]);
        for (const [name, text] of [['base', base], ['ours', ours], ['theirs', theirs]]) writeFileSync(join(tmp, name), text);
        // --union: sin marcas, las líneas de los dos lados (primero las de la rama objetivo); exit >0 = había choques, no error
        const merged = await new Promise<string>((accept, reject) => execFile('git', ['merge-file', '-p', '--union',
          join(tmp, 'ours'), join(tmp, 'base'), join(tmp, 'theirs')], {windowsHide: true, env: gitEnv},
          (error, stdout) => error && typeof error.code !== 'number' ? reject(error) : accept(String(stdout))));
        writeFileSync(join(dir, file), merged);
      } finally { rmSync(tmp, {recursive: true, force: true}); }
      await git(dir, ['add', '--', file]);
    } else if (captura.test(file) && s[tarea === 'ours' ? '2' : '3']) {
      await git(dir, ['checkout', `--${tarea}`, '--', file]);
      await git(dir, ['add', '--', file]);
    } else pendientes.push(file);
  }
  return pendientes;
}

/**
 * Menos vueltas: el servicio fusiona la rama objetivo en la rama de la tarea (en su worktree), en vez de devolverle
 * la tarea al worker solo para eso (`review.needs_main`, 207 avisos en Elsefall). Fusiona `origin/<main>` si existe y
 * contiene la local (en equipo es lo último publicado); si no, la local. Lo trivial (hecho.md, capturas) lo resuelve;
 * ante cualquier otro conflicto aborta la fusión entera y devuelve la lista: la copia queda como estaba.
 */
export async function fusionarMain(worktree: string, main: string): Promise<{ok: true; commit?: string} | {ok: false; conflictos: string[]}> {
  const verify = (ref: string) => git(worktree, ['rev-parse', '-q', '--verify', `${ref}^{commit}`]).then(o => o.trim(), () => null);
  const isAncestor = (a: string, b: string) => git(worktree, ['merge-base', '--is-ancestor', a, b]).then(() => true, () => false);
  const local = await verify(`refs/heads/${main}`), remote = await verify(`refs/remotes/origin/${main}`);
  const ref = remote && (!local || await isAncestor(local, remote)) ? `origin/${main}` : local ? main : null;
  if (!ref) throw new Error(`invalid_target_branch: ${main}`);
  if (await isAncestor(ref, 'HEAD')) return {ok: true};
  if ((await git(worktree, ['status', '--porcelain', '--untracked-files=no'])).trim()) return {ok: false, conflictos: []};
  try {
    await git(worktree, ['-c', 'merge.conflictStyle=diff3', 'merge', '--no-ff', '--no-edit', '-m', `Fusionar ${ref} (Nomos)`, ref]);
  } catch (error) {
    const unmerged = [...new Set(z(await git(worktree, ['diff', '--name-only', '--diff-filter=U', '-z'])))];
    const merging = await verify('MERGE_HEAD');
    if (!unmerged.length) { if (merging) await git(worktree, ['merge', '--abort']); throw error; }
    const quedan = await resolverConflictosTriviales(worktree, 'ours');
    if (quedan.length) { await git(worktree, ['merge', '--abort']); return {ok: false, conflictos: unmerged}; }
    await git(worktree, ['commit', '--no-edit', '--cleanup=strip', '--quiet']);
  }
  return {ok: true, commit: (await git(worktree, ['rev-parse', 'HEAD'])).trim()};
}

/** Nombre del proyecto del juego (su `.uproject`), o la carpeta si no hay. */
export function projectName(ctx: WorkerContext): string {
  try { return targetProject(ctx).name; } catch { return basename(ctx.projectDir); }
}
/** Rama objetivo: `config.json: targetBranch` o la rama actual del juego. */
export async function targetBranch(ctx: WorkerContext): Promise<string> {
  const configured = (readConfig(ctx.dataDir) as {targetBranch?: unknown}).targetBranch;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  const current = await ctx.git.currentBranch(ctx.projectDir);
  if (!current) throw new Error('invalid_target_branch');
  return current;
}
/** Workspace de integración del proyecto: `<dataDir>/integration/<proyecto>`, un `git worktree` en HEAD separada
 *  (la rama objetivo suele estar activa en el checkout del usuario, y Git no deja activarla dos veces).
 *  Nunca se retira con la tarea; cada integración parte de la punta de la rama objetivo. */
export async function integrationWorkspace(ctx: WorkerContext, fresh: boolean): Promise<{dir: string; branch: string; name: string}> {
  const name = projectName(ctx), branch = await targetBranch(ctx), dir = join(ctx.dataDir, 'integration', name);
  if (!existsSync(dir)) {
    mkdirSync(join(ctx.dataDir, 'integration'), {recursive: true});
    await ctx.git.worktreeAdd(ctx.projectDir, dir, branch);
  } else if (fresh) {
    // sin `.git` no es un worktree real (dobles de Git en pruebas): nada que limpiar
    if (existsSync(join(dir, '.git'))) limpiarCopiaDeIntegracion(dir);
    await ctx.git.checkout(dir, branch);
  }
  return {dir, branch, name};
}
