import type { DatabaseSync } from 'node:sqlite';
import { ahora, ultimasOrdenes } from '../ahora.ts';
import { listLeases } from '../leases.ts';
import { colorDe, nombreDe } from './identidad.ts';
import { lineaViva } from '../tarea-turno.ts';

/** Lo que pinta el tooltip del cursor de un agente en el editor. */
export type AgenteVivo = {
  runId: string; nombre: string; color: string; rol: string;
  taskId: string; titulo: string;      // 'director' y '' para el director
  ahora: string;                        // la frase de ahora.ts
  desde: string;                        // startedAt de la run, ISO
  archivos: string[];                   // reservas de la run, como mucho 8
};

/** Runs en marcha, la más reciente primero. */
export function agentes(db: DatabaseSync): AgenteVivo[] {
  const runs = db.prepare(`select r.id, r.task_id taskId, r.role, r.started_at startedAt, r.metadata, t.title, t.state, t.wait_reason waitReason
    from runs r left join tasks t on t.id=r.task_id where r.state='running' order by r.started_at desc, r.rowid desc`).all();
  const ordenes = ultimasOrdenes(db), reservas = listLeases(db);
  return runs.map(r => {
    const run = {id: r.id as string, taskId: r.taskId as string, role: r.role as string};
    return {runId: run.id, nombre: nombreDe(run), color: colorDe(run), rol: run.role, taskId: run.taskId,
      titulo: (r.title as string | null) ?? '',
      // tarea-chat: el turno de una tarea dice lo que hace de verdad (su transcripción), no la fase de la tarea
      ahora: run.role === 'tarea' ? lineaViva(JSON.parse(r.metadata as string), r.startedAt as string) : r.state ? ahora({state: r.state as string, waitReason: r.waitReason as string | null}, ordenes.get(run.taskId)) : 'Atendiendo tus mensajes',
      desde: r.startedAt as string, archivos: reservas.filter(l => l.runId === run.id).slice(0, 8).map(l => l.path)};
  });
}
