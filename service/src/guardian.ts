import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { alive } from './orphans.ts';
import { readServiceInfo, isAlive } from './service-info.ts';
import { writeLog } from './log.ts';

/**
 * Siempre levantado: proceso aparte que vigila `/health` y relanza el servicio si deja de responder. Solo para con
 * `nomos stop` (que deja `guardian.stop`); dos guardianes sobre la misma carpeta: actúa el que tiene el cerrojo.
 */
export type Guardian = {dataDir: string; intervalMs?: number; fails?: number;
  isAlive: () => Promise<boolean>; start: () => Promise<void>; log?: (line: string) => void; sleep?: (ms: number) => Promise<void>};
export const stopFile = (dataDir: string) => join(dataDir, 'guardian.stop');
export const lockFile = (dataDir: string) => join(dataDir, 'guardian.lock');
const maxBackoffMs = 5 * 60_000;

/** El pid del guardián que tiene el cerrojo, si sigue vivo. */
export function guardianPid(dataDir: string): number | null {
  try { const pid = Number(readFileSync(lockFile(dataDir), 'utf8').trim()); return pid > 0 && alive(pid) ? pid : null; } catch { return null; }
}
function takeLock(dataDir: string): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { writeFileSync(lockFile(dataDir), String(process.pid), {flag: 'wx'}); return true; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const owner = guardianPid(dataDir);
      if (owner === process.pid) return true;
      if (owner) return false;
      rmSync(lockFile(dataDir), {force: true}); // el dueño murió: el cerrojo se toma con un `wx` limpio (gana uno)
    }
  }
  return false;
}

/** Vuelve cuando existe `<dataDir>/guardian.stop` o cuando otro guardián tiene el cerrojo. */
export async function watch(g: Guardian): Promise<'parado' | 'ocupado'> {
  if (!takeLock(g.dataDir)) return 'ocupado';
  const sleep = g.sleep ?? delay, log = g.log ?? (() => {}), stopped = () => existsSync(stopFile(g.dataDir));
  try {
    for (let misses = 0; !stopped(); await sleep(g.intervalMs ?? 10_000)) {
      if (await g.isAlive()) { misses = 0; continue; }
      if (++misses < (g.fails ?? 3)) continue;
      // tres fallos seguidos: relanzar, con espera creciente si no arranca (10 s, 20 s, 40 s… tope 5 min)
      for (let wait = 10_000, n = 1; !stopped(); wait = Math.min(wait * 2, maxBackoffMs), n++) {
        try { await g.start(); log(`Servicio relanzado (intento ${n})`); break; }
        catch (error) {
          log(`El servicio no arrancó (intento ${n}): ${error instanceof Error ? error.message : String(error)}; reintento en ${wait / 1000} s`);
          await sleep(wait);
        }
      }
      misses = 0;
    }
    return 'parado';
  } finally {
    if (guardianPid(g.dataDir) === process.pid) rmSync(lockFile(g.dataDir), {force: true});
  }
}

// `node guardian.ts --data <dir> --port <n>`: lo lanza `nomos start`, desacoplado
if (import.meta.main) {
  const {values} = parseArgs({options: {data: {type: 'string'}, port: {type: 'string'}}});
  const dataDir = resolve(values.data!), cli = join(import.meta.dirname, 'cli.ts');
  const log = (line: string) => { try { writeLog(dataDir, {event: 'guardian', line}); } catch { /* disco lleno: sigue vigilando */ } };
  await watch({dataDir, log, intervalMs: Number(process.env.NOMOS_GUARDIAN_MS) || undefined,
    isAlive: async () => { const info = readServiceInfo(dataDir); return !!info && await isAlive(info); },
    start: async () => {
      const run = spawnSync(process.execPath, [cli, 'start', '--data', dataDir, '--port', values.port!, '--no-open', '--no-guardian'],
        {encoding: 'utf8', windowsHide: true, timeout: 60_000});
      if (run.status !== 0) throw new Error((run.stderr || run.stdout || `salida ${run.status}`).trim().split(/\r?\n/).at(-1));
    }});
}
