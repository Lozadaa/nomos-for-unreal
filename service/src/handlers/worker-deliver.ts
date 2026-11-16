import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Orca } from '../adapters/orca.ts';
import type { Run } from '../model.ts';
import { requireRun, runTree, updateRun } from '../repo/worker.ts';
import { execFileSync } from 'node:child_process';
import { appendEvent } from '../store.ts';
import { launchCommand, followUp } from './worker-launch.ts';
import { transcriptDir } from '../transcript.ts';

const gitOut = (dir: string, args: string[]) => execFileSync('git', ['-c', 'core.quotepath=false', '-C', dir, ...args],
  {encoding: 'utf8', windowsHide: true, stdio: 'pipe', env: {...process.env, LC_ALL: 'C'}});
/** Lo que no es trabajo del worker: la bandeja y el brief de Nomos y lo que Unreal genera. */
const ajeno = (path: string) => /^\.(nomos|kratos)[-/]|^\.(nomos|kratos)$|^(Build|Saved|Intermediate|DerivedDataCache|Binaries)\//.test(path);

/**
 * Menos vueltas: el worker terminó su turno sin NOMOS_DONE (155 veces en Elsefall), ¿cuenta como entrega? Sí solo si
 * su rama tiene commits posteriores a la base (y, tras una corrección, posteriores a ella), el árbol está limpio y, si
 * toca `Source/`, la última comprobación `cpp` de la tarea pasó sobre ese mismo commit. Nunca sin commits nuevos.
 */
export function entregaImplicita(db: DatabaseSync, runId: string): {entrega: boolean; motivo: string; commit?: string; asunto?: string} {
  const run = requireRun(db, runId);
  let tree;
  try { tree = runTree(db, run); } catch { return {entrega: false, motivo: 'sin worktree'}; }
  try {
    const head = gitOut(tree.path, ['rev-parse', 'HEAD']).trim();
    if (head === tree.baseCommit || !gitOut(tree.path, ['rev-list', '--count', `${tree.baseCommit}..HEAD`]).trim().match(/^[1-9]/))
      return {entrega: false, motivo: 'sin commits nuevos'};
    if (run.metadata.correctionHead && run.metadata.correctionHead === head) return {entrega: false, motivo: 'sin commits tras la corrección'};
    const sucio = gitOut(tree.path, ['status', '--porcelain', '-z', '--untracked-files=all']).split('\0').filter(Boolean)
      .map(r => r.slice(3)).filter(p => p && !ajeno(p));
    if (sucio.length) return {entrega: false, motivo: `cambios sin commitear: ${sucio.slice(0, 3).join(', ')}`};
    const files = gitOut(tree.path, ['diff', '--name-only', '-z', tree.baseCommit, head]).split('\0').filter(Boolean);
    if (files.some(f => f.startsWith('Source/'))) {
      const cpp = db.prepare(`select result,"commit" from test_runs where task_id=? and check_id='cpp' order by rowid desc limit 1`).get(run.taskId) as {result?: string; commit?: string | null} | undefined;
      if (cpp?.result !== 'passed' || cpp.commit && cpp.commit !== head) return {entrega: false, motivo: 'toca Source/ y no hay compilación en verde de este commit'};
    }
    return {entrega: true, motivo: 'commits nuevos y árbol limpio', commit: head, asunto: gitOut(tree.path, ['log', '-1', '--format=%s', head]).trim()};
  } catch (error) { return {entrega: false, motivo: `git: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`}; }
}

/** `agent_prompt_blocked` trae el id para reintentar la misma petición. */
export const blockedRequest = (error: unknown): string | undefined =>
  /agent_prompt_blocked[\s\S]*?request ID: ([0-9a-f-]{36})/i.exec(error instanceof Error ? error.message : String(error))?.[1];

/** La conversación más reciente de Claude Code en ese árbol (`~/.claude/projects/<ruta codificada>/<sesión>.jsonl`). */
export function claudeSession(treePath: string, home = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')): string | undefined {
  const dir = transcriptDir(treePath, home);
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir).filter(f => f.endsWith('.jsonl')).map(f => ({f, t: statSync(join(dir, f)).mtimeMs}))
    .sort((a, b) => b.t - a.t)[0]?.f.replace(/\.jsonl$/, '');
}

/**
 * Hito 7 (hallazgo 11): si Orca bloquea el envío porque su caja de texto guarda un borrador, se reintenta una vez la
 * misma petición; si sigue bloqueado, el worker Claude sigue en un terminal nuevo del mismo árbol con su conversación
 * (`--resume`) y la orden como argumento. Devuelve el terminal que recibió la orden.
 */
export async function deliver(db: DatabaseSync, orca: Orca, run: Run, treePath: string, line: string, home?: string): Promise<string> {
  const handle = run.sessionRef!;
  line = followUp(run.provider, run.metadata.model, line);
  let error: unknown;
  try { await orca.terminalSend(handle, line); return handle; } catch (e) { error = e; }
  const requestId = blockedRequest(error);
  if (!requestId) throw error;
  appendEvent(db, 'worker.send_blocked', null, {runId: run.id, taskId: run.taskId, terminal: handle, requestId});
  try { await orca.terminalSend(handle, line, {requestId, waitSeconds: 20}); return handle; } catch (e) { error = e; }
  if (!blockedRequest(error) || run.provider !== 'claude' || !orca.terminalCreate) throw error;
  const session = claudeSession(treePath, home);
  try { await orca.terminalClose(handle); } catch { /* ya cerrado: el nuevo lo sustituye igual */ }
  const next = await orca.terminalCreate(treePath, `nomos-${run.taskId.slice(0, 8)}`,
    `${launchCommand('claude', run.metadata.model)}${session ? ` --resume ${session}` : ''} "${line}"`);
  // el terminal nuevo empieza de cero: ni cursor ni huella del anterior
  updateRun(db, run.id, {cursor: undefined, screenFingerprint: undefined, markerBuffer: '', markerFence: ''}, {sessionRef: next});
  appendEvent(db, 'worker.terminal_replaced', null, {runId: run.id, taskId: run.taskId, previous: handle, terminal: next, resumed: !!session});
  return next;
}
