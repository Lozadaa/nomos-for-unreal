import type { DatabaseSync } from 'node:sqlite';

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

/** Mis tareas en marcha (no las ajenas que son espejo de GitHub), con la hora de su último movimiento. */
export function haciendo(db: DatabaseSync): Haciendo[] {
  return db.prepare(`select id,title,updated_at from tasks where state in (${enMarcha.map(() => '?').join(',')})
    and (owner is null or owner not like 'github:%') order by updated_at desc`).all(...enMarcha)
    .map(r => ({taskId: r.id as string, titulo: r.title as string, ahora: r.updated_at as string}));
}

/** Cada cuánto se publica la ficha aunque no cambie. */
export const intervaloLatido = (h: Haciendo[]) => h.length ? LATIDO_ACTIVO_MS : LATIDO_REPOSO_MS;

/** Presencia de una ficha (las de versiones anteriores no traen latido: vale su `updatedAt`). */
export const presenciaDe = (card: {latido?: string; updatedAt: string; haciendo?: Haciendo[]}, now: Date) =>
  ({estado: estado(card.latido ?? card.updatedAt, now, !!card.haciendo?.length), haciendo: card.haciendo ?? []});
