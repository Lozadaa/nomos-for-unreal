import type { DatabaseSync } from 'node:sqlite';

/** Etiqueta de persona de cada estado (el panel de product owner no enseña los nombres internos). */
export const etiquetaEstado: Record<string, string> = {
  pendiente: 'Pendiente', preparada: 'En cola', implementando: 'Implementando', revisando: 'En revisión',
  probando: 'Probando', integrando: 'Integrando', cerrando: 'Cerrando', done: 'Hecha',
};

/** Órdenes que dicen qué se hace mientras están pendientes o en curso. */
const porOrden: [RegExp, string][] = [
  [/^checks\.run$/, 'Compilando y comprobando'],
  [/^ui\.cycle$/, 'Capturando la pantalla'],
  [/^review\.(start|poll)$/, 'El revisor mira el trabajo'],
  [/^integrate\.(run|lfs)$/, 'Integrando en main'],
  [/^finalize\.run$/, 'Cerrando'],
];

/**
 * Qué hace ahora una tarea, en una frase de persona, a partir de lo que ya registra el servicio (sin modelo).
 * La espera manda (es lo que la tiene parada); después la orden en curso; el worker cuenta mientras implementa,
 * aunque su sondeo esté entre dos pasadas.
 */
export function ahora(t: {state: string; waitReason?: string | null; directa?: number}, ultimaOrden?: {type: string; state: string}): string {
  const espera = t.waitReason?.trim();
  if (espera) return espera;
  if (t.directa && t.state === 'implementando') return 'La lleva Nomos';
  if (ultimaOrden) {
    if (/^worker\.(start|poll)$/.test(ultimaOrden.type) && t.state === 'implementando') return 'Implementando';
    const viva = ultimaOrden.state === 'pending' || ultimaOrden.state === 'running';
    const frase = porOrden.find(([tipo]) => tipo.test(ultimaOrden.type))?.[1];
    if (viva && frase) return frase;
  }
  if (t.state === 'preparada') return 'En cola';
  return etiquetaEstado[t.state] ?? t.state;
}

/** La orden más reciente de cada tarea (una consulta para toda la lista). */
export function ultimasOrdenes(db: DatabaseSync): Map<string, {type: string; state: string}> {
  const rows = db.prepare(`select json_extract(payload,'$.taskId') task, type, state from commands
    where rowid in (select max(rowid) from commands where json_extract(payload,'$.taskId') is not null group by json_extract(payload,'$.taskId'))`).all();
  return new Map(rows.map(r => [r.task as string, {type: r.type as string, state: r.state as string}]));
}

/** Comienzo del run de implementación más reciente de cada tarea (ni revisión, ni QA, ni director). */
export function comienzos(db: DatabaseSync): Map<string, string> {
  const rows = db.prepare(`select task_id task, max(started_at) at from runs
    where role not in ('revisor','qa','director') and provider in ('claude','codex','opencode') group by task_id`).all();
  return new Map(rows.map(r => [r.task as string, r.at as string]));
}

/** Motivos internos de atasco → frase de persona; el original solo se enseña en «Detalle técnico». */
const motivos: [RegExp, string][] = [
  [/git worktree add/i, 'No pudo preparar su copia de trabajo'],
  [/Terminal proc.*cerrad/i, 'Se cortó al caerse Nomos'],
  [/Commits no recuperables en /i, 'Falta poner al día tu main para cerrarla'],
  [/M[áa]ximo de .*correcciones/i, 'Llegó al tope de vueltas'],
  [/disco|ENOSPC|no space left|disk is full|no_space/i, 'Sin espacio en disco'],
];
/** Por qué está atascada una tarea, en una frase; null si no lo está. */
export function motivo(blockedReason: string | null | undefined): string | null {
  const r = blockedReason?.trim();
  if (!r) return null;
  return motivos.find(([p]) => p.test(r))?.[1] ?? 'Se quedó parada';
}

/** Cuándo se cerró cada tarea: el último `task.moved` a `done` (el `updated_at` lo mueve cualquier cambio posterior). */
export function cierres(db: DatabaseSync): Map<string, string> {
  const rows = db.prepare(`select json_extract(payload,'$.taskId') task, max(created_at) at from events
    where type='task.moved' and json_extract(payload,'$.state')='done' group by task`).all();
  return new Map(rows.map(r => [r.task as string, r.at as string]));
}

/** Lo que el panel de product owner añade a cada tarea; `closedAt` solo en las hechas (sin evento, su `updatedAt`). */
export function conAhora<T extends {id: string; state: string; updatedAt?: string; waitReason?: string | null; blockedReason?: string | null}>(task: T, ordenes: Map<string, {type: string; state: string}>,
  inicios: Map<string, string>, cerradas: Map<string, string> = new Map()) {
  return {...task, startedAt: inicios.get(task.id) ?? null, ahora: ahora(task, ordenes.get(task.id)),
    closedAt: task.state === 'done' ? cerradas.get(task.id) ?? task.updatedAt ?? null : null, motivo: motivo(task.blockedReason)};
}

/**
 * «Te esperan», contado en un solo sitio: Decisiones abiertas, aprobaciones pendientes y preguntas (bloque `pregunta`) de la
 * última respuesta de cada mensaje sin contestar. `tareas`: las que esperan a la persona (`teEspera` en GET /tasks).
 */
export function teEsperan(db: DatabaseSync): {total: number; decisiones: number; aprobaciones: number; preguntas: number; tareas: Set<string>} {
  const decisiones = db.prepare("select task_id t from decisions where state='open'").all();
  const aprobaciones = db.prepare("select task_id t from approvals where state='pending'").all();
  const ultimas = new Map(db.prepare(`select message_id m, payload from events where type in ('message.replied','reply.published')
    and message_id is not null order by seq`).all().map(r => [r.m as string, r.payload as string]));
  // tarea-chat: el agente de una tarea terminó su turno con una pregunta (tarea-turno.ts, cerrarTurno)
  const tareasPreguntan = db.prepare("select id t from tasks where state!='done' and (wait_reason like 'Te pregunta:%' or wait_reason like 'Te espera:%')").all();
  let preguntas = tareasPreguntan.length;
  for (const [m, payload] of ultimas) {
    const bloques = (JSON.parse(payload).bloques ?? []) as {tipo: string; id: string}[];
    for (const b of bloques.filter(b => b.tipo === 'pregunta'))
      if (!db.prepare("select 1 from events where message_id=? and type='message.block_answered' and json_extract(payload,'$.bloqueId')=?").get(m, b.id)) preguntas++;
  }
  return {total: decisiones.length + aprobaciones.length + preguntas, decisiones: decisiones.length, aprobaciones: aprobaciones.length, preguntas,
    tareas: new Set([...decisiones, ...aprobaciones, ...tareasPreguntan].map(r => r.t as string).filter(Boolean))};
}
