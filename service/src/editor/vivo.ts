import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { readServiceInfo } from '../service-info.ts';
import { request } from '../client.ts';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { WarmResult } from './caliente.ts';
import { MAX_TEXTO } from '../vivo/toques.ts';
import { openDb } from '../db.ts';
import { dbFile } from '../legacy.ts';

/**
 * Trabajo en vivo: un paso en el editor que tiene abierto la persona. Misma cola de archivos que el editor caliente
 * (`entrada/<id>.json` → `salida/<id>.json`, `latido.json`), pero aquí nadie abre, cierra ni pide turno: si no hay
 * editor, `editor_cerrado` y quien llama termina su turno. La cola no sabe de motores (Unity la usa igual).
 */
export const vivoDir = (uproject: string) => join(dirname(uproject), 'Saved', 'NomosVivo');
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function latido(dir: string): {pid?: number; en: number} | null {
  try { return JSON.parse(readFileSync(join(dir, 'latido.json'), 'utf8')); } catch { return null; }
}
/** `latido.json` escrito hace menos de 5 s (`en`, segundos Unix) y, si trae `pid`, con el proceso en pie. */
export function latidoVivo(dir: string): boolean {
  const l = latido(dir);
  return !!l && Date.now() / 1000 - l.en < 5 && (typeof l.pid !== 'number' || alive(l.pid));
}
export const editorDePersona = (uproject: string) => latidoVivo(vivoDir(uproject));

/** Deja `trabajo` en la cola y espera su resultado. Mientras corre el paso el editor puede no latir (tick ocupado,
 *  recompilación de Unity): se da por cerrado solo si su proceso ya no existe. */
export async function encolar(dir: string, trabajo: Record<string, unknown>, timeoutMs: number): Promise<WarmResult> {
  if (!latidoVivo(dir)) throw new Error('editor_cerrado');
  const pid = latido(dir)?.pid;
  const id = typeof trabajo.id === 'string' ? trabajo.id : randomUUID(), entrada = join(dir, 'entrada', `${id}.json`), hecho = join(dir, 'salida', `${id}.json`);
  mkdirSync(join(dir, 'entrada'), {recursive: true});
  writeFileSync(`${entrada}.tmp`, JSON.stringify({...trabajo, id}));
  renameSync(`${entrada}.tmp`, entrada);
  const leer = () => { const r = JSON.parse(readFileSync(hecho, 'utf8')); rmSync(hecho, {force: true}); return {...r, arranque: null} as WarmResult; };
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(100)) {
    if (existsSync(hecho)) return leer();
    if (typeof pid === 'number' && !alive(pid)) {
      await sleep(1000);
      if (existsSync(hecho)) return leer();
      rmSync(entrada, {force: true});
      throw new Error('editor_cerrado');
    }
  }
  rmSync(entrada, {force: true});
  throw new Error('vivo_timeout');
}

/** Un script de Python de Unreal como paso en vivo; el plugin lo envuelve en una transacción y publica lo que toca. */
export function runVivo(uproject: string, file: string, paso: {runId: string; texto: string}, opts: {timeoutMs?: number} = {}): Promise<WarmResult> {
  const timeoutMs = opts.timeoutMs ?? 10 * 60_000;
  return encolar(vivoDir(uproject), {script: file.replace(/\\/g, '/'), limite: timeoutMs / 1000,
    env: {NOMOS_PASO_RUN: paso.runId, NOMOS_PASO_TEXTO: paso.texto.slice(0, MAX_TEXTO)}}, timeoutMs);
}

/** La run de quien llama, para que el cursor lleve su nombre: la de `--tarea` o la del director en marcha; sin run, 'director'. */
export function runEnMarcha(dataDir: string, tarea?: string): string {
  if (!existsSync(dbFile(dataDir))) return 'director';
  try {
    const db = openDb(dbFile(dataDir));
    try {
      const row = tarea ? db.prepare("select id from runs where state='running' and task_id=? order by started_at desc limit 1").get(tarea)
        : db.prepare("select id from runs where state='running' and role='director' order by started_at desc limit 1").get();
      return (row?.id as string | undefined) ?? 'director';
    } finally { db.close(); }
  } catch { return 'director'; }
}

/**
 * Un paso nunca termina en silencio (docs/vivo-protocolo.md, «Pasos y actividad»): registra `vivo.paso` al empezar y al
 * acabar (`POST /vivo/paso`), no repite un script igual hecho hace menos de 10 min sin `--repetir` y termina siempre con
 * una línea JSON. Sin servicio el paso se ejecuta igual, sin registro ni comprobación.
 * `hash` sustituye al del archivo (una prueba no tiene script); `extra` va en los dos `vivo.paso`, y `cerrar` decide el
 * cierre y la línea final en vez de la regla de un paso (`nomos unity probar`).
 */
export type CierrePaso = {estado: 'hecho' | 'error'; registro: object; linea: object; ok: boolean};
export async function pasoRegistrado(dataDir: string, paso: {texto: string; script?: string; hash?: string; tarea?: string; repetir?: boolean; limiteMs: number;
  extra?: object; cerrar?: (r: (WarmResult & Record<string, unknown>) | null, error: string | null, ms: number) => CierrePaso},
  ejecutar: () => Promise<WarmResult & {cambios?: unknown; capturas?: unknown}>): Promise<void> {
  const info = readServiceInfo(dataDir), id = randomUUID(), hash = paso.hash ?? createHash('sha256').update(readFileSync(paso.script!)).digest('hex');
  const avisar = (body: object) => info ? request(info, '/vivo/paso', {id, hash, texto: paso.texto, ...(paso.tarea ? {tarea: paso.tarea} : {}), ...paso.extra, ...body}, 2000).catch(() => null) : Promise.resolve(null);
  const fin = (linea: object) => console.log(JSON.stringify(linea));
  const inicio = await avisar({estado: 'ahora', limiteMs: paso.limiteMs, ...(paso.repetir ? {repetir: true} : {})});
  if (inicio?.repetido) {
    const r = inicio.repetido as {hace_s: number; paso: string; cambios?: Record<string, string[]>};
    const cambios = Object.entries(r.cambios ?? {}).filter(([, v]) => Array.isArray(v) && v.length).map(([k, v]) => `${k}: ${v.join(', ')}`).join('; ');
    console.error(`Este paso ya se hizo hace ${r.hace_s} s («${r.paso}»)${cambios ? ` y cambió ${cambios}` : ''}. No lo repito: mira la escena; si de verdad hay que hacerlo otra vez, añade --repetir.`);
    fin({ok: false, error: 'paso_repetido', ...r});
    process.exitCode = 1;
    return;
  }
  const t0 = Date.now();
  let r: (WarmResult & {cambios?: unknown; capturas?: unknown}) | null = null, error: string | null = null;
  try { r = await ejecutar(); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  if (r?.salida) process.stdout.write(r.salida.endsWith('\n') ? r.salida : r.salida + '\n');
  if (paso.cerrar) {
    const c = paso.cerrar(r as (WarmResult & Record<string, unknown>) | null, error, Date.now() - t0);
    await avisar({estado: c.estado, ms: Date.now() - t0, ...c.registro});
    fin(c.linea);
    if (!c.ok) process.exitCode = 1;
    return;
  }
  if (r && !r.ok) error = r.error ?? 'error';
  else if (r?.error) console.error(r.error);
  const ms = Date.now() - t0, cambios = {...(r?.cambios && typeof r.cambios === 'object' ? {cambios: r.cambios} : {}),
    ...(r?.capturas && typeof r.capturas === 'object' ? {capturas: r.capturas} : {})};
  await avisar(error ? {estado: 'error', ms, error: error.slice(0, 500)} : {estado: 'hecho', ms, ...cambios});
  if (error) { console.error(error); fin({ok: false, error, paso: paso.texto, ms}); process.exitCode = 1; }
  else fin({ok: true, paso: paso.texto, ms, ...cambios});
}
