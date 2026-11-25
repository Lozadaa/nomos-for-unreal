import type { DatabaseSync } from 'node:sqlite';
import { dirname, resolve } from 'node:path';
import type { Task } from './model.ts';
import { appendEvent } from './store.ts';
import { transaction } from './repo/rows.ts';
import { moveTask, requireTask } from './repo/tasks.ts';
import { motorDe } from './motor.ts';

/**
 * Tareas directas: las lleva el propio director, sin worker ni worktree (docs/vivo-protocolo.md, «Tareas directas»).
 * Hoy, todo proyecto de Unity (no hay workers) o `nomos task create --directa`. Nacen en `implementando` con `directa = 1`,
 * el planificador no las ve (solo arranca `preparada`) y se cierran con `nomos task hecha`, sin revisión ni integración.
 */
export const sinWorkers = (dataDir: string | undefined) => !!dataDir && motorDe(dirname(resolve(dataDir))) === 'unity';

/** El mensaje del chat del que salió la tarea (su `task.created`), o null. */
export const origenDe = (db: DatabaseSync, taskId: string) =>
  (db.prepare("select message_id m from events where type='task.created' and json_extract(payload,'$.taskId')=? order by seq limit 1").get(taskId)?.m as string | null | undefined) ?? null;

/** `nomos task hecha` y «Marcar como hecha»: cierra una tarea directa, o una que espera un worker que aquí no puede existir. */
export function marcarHecha(db: DatabaseSync, dataDir: string | undefined, taskId: string, resumen: string | null, por: string): Task & {aviso?: 'sin_probar'} {
  const aviso = sinProbar(db, dataDir, taskId) ? {aviso: 'sin_probar' as const} : {};
  return {...transaction(db, () => {
    const task = requireTask(db, taskId);
    if (task.state === 'done') throw new Error('invalid_transition');
    if (!task.directa && !(sinWorkers(dataDir) && ['pendiente', 'preparada', 'implementando'].includes(task.state))) throw new Error('invalid_transition');
    // su propio agente (turno de tarea) la cierra con `nomos task hecha` mientras trabaja; la persona, no: primero la para
    if (db.prepare(`select 1 from runs where task_id=? and state='running' ${por === 'persona' ? '' : "and role!='tarea'"}`).get(task.id)) throw new Error('invalid_transition');
    const origen = origenDe(db, task.id), motivo = resumen?.trim() || `Marcada como hecha (${por})`;
    if (task.state !== 'cerrando') moveTask(db, task.id, 'cerrando', motivo, origen);
    db.prepare('update tasks set wait_reason=null,blocked_reason=null where id=?').run(task.id);
    return moveTask(db, task.id, 'done', motivo, origen);
  }), ...aviso};
}

/** Unity, tarea directa: después del último paso hecho que cambió algo no hay ninguna prueba (`nomos unity probar`) con ok. No bloquea. */
export function sinProbar(db: DatabaseSync, dataDir: string | undefined, taskId: string): boolean {
  if (!sinWorkers(dataDir)) return false;
  const task = db.prepare("select id,directa from tasks where id=? or id like ? || '%' order by id=? desc limit 1").get(taskId, taskId, taskId);
  if (!task?.directa) return false;
  const hechos = db.prepare(`select seq,payload from events where type='vivo.paso' and json_extract(payload,'$.estado')='hecho'
    and json_extract(payload,'$.taskId')=? order by seq`).all(task.id as string).map(r => ({seq: r.seq as number, p: JSON.parse(r.payload as string)}));
  const cambio = (c: any) => !!c && ['creados', 'modificados', 'borrados'].some(k => Array.isArray(c[k]) && c[k].length)
    || !!c?.archivos && ['creados', 'borrados'].some(k => Array.isArray(c.archivos[k]) && c.archivos[k].length);
  const ultimo = hechos.filter(h => !h.p.prueba && cambio(h.p.cambios)).at(-1);
  return !!ultimo && !hechos.some(h => h.p.prueba && h.p.ok === true && h.seq > ultimo.seq);
}

/** Al arrancar en un proyecto sin workers: lo que esperaba un worker pasa a directa y queda en cola para su turno de tarea;
 *  una directa «en marcha» sin nadie que la lleve (de antes de los turnos de tarea) vuelve a la cola. No se cierra nada solo. */
export function pasarADirectas(db: DatabaseSync, dataDir: string): number {
  if (!sinWorkers(dataDir)) return 0;
  const esperando = db.prepare("select id,state from tasks where directa=0 and state in ('pendiente','preparada')").all();
  const huerfanas = db.prepare(`select id from tasks t where directa=1 and state='implementando'
    and not exists(select 1 from runs r where r.task_id=t.id and r.state='running')`).all();
  transaction(db, () => {
    for (const t of esperando) {
      db.prepare('update tasks set directa=1,wait_reason=null where id=?').run(t.id as string);
      if (t.state !== 'pendiente') moveTask(db, t.id as string, 'pendiente', 'En cola: aquí no hay workers, la lleva su turno de tarea', origenDe(db, t.id as string));
    }
    for (const t of huerfanas) moveTask(db, t.id as string, 'pendiente', 'Vuelve a la cola: nadie la está llevando ahora', origenDe(db, t.id as string));
  });
  return esperando.length + huerfanas.length;
}

/** Red de seguridad sin modelo: al terminar una run del director, cada tarea directa abierta que no cerró ni nombró en una
 *  respuesta deja un aviso (una vez por tarea) en el mensaje del que salió. El siguiente despertar la ve en su brief. */
export function avisarSinCerrar(db: DatabaseSync, desde: string): void {
  const respuestas = db.prepare("select payload from events where type in ('message.replied','reply.published') and created_at>=?").all(desde)
    .map(r => r.payload as string);
  for (const t of db.prepare("select id,title from tasks where directa=1 and state!='done'").all()) {
    const id = t.id as string, title = t.title as string, origen = origenDe(db, id);
    if (!origen || respuestas.some(p => p.includes(id) || p.includes(title))) continue;
    if (db.prepare("select 1 from events where type='message.notice' and json_extract(payload,'$.tipo')='sin_cerrar' and json_extract(payload,'$.taskId')=?").get(id)) continue;
    appendEvent(db, 'message.notice', origen, {messageId: origen, tipo: 'sin_cerrar', taskId: id, text: `Nomos dejó «${title}» sin cerrar.`});
  }
}

const vacias = new Set(['el', 'la', 'los', 'las', 'lo', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'y', 'e', 'o', 'u', 'en', 'con',
  'por', 'para', 'que', 'su', 'sus', 'mi', 'the', 'an', 'of', 'and', 'to', 'in', 'on', 'for', 'with']);
/** Palabras de un título: minúsculas, sin acentos ni signos, sin palabras vacías. */
export const palabras = (s: string) => new Set(s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w && !vacias.has(w)));

/** La tarea con título parecido (mismas palabras, o unas contenidas en las otras); primero las abiertas. */
export function parecida<T extends {title: string; state: string}>(titulo: string, tareas: T[]): T | undefined {
  const a = palabras(titulo);
  if (!a.size) return undefined;
  const dentro = (x: Set<string>, y: Set<string>) => [...x].every(w => y.has(w));
  const iguales = tareas.filter(t => { const b = palabras(t.title); return b.size > 0 && (dentro(a, b) || dentro(b, a)); });
  return iguales.find(t => t.state !== 'done') ?? iguales[0];
}
