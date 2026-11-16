import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

// Máquina y reglas: el editor «propio» de una copia de trabajo, sin depender del caliente (unreal-build lo importa y
// caliente.ts arrastra el cliente y la base: el ciclo rompía handlers/checks.ts).
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

export type ProcesoUnreal = {pid: number; commandLine: string};
const normalRuta = (s: string) => s.replace(/\\/g, '/').toLowerCase();
/** Lo que puede ir justo antes o después de la ruta del `.uproject` en una línea de órdenes. */
const borde = /^$|["'\s=]/;

/**
 * Máquina y reglas: los pids cuyo `commandLine` nombra exactamente `uproject` (sin distinguir mayúsculas ni barras).
 * La ruta entera y entre bordes: `…/Juego/Juego.uproject` no casa con `…/Juego-wt/Juego.uproject` ni con `…/Juego.uproject.bak`.
 */
export function editoresDe(uproject: string, lista: ProcesoUnreal[]): number[] {
  const ruta = normalRuta(uproject);
  return lista.filter(p => {
    const linea = normalRuta(p.commandLine ?? '');
    for (let at = linea.indexOf(ruta); at >= 0; at = linea.indexOf(ruta, at + 1))
      if (borde.test(linea.charAt(at - 1)) && borde.test(linea.charAt(at + ruta.length))) return true;
    return false;
  }).map(p => p.pid);
}

/** `UnrealEditor*` vivos con su línea de órdenes (Windows: CIM; el resto: ps). Vacío si no se puede listar. */
export function listarEditores(): ProcesoUnreal[] {
  if (process.platform !== 'win32') {
    const out = spawnSync('ps', ['-A', '-o', 'pid=,args='], {encoding: 'utf8', timeout: 10_000}).stdout ?? '';
    return out.split('\n').map(l => /^\s*(\d+)\s+(.*)$/.exec(l)).filter(m => m && /UnrealEditor/i.test(m[2]))
      .map(m => ({pid: Number(m![1]), commandLine: m![2]}));
  }
  const ps = "Get-CimInstance Win32_Process -Filter \"Name LIKE 'UnrealEditor%'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress";
  const out = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {encoding: 'utf8', windowsHide: true, timeout: 20_000}).stdout ?? '';
  try {
    const rows = JSON.parse(out.trim() || '[]');
    return [rows].flat().map((r: {ProcessId: number; CommandLine: string | null}) => ({pid: r.ProcessId, commandLine: r.CommandLine ?? ''}));
  } catch { return []; }
}

export type CerrarDeps = {listar?: () => ProcesoUnreal[]; matar?: (pid: number) => void; vivo?: (pid: number) => boolean;
  /** true cuando la DLL del juego se puede abrir para escribir (o no existe). */
  dllLibre?: () => boolean; esperaMs?: number};

/** La DLL del editor del juego se puede reescribir (LNK1104 si un editor la tiene abierta). */
function dllLibre(uproject: string): boolean {
  const name = basename(uproject, '.uproject'), dll = join(dirname(uproject), 'Binaries', 'Win64', `UnrealEditor-${name}.dll`);
  if (!existsSync(dll)) return true;
  try { closeSync(openSync(dll, 'r+')); return true; } catch { return false; }
}

/**
 * Máquina y reglas (LNK1104 sobre `UnrealEditor-<Juego>.dll`): antes de Build.bat se cierran los editores que Nomos abrió
 * sobre el `.uproject` de esta copia (el caliente de `ue py`/`ue test`/`ue captura`, un `-game` de captura). Solo los
 * desatendidos (`-unattended`, que Nomos pone siempre): el editor que tiene abierto la persona sobre el mismo proyecto no se toca,
 * y el de otra copia no casa por ruta. Espera a que suelten la DLL, hasta 20 s. Devuelve cuántos cerró.
 */
export async function cerrarEditorPropio(uproject: string, deps: CerrarDeps = {}): Promise<number> {
  const todos = (deps.listar ?? listarEditores)();
  const propios = editoresDe(uproject, todos.filter(p => /(^|\s)-unattended(\s|$)/i.test(p.commandLine ?? '')));
  const matar = deps.matar ?? ((pid: number) => { spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {windowsHide: true}); });
  const vivo = deps.vivo ?? alive, libre = deps.dllLibre ?? (() => dllLibre(uproject));
  if (!propios.length) return 0;
  // a la fuerza: el latido del caliente muerto deja de contar solo (warmBeat mira que el proceso viva)
  for (const pid of propios) if (vivo(pid)) matar(pid);
  for (const end = Date.now() + (deps.esperaMs ?? 20_000); Date.now() < end; await sleep(200))
    if (!propios.some(vivo) && libre()) break;
  return propios.length;
}

