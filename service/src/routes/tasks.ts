import { body, json } from '../http.ts';
import { createTask, listTasks, requireTask } from '../repo/tasks.ts';
import { filtered, read } from '../repo/rows.ts';
import { appendEvent, eventsOf } from '../store.ts';
import { areas, states, choice, text, id, type Context } from './context.ts';
import { normalizedPaths } from '../handlers/worker-policy.ts';
import { enqueue } from '../commands.ts';
import { implementerOf } from '../handlers/checks.ts';
import type { WorkerContext } from '../runner.ts';
import { taskFailures } from '../failure-kind.ts';
import { linkedMessage } from '../chat.ts';
import { holdTask, withHold } from '../hold.ts';
import { identity, teamConfig, usuarioGithub } from '../team.ts';
import { cierres, comienzos, conAhora, teEsperan, ultimasOrdenes } from '../ahora.ts';
import { marcarHecha, sinWorkers } from '../directa.ts';
import { ahoraDeTarea, chatDeTarea, empezarTarea, escribirATarea, motivoEnCola, pararTarea, turnoDe } from '../tarea-turno.ts';
import type { DatabaseSync } from 'node:sqlite';

/** tarea-chat: el turno de cada tarea y, si trabaja, su línea viva en `ahora`. */
const conTurno = <T extends {id: string; ahora?: string; state: string; directa?: number; waitReason?: string | null}>(db: DatabaseSync, t: T) => {
  const turno = turnoDe(db, t.id), viva = turno === 'trabajando' ? ahoraDeTarea(db, t.id) : null;
  // en cola: por qué volvió (parada, sin tiempo…); lo que espera de la persona ya va en `ahora`
  const cola = !turno && t.directa && t.state === 'pendiente' && !t.waitReason ? motivoEnCola(db, t.id) ?? 'En cola' : null;
  return {...t, turno, ...(viva ? {ahora: viva} : turno === 'siguiente' ? {ahora: 'Siguiente: empieza al terminar la que está en marcha'} : turno === 'arrancando' ? {ahora: 'Arrancando a su agente'} : cola ? {ahora: cola} : {})};
};
const ORIGENES_TAREA = ['web', 'unreal', 'unity', 'director'];

export async function tasks({db, req, res, url, dataDir}: Context): Promise<boolean> {
  const checks = /^\/tasks\/([^/]+)\/checks$/.exec(url.pathname);
  if (req.method === 'POST' && checks) {
    const task = requireTask(db, id(checks[1])), data = await body(req);
    if (data.runId !== undefined && !text(data.runId)) throw new Error('invalid_command_payload');
    const run = implementerOf({db} as WorkerContext, task, data.runId);
    if (run.taskId !== task.id) throw new Error('invalid_checks_target');
    const n = db.prepare("select count(*) n from commands where type='checks.run' and json_extract(payload,'$.taskId')=?").get(task.id)!.n;
    // hito 22: --acepta-nueva-base deja que la captura aprobada sustituya la línea base
    const command = enqueue(db, 'checks.run', {taskId: task.id, runId: run.id, ...(data.acceptNewBase === true ? {acceptNewBase: true} : {})}, `checks:${task.id}:${run.id}:${n}`);
    json(res, 202, {commandId: command.id, state: command.state});
    return true;
  }
  // tarea-chat (docs/vivo-protocolo.md, «El chat de una tarea»): empezar y parar su turno, leer y escribir su chat
  const turno = /^\/tasks\/([^/]+)\/(empezar|parar|chat|mensajes)$/.exec(url.pathname);
  if (turno) {
    const taskId = requireTask(db, id(turno[1])).id;
    if (req.method === 'GET' && turno[2] === 'chat') { json(res, 200, chatDeTarea(db, taskId)); return true; }
    if (req.method !== 'POST' || turno[2] === 'chat') return false;
    const data = await body(req), por = typeof data.por === 'string' ? data.por : 'persona';
    if (turno[2] === 'empezar') { json(res, 200, empezarTarea(db, taskId, por)); return true; }
    if (turno[2] === 'parar') { json(res, 200, pararTarea(db, taskId, por)); return true; }
    if (typeof data.text !== 'string' || !data.text.trim()) throw new Error('empty_text');
    const origin = data.origin === undefined ? 'web' : String(data.origin);
    if (!ORIGENES_TAREA.includes(origin)) throw new Error('invalid_origin');
    json(res, 201, escribirATarea(db, taskId, data.text, origin));
    return true;
  }
  const match = /^\/tasks\/([^/]+)$/.exec(url.pathname);
  if (req.method === 'GET' && match) {
    const task = requireTask(db, id(match[1])), failure = taskFailures(db).get(task.id);
    json(res, 200, {
      task: conTurno(db, conAhora(withHold(db, failure ? {...task, failure} : task), ultimasOrdenes(db), comienzos(db), cierres(db))),
      runs: filtered(db, 'runs', {taskId: task.id}),
      events: eventsOf(db, 'taskId', task.id),
      artifacts: filtered(db, 'artifacts', {taskId: task.id}),
      testRuns: filtered(db, 'test_runs', {taskId: task.id}),
      decision: task.decisionId ? read(db, 'decisions', task.decisionId) ?? null : null,
      tokens: db.prepare("select run_id runId,amount,note from spends where kind='tokens' and run_id in (select id from runs where task_id=?)").all(task.id)
    });
    return true;
  }
  const held = /^\/tasks\/([^/]+)\/hold$/.exec(url.pathname);
  if (req.method === 'POST' && held) {
    // hito 21: espera deliberada; `until` en minutos (entero) o un tipo de evento
    const data = await body(req);
    json(res, 200, withHold(db, holdTask(db, id(held[1]), data.reason as string, data.until as number | string | undefined)));
    return true;
  }
  // tareas directas: `nomos task hecha` y «Marcar como hecha» de la ventana (docs/vivo-protocolo.md)
  const hecha = /^\/tasks\/([^/]+)\/hecha$/.exec(url.pathname);
  if (req.method === 'POST' && hecha) {
    const data = await body(req);
    if (data.resumen !== undefined && typeof data.resumen !== 'string') throw new Error('invalid_resumen');
    json(res, 200, marcarHecha(db, dataDir, id(hecha[1]), (data.resumen as string | undefined) ?? null, data.por === 'persona' ? 'persona' : 'director'));
    return true;
  }
  const priority = /^\/tasks\/([^/]+)\/priority$/.exec(url.pathname);
  if (req.method === 'POST' && priority) {
    const task = requireTask(db, id(priority[1])), data = await body(req);
    if (!Number.isSafeInteger(data.priority)) throw new Error('invalid_priority');
    db.prepare('update tasks set priority=?,updated_at=? where id=?').run(data.priority as number, new Date().toISOString(), task.id);
    appendEvent(db, 'task.priority', null, {taskId: task.id, priority: data.priority});
    json(res, 200, requireTask(db, task.id));
    return true;
  }
  if (url.pathname !== '/tasks') return false;
  if (req.method === 'GET') {
    // hito 7: el estado de fallo (conexión, ejecución, cancelación, capacidad) viaja con la tarea
    // panel de product owner: cuándo empezó su implementación y qué hace ahora, en una frase
    const failures = taskFailures(db), ordenes = ultimasOrdenes(db), inicios = comienzos(db), cerradas = cierres(db), esperan = teEsperan(db).tareas;
    // la foto de quien la lleva: yo, o el dueño de un issue ajeno (`owner = github:<usuario>`)
    const team = dataDir ? teamConfig(dataDir) : null, mio = team ? usuarioGithub(team, team.name, team.github) : null;
    const ownerGithub = (t: {owner?: string | null}) => t.owner?.startsWith('github:') ? t.owner.slice(7) : mio;
    json(res, 200, listTasks(db, {
      area: choice(url.searchParams.get('area'), areas),
      state: choice(url.searchParams.get('state'), states)
    }).map(task => conTurno(db, conAhora(withHold(db, failures.has(task.id) ? {...task, failure: failures.get(task.id)} : task), ordenes, inicios, cerradas))).map(t => ({...t, ownerGithub: ownerGithub(t), teEspera: esperan.has(t.id)})));
    return true;
  }
  if (req.method !== 'POST') return false;
  const data = await body(req);
  const area = choice(typeof data.area === 'string' ? data.area : '', areas);
  if (!text(data.title) || typeof data.spec !== 'string' ||
      !Array.isArray(data.acceptance) || !data.acceptance.every(v => typeof v === 'string')) {
    throw new Error('invalid_task');
  }
  if(data.assigneeRole!==undefined && !text(data.assigneeRole)
    || data.assigneeProvider!==undefined && !['codex','claude','opencode'].includes(data.assigneeProvider as string))
    throw new Error('invalid_worker_payload');
  if (data.priority !== undefined && !Number.isSafeInteger(data.priority)) throw new Error('invalid_priority');
  if (data.plannedMinutes !== undefined && !(Number.isSafeInteger(data.plannedMinutes) && (data.plannedMinutes as number) > 0)) throw new Error('invalid_planned_minutes');
  // hito 29: en equipo la tarea lleva su dueño (el título parecido a uno de un peer se pregunta al prepararla, en /spec)
  const team = dataDir ? teamConfig(dataDir) : null;
  // sin workers posibles (Unity): nace en cola y la lleva su turno de tarea al pulsar Empezar (tarea-turno.ts);
  // `--directa` en Unreal: la lleva el director y nace en marcha. El planificador no ve ninguna de las dos
  const unity = sinWorkers(dataDir), directa = data.directa === true || unity;
  const task = createTask(db, {
    ...(directa ? {directa: 1 as const, state: unity ? 'pendiente' as const : 'implementando' as const} : {}),
    title: data.title, spec: data.spec, area: area!, acceptance: data.acceptance,
    assigneeRole: data.assigneeRole as string | undefined ?? null,
    assigneeProvider: data.assigneeProvider as string | undefined ?? null,
    scope: data.scope === undefined ? [] : normalizedPaths(data.scope),
    leases: data.leases === undefined ? [] : normalizedPaths(data.leases),
    ...(data.priority === undefined ? {} : {priority: data.priority as number}),
    ...(data.plannedMinutes === undefined ? {} : {plannedMinutes: data.plannedMinutes as number}),
    ...(team ? {owner: identity(dataDir!).id} : {})
  }, linkedMessage(db, data.messageId));
  json(res, 201, task);
  return true;
}
