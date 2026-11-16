import { execFileSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { existsSync, lstatSync, readdirSync, renameSync, rmSync, statfsSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { readBuildInfo } from './build-info.ts';
import type { Outcome } from './checks/run.ts';

/** Hito 19, regla del usuario: «No dejes históricos de paquete anda limpiando». Solo queda `Build/Windows-actual` del proyecto. */
const GB = 1024 ** 3;
export const warnBytes = 30 * GB, packBytes = 10 * GB;
export const freeBytes = (dir: string) => { const s = statfsSync(dir); return Number(s.bavail) * Number(s.bsize); };
export const gb = (bytes: number) => (bytes / GB).toLocaleString('es-ES', {maximumFractionDigits: bytes < 10 * GB ? 1 : 0});
/** Tamaño legible para `nomos clean`: KB, MB o GB según toque (40 MB no es «0 GB»). */
export const size = (bytes: number) => bytes >= GB ? `${gb(bytes)} GB` : bytes >= 1024 ** 2 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${Math.round(bytes / 1024)} KB`;
export const diskText = (free: number) => `Disco: ${gb(free)} GB libres${free < warnBytes ? ' · ejecuta nomos clean' : ''}`;
/** Para `/status` (y `nomos status`): la unidad de la carpeta de datos, que vive en el proyecto. */
export function diskOf(dir: string | undefined): {free: number; low: boolean; text: string} | null {
  try { const free = freeBytes(dir!); return {free, low: free < warnBytes, text: diskText(free)}; } catch { return null; }
}

const fold = (p: string) => process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p);
/** ¿`inner` es `outer` o cuelga de él? */
export const within = (inner: string, outer: string) => { const rel = relative(fold(outer), fold(inner)); return rel === '' || !rel.startsWith('..') && !isAbsolute(rel); };
export const remove = (path: string) => rmSync(path, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});

/** Tamaño y fecha del cambio más reciente de una carpeta; los enlaces (y uniones de Windows) no se siguen. */
export function measure(path: string): {bytes: number; newest: number} {
  let bytes = 0, newest = 0;
  const walk = (p: string) => {
    let s; try { s = lstatSync(p); } catch { return; }
    newest = Math.max(newest, s.mtimeMs);
    if (s.isSymbolicLink()) return;
    if (!s.isDirectory()) { bytes += s.size; return; }
    for (const name of readdirSync(p)) walk(join(p, name));
  };
  walk(path);
  return {bytes, newest};
}

/** Los paquetes que deja quien empaqueta en un árbol: `Saved/StagedBuilds`, `Saved/Paquete-*` y su `Build/Windows-actual`. */
export function packagesOf(tree: string): string[] {
  const saved = join(tree, 'Saved'), list = (dir: string) => existsSync(dir) ? readdirSync(dir) : [];
  return [...list(saved).filter(n => n === 'StagedBuilds' || n.startsWith('Paquete-')).map(n => join(saved, n)),
    ...existsSync(join(tree, 'Build', 'Windows-actual')) ? [join(tree, 'Build', 'Windows-actual')] : []];
}

/** Tras copiar una build a `keep` (un `Build/Windows-actual`), fuera los paquetes del árbol de origen salvo el propio destino. */
export function cleanSource(tree: string, keep: string): string[] {
  const gone = packagesOf(tree).filter(p => !within(keep, p));
  for (const p of gone) remove(p);
  return gone;
}

/**
 * Al terminar la comprobación build (pase o falle): log del juego y capturas salen del paquete a la carpeta de la
 * comprobación y el paquete se borra. El artefacto `build` apunta a `Build/Windows-actual` si es la misma build; si no, `removed`.
 */
export function retainCheck(outcome: Outcome, out: string, dir: string, projectDir: string): Outcome {
  if (!existsSync(out)) return outcome;
  const actual = join(projectDir, 'Build', 'Windows-actual'), moved = new Map<string, string>();
  const same = (exe: string) => {
    const a = readBuildInfo(dirname(exe)), b = readBuildInfo(actual);
    return !!a && !!b && a.commit === b.commit && a.run === b.run && a.builtAt === b.builtAt && existsSync(join(actual, basename(exe)));
  };
  const artifacts = (outcome.artifacts ?? []).map(a => {
    if (!within(a.path, out)) return a;
    if (a.kind === 'build') return same(a.path) ? {...a, path: join(actual, basename(a.path))} : {...a, provenance: {...a.provenance, removed: true}};
    let target = join(dir, basename(a.path));
    if (existsSync(target)) target = join(dir, `${a.kind}-${basename(a.path)}`);
    renameSync(a.path, target); moved.set(a.path, target);
    return {...a, path: target};
  });
  remove(out);
  const summary = outcome.summary.map(line => [...moved].reduce((text, [from, to]) => text.split(from).join(to), line));
  return {...outcome, summary, artifacts};
}

/** Lo que Git ve como cambio sin registrar en una copia, sin lo que genera Unreal ni lo de Nomos (como en la revisión). */
function pendientes(path: string): string[] {
  return execFileSync('git', ['-C', path, 'status', '--porcelain', '--untracked-files=all'], {encoding: 'utf8', windowsHide: true})
    .split('\n').filter(Boolean).map(l => l.slice(3)).filter(f => !/^"?(Build|Saved|Intermediate|DerivedDataCache|Binaries)\/|^"?\.nomos/.test(f));
}
/**
 * Siempre levantado: retira una copia de trabajo (worktree) con `git worktree remove` sin `--force` y luego `prune`.
 * Nunca borra trabajo: con cambios sin registrar se queda. La rama no se toca. Una copia ya borrada solo se poda.
 */
export function retirarCopia(projectDir: string, path: string): {retirada: boolean; motivo?: 'cambios sin registrar' | 'no existe' | 'en uso'} {
  const git = (...args: string[]) => execFileSync('git', ['-C', projectDir, ...args], {encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
  if (!existsSync(path)) { try { git('worktree', 'prune'); } catch { /* sin git: nada que podar */ } return {retirada: false, motivo: 'no existe'}; }
  try { if (pendientes(path).length) return {retirada: false, motivo: 'cambios sin registrar'}; }
  catch { return {retirada: false, motivo: 'cambios sin registrar'}; } // sin poder mirarlo, se trata como trabajo
  try { git('worktree', 'remove', path); }
  catch (error) {
    const text = String((error as {stderr?: unknown}).stderr ?? (error as Error).message);
    // lo generado sin ignorar (Saved/, Binaries/) también lo frena: se borra solo eso y se repite, nunca con --force
    if (/modified or untracked files/i.test(text)) {
      for (const dir of ['Build', 'Saved', 'Intermediate', 'DerivedDataCache', 'Binaries']) try { remove(join(path, dir)); } catch { /* en uso */ }
      try { git('worktree', 'remove', path); } catch { return {retirada: false, motivo: 'cambios sin registrar'}; }
    } else return {retirada: false, motivo: 'en uso'};
  }
  try { git('worktree', 'prune'); } catch { /* la copia ya no está; podar es solo orden */ }
  return {retirada: true};
}

/** Al pasar a revisión (`disk.trimOnReview`): fuera `Intermediate` y `Binaries` de la copia; nada más. Sin bloquear el bucle. */
export async function recortarCopia(path: string): Promise<void> {
  await Promise.all(['Intermediate', 'Binaries'].map(dir => rm(join(path, dir), {recursive: true, force: true, maxRetries: 3}).catch(() => {})));
}

/** Siempre levantado: con menos de `disk.minFreeGb` libres no arrancan tareas nuevas; sin medida, no se frena. */
export function estadoDisco(path: string, minimoGb: number, medir: (path: string) => number | null = espacioLibreGb):
  {libreGb: number | null; minimoGb: number; frena: boolean} {
  const libreGb = medir(path);
  return {libreGb: libreGb === null ? null : Math.round(libreGb * 10) / 10, minimoGb, frena: libreGb !== null && libreGb < minimoGb};
}

/** GB libres de la unidad de `path`; `null` si no se puede medir. */
export function espacioLibreGb(path: string): number | null {
  try { return freeBytes(path) / GB; } catch { return null; }
}
