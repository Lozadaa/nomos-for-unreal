import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { enginePathFor } from './engine-path.ts';
import { projectInfo } from './project-root.ts';

export type Lanzar = (exe: string, args: string[]) => number | undefined;
const lanzarDeVerdad: Lanzar = (exe, args) => { const child = spawn(exe, args, {detached: true, stdio: 'ignore'}); child.unref(); return child.pid; };
let abierto: number | undefined;
const vivo = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/**
 * «Abrir en Unreal» del panel: abre el `.uproject` del juego con el editor de su versión. El cliente no elige ruta.
 * ponytail: solo recuerda el editor que abrió este servicio; uno abierto a mano no se detecta y se abriría otro.
 */
export function abrirEnUnreal(dataDir: string | undefined, lanzar: Lanzar = lanzarDeVerdad): {pid: number | undefined; version: string | null} {
  const info = projectInfo(dataDir);
  if (info?.motor === 'unity') throw new Error('solo_unreal');
  const uproject = info?.uproject && [join(dirname(dataDir!), info.uproject), join(dataDir!, info.uproject)].find(existsSync);
  if (!uproject) throw new Error('sin_uproject');
  if (abierto && vivo(abierto)) throw new Error('ya_abierto');
  const motor = enginePathFor(uproject);
  if (motor && 'cmd' in motor) { abierto = lanzar(motor.cmd.replace('UnrealEditor-Cmd', 'UnrealEditor'), [uproject]); return {pid: abierto, version: motor.version}; }
  if (process.platform !== 'win32') throw new Error('sin_motor');
  // sin motor localizado: que Windows lo abra con lo que tenga asociado al .uproject
  lanzar('cmd.exe', ['/c', 'start', '', uproject]);
  return {pid: undefined, version: null};
}
