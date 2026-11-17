import type { DatabaseSync } from 'node:sqlite';
import { ahora, ultimasOrdenes } from './ahora.ts';

/**
 * Fase 1 post-jam: presencia. Cada Nomos publica en su ficha de equipo un `latido` y lo que tiene `haciendo`; cada 30 s
 * mientras haya algo en marcha y cada 5 min en reposo. Quien lee la ficha deduce si la persona trabaja, está o no está.
 */
export type Haciendo = {taskId: string; titulo: string; ahora: string};
export type Presencia = 'trabajando' | 'conectado' | 'ausente';

export const LATIDO_ACTIVO_MS = 30_000, LATIDO_REPOSO_MS = 5 * 60_000;
export const TRABAJANDO_MS = 90_000, CONECTADO_MS = 10 * 60_000;
const enMarcha = ['implementando', 'revisando', 'probando', 'integrando', 'cerrando'];

/** Menos de 90 s con tareas en marcha: trabajando; menos de 10 min: conectado; más: ausente. */
export function estado(latido: string, now: Date, conTareas = true): Presencia {
  const edad = now.getTime() - Date.parse(latido);
  if (!(edad < CONECTADO_MS)) return 'ausente';
  return conTareas && edad < TRABAJANDO_MS ? 'trabajando' : 'conectado';
}

/**
 * Mis tareas con algo ejecutándose ahora (un run vivo: worker, revisor, pruebas), no las ajenas que son espejo de GitHub,
 * con lo que hacen en una frase. Elsefall: contaba las de etapa «en marcha» aunque el planificador estuviera en pausa y
 * nada corriera («Trabajando» falso), y `ahora` era su updated_at en ISO, que el panel pintaba tal cual.
 */
export function haciendo(db: DatabaseSync): Haciendo[] {
  const ordenes = ultimasOrdenes(db);
  return db.prepare(`select id,title,state,wait_reason from tasks t where state in (${enMarcha.map(() => '?').join(',')})
    and (owner is null or owner not like 'github:%') and exists(select 1 from runs r where r.task_id=t.id and r.state='running')
    order by updated_at desc`).all(...enMarcha)
    .map(r => ({taskId: r.id as string, titulo: r.title as string,
      ahora: ahora({state: r.state as string, waitReason: r.wait_reason as string | null}, ordenes.get(r.id as string))}));
}

/** El planificador está en pausa (`nomos director pause` o el botón del panel). */
export const pausado = (db: DatabaseSync) => !!db.prepare('select paused from director where id=1').get()?.paused;

/** Cada cuánto se publica la ficha aunque no cambie. */
export const intervaloLatido = (h: Haciendo[]) => h.length ? LATIDO_ACTIVO_MS : LATIDO_REPOSO_MS;

/** Presencia de una ficha (las de versiones anteriores no traen latido: vale su `updatedAt`). */
export const presenciaDe = (card: {latido?: string; updatedAt: string; haciendo?: Haciendo[]}, now: Date) =>
  ({estado: estado(card.latido ?? card.updatedAt, now, !!card.haciendo?.length), haciendo: card.haciendo ?? []});
