import { freemem, homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

/** Hito 22: lo que el planificador mira del PC antes de abrir Unreal: RAM libre y editores vivos. */
export type Machine = {freeGb: number; editors: number; /** x10: UBT, UAT, shaders… (Unreal en uso sin editor) */ tools?: number};
export type MachineProbe = () => Machine;

/** `UnrealEditor.exe`, `UnrealEditor-Cmd.exe` y compañía, vivos en este PC (de quien sean), y las herramientas sin editor. */
function unrealProcesses(): {editors: number; tools: number} {
  const [bin, args] = process.platform === 'win32' ? ['tasklist', ['/FO', 'CSV', '/NH']] : ['ps', ['-A', '-o', 'comm=']];
  const lines = (spawnSync(bin, args, {encoding: 'utf8', windowsHide: true, timeout: 10_000}).stdout ?? '').split(/\r?\n/);
  return {editors: lines.filter(line => /^"?(.*[\\/])?UnrealEditor/i.test(line)).length,
    tools: lines.filter(line => /^"?(.*[\\/])?(UnrealBuildTool|AutomationTool|UnrealPak|ShaderCompileWorker|LiveCodingConsole)/i.test(line)).length};
}

/**
 * `NOMOS_MACHINE_FAKE` apunta a un JSON `{freeGb, editors}` que se relee en cada consulta: las pruebas y la
 * aceptación simulan la RAM sin tocar el PC. Ilegible → se mide de verdad.
 */
export const probeMachine: MachineProbe = () => {
  const fake = process.env.NOMOS_MACHINE_FAKE;
  if (fake) try {
    const m = JSON.parse(readFileSync(fake, 'utf8'));
    if (Number.isFinite(m.freeGb)) return {freeGb: m.freeGb, editors: Number(m.editors) || 0, tools: Number(m.tools) || 0};
  } catch { /* se mide de verdad */ }
  return {freeGb: freemem() / 2 ** 30, ...unrealProcesses()};
};

/** 4.1 → «4,1». */
export const gb = (value: number) => (Math.floor(value * 10) / 10).toLocaleString('es-ES', {maximumFractionDigits: 1});

/**
 * Máquina y reglas: recursos únicos en el PC, de cualquier servicio de Nomos y de cualquier juego. UAT («ConflictingInstance»
 * si otra copia empaqueta) es `uat`; `editor` es otro recurso, independiente. Un archivo por recurso en `NOMOS_MAQUINA_DIR`
 * (por defecto `%LOCALAPPDATA%/nomos/maquina`), creado en exclusiva; quien lo tiene late y, si deja de latir 90 s (murió),
 * el turno caduca y entra el siguiente.
 */
export type RecursoMaquina = 'uat' | 'editor';
export type Quien = {id: string; titulo?: string};
type Turno = Quien & {pid: number; desde: number; latido: number};
type Donde = {dir?: string; now?: number};
export const caducaTurnoMs = 90_000;
export const maquinaDir = () => process.env.NOMOS_MAQUINA_DIR
  || join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'nomos', 'maquina');
const archivo = (recurso: RecursoMaquina, dir?: string) => join(dir ?? maquinaDir(), `${recurso}.json`);
const leer = (file: string): Turno | null => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
/** El motivo de espera que ve la persona. */
export const motivoTurno = (recurso: RecursoMaquina, t: Quien) =>
  `${recurso === 'uat' ? 'Empaquetando otra tarea' : 'Unreal abierto por otra tarea'}: ${t.titulo || t.id}`;

/** Quién tiene `recurso` ahora (null si nadie o si su latido caducó). */
export function turnoDe(recurso: RecursoMaquina, opts: Donde = {}): Turno | null {
  const t = leer(archivo(recurso, opts.dir));
  return t && (opts.now ?? Date.now()) - t.latido < caducaTurnoMs ? t : null;
}

/** Lo pide una vez: concedido si estaba libre, caducado o ya era suyo; si no, el motivo de espera. */
export function pedirTurno(recurso: RecursoMaquina, quien: Quien, opts: Donde = {}): {concedido: boolean; motivo?: string} {
  const file = archivo(recurso, opts.dir), now = opts.now ?? Date.now();
  mkdirSync(dirname(file), {recursive: true});
  for (let intento = 0; intento < 3; intento++) {
    const actual = leer(file);
    if (actual?.id === quien.id) { latirTurno(recurso, quien, opts); return {concedido: true}; }
    if (actual && now - actual.latido < caducaTurnoMs) return {concedido: false, motivo: motivoTurno(recurso, actual)};
    // caducado (o ilegible): se aparta con un rename, que gana uno solo; después todos compiten por crearlo en exclusiva
    if (existsSync(file)) try { renameSync(file, `${file}.${randomUUID()}.caducado`); } catch { /* otro lo apartó antes */ }
    try {
      writeFileSync(file, JSON.stringify({...quien, pid: process.pid, desde: now, latido: now} satisfies Turno), {flag: 'wx'});
      for (const f of readdirSync(dirname(file))) if (f.startsWith(`${recurso}.json.`) && f.endsWith('.caducado')) rmSync(join(dirname(file), f), {force: true});
      return {concedido: true};
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
  }
  const actual = leer(file);
  return {concedido: false, motivo: actual ? motivoTurno(recurso, actual) : 'Esperando el turno de la máquina'};
}

/** Renueva el latido; false si el turno ya no es suyo (caducó y lo tomó otro). */
export function latirTurno(recurso: RecursoMaquina, quien: Quien, opts: Donde = {}): boolean {
  const file = archivo(recurso, opts.dir), actual = leer(file);
  if (actual?.id !== quien.id) return false;
  const tmp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(tmp, JSON.stringify({...actual, latido: opts.now ?? Date.now()}));
  renameSync(tmp, file);
  return true;
}

/** Lo suelta si es suyo. */
export function soltarTurno(recurso: RecursoMaquina, quien: Quien, opts: Donde = {}): boolean {
  const file = archivo(recurso, opts.dir);
  if (leer(file)?.id !== quien.id) return false;
  rmSync(file, {force: true});
  return true;
}

/**
 * Espera el turno (preguntando cada `cadaMs`), ejecuta `fn` latiendo cada `latidoMs` y lo suelta pase lo que pase.
 * `espera` recibe el motivo cada vez que cambia («Empaquetando otra tarea: <título>»).
 */
export async function conTurnoMaquina<T>(recurso: RecursoMaquina, quien: Quien, fn: () => Promise<T>,
  opts: {dir?: string; cadaMs?: number; latidoMs?: number; espera?: (motivo: string) => void} = {}): Promise<T> {
  const donde = {dir: opts.dir};
  for (let ultimo = ''; ; await sleep(opts.cadaMs ?? 5000)) {
    const r = pedirTurno(recurso, quien, donde);
    if (r.concedido) break;
    if (r.motivo && r.motivo !== ultimo) opts.espera?.(ultimo = r.motivo);
  }
  const latido = setInterval(() => { try { latirTurno(recurso, quien, donde); } catch { /* el siguiente */ } }, opts.latidoMs ?? 20_000);
  try { return await fn(); } finally { clearInterval(latido); soltarTurno(recurso, quien, donde); }
}
