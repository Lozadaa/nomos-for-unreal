import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Run, Task } from './model.ts';
import type { Handler, WorkerContext } from './runner.ts';
import { readConfig, roleModel, tareaConfig } from './config.ts';
import { appendEvent, createMessage, status } from './store.ts';
import { enqueue } from './commands.ts';
import { writeAtomic } from './atomic.ts';
import { finishRun, startRun } from './repo/runs.ts';
import { updateRun } from './repo/worker.ts';
import { getTask, moveTask, requireTask } from './repo/tasks.ts';
import { launchCommand } from './handlers/worker-launch.ts';
import { liftHold } from './hold.ts';
import { nomosSkills } from './skills-install.ts';
import { transcriptDir } from './transcript.ts';
import { actividad, type Actividad } from './vivo/pasos.ts';
import { colorDe, nombreDe } from './vivo/identidad.ts';
import { origenDe } from './directa.ts';
import { reglasActivas } from './reglas.ts';
import { avisar, motivoLlano, reprogramar, sondearTurno, type Turno } from './director.ts';

/**
 * Cada tarea es un chat (docs/plan-tarea-chat.md). En un proyecto sin workers (Unity) una tarea directa la lleva un **turno
 * de tarea**: una sesión de Claude Code con rol `tarea`, lanzada como el director (mismo lanzador y mismo sondeo, director.ts)
 * con el encargo de esa tarea. Uno a la vez: hay un editor y una carpeta `Assets/`. Ningún modelo espera: al terminar su
 * turno se cierra, y el servicio lo relanza cuando la persona le escribe o pulsa Empezar.
 *
 * Lo que se ve en directo sale del servicio, no del modelo: cada sondeo lee lo nuevo de la transcripción de la sesión
 * (`~/.claude/projects/<raíz>/<sesión>.jsonl`, la misma que da los tokens). Es JSON por líneas con cada texto y cada
 * herramienta con sus argumentos, igual con Orca que como proceso; la salida del terminal es una TUI con colores y marcos
 * que habría que adivinar.
 */
export const ROL_TAREA = 'tarea';
export const POLL_TAREA_MS = 2500;
/** Más de esto sin nada nuevo y la línea viva lo dice con su cuenta («Pensando · 14 s»): nunca un «pensando» mudo. */
export const MUDO_MS = 10_000;

type RunFila = {id: string; taskId: string; metadata: string; sessionRef: string | null; startedAt: string};
const enMarcha = (db: DatabaseSync, taskId?: string) => db.prepare(`select id, task_id taskId, metadata, session_ref sessionRef, started_at startedAt
  from runs where role='tarea' and state='running' ${taskId ? 'and task_id=?' : ''} order by started_at limit 1`).get(...(taskId ? [taskId] : [])) as RunFila | undefined;
const despertando = (db: DatabaseSync) => db.prepare("select json_extract(payload,'$.taskId') t from commands where type='tarea.wake' and state in ('pending','running')")
  .all().map(r => r.t as string);
const cell = (v: unknown, n = 140) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

export type EstadoTurno = 'trabajando' | 'arrancando' | 'siguiente' | null;
/** Cómo está el turno de una tarea: con su agente en marcha, arrancando, esperando a que acabe otra, o sin pedir. */
export function turnoDe(db: DatabaseSync, taskId: string): EstadoTurno {
  if (enMarcha(db, taskId)) return 'trabajando';
  if (despertando(db).includes(taskId)) return 'arrancando';
  return db.prepare('select siguiente_at s from tasks where id=?').get(taskId)?.s ? 'siguiente' : null;
}

/** Empezar (fila, detalle, menú o `nomos task empezar`): pide su turno; arranca ya si no hay otra en marcha, si no queda «Siguiente». */
export function empezarTarea(db: DatabaseSync, taskId: string, por = 'persona'): {turno: EstadoTurno} {
  const task = requireTask(db, taskId);
  if (task.state === 'done' || !task.directa) throw new Error('invalid_transition');
  const turno = turnoDe(db, task.id);
  if (turno) return {turno};
  db.prepare('update tasks set siguiente_at=?, updated_at=? where id=?').run(new Date().toISOString(), new Date().toISOString(), task.id);
  appendEvent(db, 'tarea.pedida', null, {taskId: task.id, por});
  tareaTick(db);
  return {turno: turnoDe(db, task.id)};
}

/** Parar: si trabaja, el siguiente sondeo (al momento) mata su terminal y la deja en cola con por dónde iba; si esperaba, deja de esperar. */
export function pararTarea(db: DatabaseSync, taskId: string, por = 'persona'): {turno: EstadoTurno; parando: boolean} {
  const task = requireTask(db, taskId);
  const pedida = !!db.prepare('select siguiente_at s from tasks where id=?').get(task.id)?.s;
  db.prepare('update tasks set siguiente_at=null where id=?').run(task.id);
  const run = enMarcha(db, task.id);
  if (run) {
    updateRun(db, run.id, {parar: true});
    enqueue(db, 'tarea.poll', {runId: run.id}, `tarea.poll:${run.id}:parar`);
    return {turno: 'trabajando', parando: true};
  }
  if (pedida) appendEvent(db, 'tarea.parada', null, {taskId: task.id, por, texto: 'Ya no espera su turno'});
  return {turno: turnoDe(db, task.id), parando: false};
}

/** Escribir en el chat de una tarea (la persona, o el orquestador que reenvía). Si su agente trabaja, se lo entrega el siguiente
 *  sondeo; si no, pide su turno y la relanza (o queda «Siguiente»). */
export function escribirATarea(db: DatabaseSync, taskId: string, text: string, origin: string): {messageId: string; seq: number; turno: EstadoTurno} {
  const task = requireTask(db, taskId);
  if (!text.trim()) throw new Error('empty_text');
  const m = createMessage(db, text, origin, {tarea: task.id});
  // la persona contestó: lo que esperaba de ella ya no espera
  if (teEsperaPorTurno(task.waitReason)) db.prepare('update tasks set wait_reason=null where id=?').run(task.id);
  if (task.state !== 'done' && task.directa && !turnoDe(db, task.id)) {
    db.prepare('update tasks set siguiente_at=? where id=?').run(new Date().toISOString(), task.id);
    tareaTick(db);
  }
  return {...m, turno: turnoDe(db, task.id)};
}

// tras un reinicio, el turno que quedó «en marcha» se sondea enseguida (su terminal ya no existe y se cierra)
const sondeadas = new WeakMap<DatabaseSync, Set<string>>();

/** Pasada del planificador (sin IA): vigila el turno en marcha y, si no hay ninguno, arranca el pedido más antiguo. */
export function tareaTick(db: DatabaseSync, now = Date.now()): void {
  const run = enMarcha(db);
  if (run) {
    const vistas = sondeadas.get(db) ?? new Set<string>();
    sondeadas.set(db, vistas);
    if (!vistas.has(run.id)) { vistas.add(run.id); reprogramar(db, turnoTarea(), run.id, 'arranque', now - POLL_TAREA_MS); }
    else if (now > Date.parse(JSON.parse(run.metadata).deadlineAt)) reprogramar(db, turnoTarea(), run.id, 'plazo', now - POLL_TAREA_MS);
    return;
  }
  if (despertando(db).length || status(db).paused) return;
  const next = db.prepare("select id, siguiente_at s from tasks where siguiente_at is not null and state!='done' and directa=1 order by siguiente_at, rowid limit 1").get();
  if (next) enqueue(db, 'tarea.wake', {taskId: next.id}, `tarea.wake:${next.id}:${next.s}`);
}

/** Lanza el turno de una tarea en la raíz del juego con el mismo lanzador que el director. */
export const tareaWake: Handler = async (cmd, ctx) => {
  const {db, orca, dataDir, projectDir} = ctx, taskId = (cmd.payload as {taskId: string}).taskId;
  if (enMarcha(db)) return {skipped: 'otra tarea en marcha'};
  const task = getTask(db, taskId);
  if (!task || task.state === 'done' || !task.siguienteAt) return {skipped: 'ya no se pide'};
  db.prepare('update tasks set siguiente_at=null, wait_reason=null, blocked_reason=null where id=?').run(task.id);
  // una espera puesta antes («En cola: va después de…») ya no vale: alguien la empezó, y taparía por qué vuelve a la cola
  liftHold(db, task.id, 'Empezada');
  if (task.state !== 'implementando') moveTask(db, task.id, 'implementando', 'Empezada', origenDe(db, task.id));
  const leidos = sinLeer(db, task.id);
  const file = join(dataDir, 'tareas', `${task.id}.md`);
  mkdirSync(join(dataDir, 'tareas'), {recursive: true});
  writeAtomic(file, renderTareaBrief(db, dataDir, task.id));
  const config = readConfig(dataDir), model = roleModel(config, 'implementacion'), sessionId = randomUUID(), {maxMinutes} = tareaConfig(config);
  const run = startRun(db, {taskId: task.id, role: ROL_TAREA, provider: 'claude', model,
    metadata: {sessionId, model, phase: 'running', deadlineAt: new Date(Date.now() + maxMinutes * 60_000).toISOString()}});
  try {
    if (!orca.terminalCreate) throw new Error('orca: no puede abrir un terminal para la tarea');
    const path = relative(projectDir, file).replace(/\\/g, '/');
    const handle = await orca.terminalCreate(projectDir, `nomos-tarea-${task.id.slice(0, 8)}`,
      `${launchCommand('claude', model, 'nomos', sessionId)} "Eres el agente de una tarea de Nomos: lee ${path} y haz lo que dice"`);
    updateRun(db, run.id, {}, {sessionRef: handle});
  } catch (error) {
    const motivo = motivoLlano(error instanceof Error ? error.message : String(error)).replace('al director', 'al agente');
    finishRun(db, run.id, 'failed', motivo);
    moveTask(db, task.id, 'pendiente', `No pude arrancar al agente: ${motivo}`, origenDe(db, task.id));
    appendEvent(db, 'tarea.fallo', null, {taskId: task.id, texto: motivo});
    return {fallo: motivo};
  }
  for (const m of leidos) acusar(db, m.id);
  reprogramar(db, turnoTarea(), run.id);
  return {runId: run.id};
};

export const tareaPoll: Handler = (cmd, ctx) => sondearTurno((cmd.payload as {runId: string}).runId, ctx, turnoTarea(ctx));

function turnoTarea(ctx?: Pick<WorkerContext, 'db' | 'orca' | 'dataDir' | 'projectDir'>): Turno {
  return {tipo: 'tarea.poll', pollMs: POLL_TAREA_MS, quien: 'El agente de la tarea', maxMinutes: ctx ? tareaConfig(readConfig(ctx.dataDir)).maxMinutes : 0,
    alLeer: async run => {
      if (!ctx) return;
      leerTranscripcion(ctx.db, ctx.projectDir, run);
      await entregar(ctx, run);
    },
    alCerrar: (run, motivo) => { if (ctx) cerrarTurno(ctx.db, run, motivo, tareaConfig(readConfig(ctx.dataDir)).maxMinutes, ctx.projectDir); }};
}

/** Mensajes de su chat que su agente aún no recibió. */
const sinLeer = (db: DatabaseSync, taskId: string) =>
  db.prepare('select id, text from messages where task_id=? and acked_at is null order by created_at, rowid').all(taskId) as {id: string; text: string}[];
function acusar(db: DatabaseSync, id: string, runId?: string): void {
  db.prepare('update messages set acked_at=? where id=? and acked_at is null').run(new Date().toISOString(), id);
  appendEvent(db, 'message.read', id, {session: ROL_TAREA, tarea: true, ...(runId ? {runId} : {})});
}

/** Lo entregado a mitad de turno que su sesión nunca llegó a leer vuelve a «sin leer». Con el lanzador por proceso
 *  (sin TTY) un envío espera a que acabe el `claude -p` en curso: si el turno se cierra antes, se perdía marcado como leído. */
function noRecibidos(db: DatabaseSync, projectDir: string, run: Run): number {
  const entregados = db.prepare(`select m.id, m.text from messages m join events e on e.message_id=m.id and e.type='message.read'
    and json_extract(e.payload,'$.runId')=? where m.task_id=?`).all(run.id, run.taskId) as {id: string; text: string}[];
  if (!entregados.length) return 0;
  const file = run.metadata.sessionId ? join(transcriptDir(projectDir), `${run.metadata.sessionId}.jsonl`) : '';
  // lo que le llegó como mensaje de usuario, en una sola línea
  const plano = (s: string) => s.replace(/\s+/g, ' ').trim();
  const leido = plano((file && existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').map(l => {
    try { const c = JSON.parse(l)?.message?.content; return l.includes('"type":"user"') ? (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b: any) => b?.text ?? '').join(' ') : '') : ''; }
    catch { return ''; }
  }).join(' '));
  let n = 0;
  for (const m of entregados) {
    if (leido.includes(plano(m.text))) continue;
    db.prepare('update messages set acked_at=null where id=?').run(m.id);
    n++;
  }
  return n;
}

/** Lo que la persona escribe mientras trabaja le llega como un mensaje más (Claude Code lo encola tras lo que está haciendo). */
async function entregar(ctx: Pick<WorkerContext, 'db' | 'orca'>, run: Run): Promise<void> {
  if (!run.sessionRef) return;
  for (const m of sinLeer(ctx.db, run.taskId)) {
    await ctx.orca.terminalSend(run.sessionRef, `Mensaje de la persona en el chat de esta tarea: ${m.text.replace(/\s+/g, ' ').trim()}`);
    acusar(ctx.db, m.id, run.id);
  }
}

/** Qué hace al usar una herramienta, en una frase para la línea viva. */
export function fraseDe(nombre: string, input: Record<string, any> = {}): string {
  const archivo = basename(String(input.file_path ?? input.notebook_path ?? input.path ?? ''));
  switch (nombre) {
    case 'Read': return /\.(png|jpe?g|gif|webp)$/i.test(archivo) ? `Mirando la captura ${archivo}` : `Leyendo ${archivo}`;
    case 'Write': return `Escribiendo ${archivo}`;
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return `Cambiando ${archivo}`;
    case 'Grep': return `Buscando «${cell(input.pattern, 40)}» en el código`;
    case 'Glob': return `Buscando archivos ${cell(input.pattern, 40)}`;
    case 'TodoWrite': return 'Ordenando sus pasos';
    case 'Skill': return `Leyendo la guía ${cell(input.skill ?? input.command, 40)}`;
    case 'Task': case 'Agent': return `Delegando: ${cell(input.description, 60)}`;
    case 'WebSearch': return `Buscando en la web: ${cell(input.query, 60)}`;
    case 'WebFetch': return 'Leyendo una página web';
    case 'Bash': case 'PowerShell': {
      const orden = String(input.command ?? '');
      const texto = /--texto\s+(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(orden);
      if (/\bunity\s+paso\b/.test(orden)) return `Dando un paso en el editor${texto ? `: ${cell(texto[1] ?? texto[2] ?? texto[3], 80)}` : ''}`;
      if (/\bunity\s+probar\b/.test(orden)) return 'Probando el juego en Play';
      if (/\bunity\s+importar\b/.test(orden)) return 'Importando un asset';
      if (/\btask\s+hecha\b/.test(orden)) return 'Cerrando la tarea';
      if (/\bnomos(\.ts"?)?\b.*\bexiste\b/.test(orden)) return 'Mirando qué hay ya en el proyecto';
      return `Ejecutando: ${cell(input.description || orden, 70)}`;
    }
    default: return `Usando ${nombre}`;
  }
}
const tocaArchivo: Record<string, string> = {Write: 'escribió', Edit: 'cambió', MultiEdit: 'cambió', NotebookEdit: 'cambió'};

/** Lee lo nuevo de la transcripción de su sesión: lo que dice va al chat (`tarea.dice`), cada archivo que toca (`tarea.toca`) y la línea viva a la run. */
export function leerTranscripcion(db: DatabaseSync, projectDir: string, run: Run): void {
  if (!run.metadata.sessionId) return;
  const file = join(transcriptDir(projectDir), `${run.metadata.sessionId}.jsonl`);
  if (!existsSync(file)) return;
  const from = run.metadata.tByte ?? 0, size = statSync(file).size;
  if (size <= from) return;
  const buffer = Buffer.alloc(size - from), fd = openSync(file, 'r');
  try { readSync(fd, buffer, 0, buffer.length, from); } finally { closeSync(fd); }
  // solo líneas completas: la última puede estar a medio escribir
  const end = buffer.lastIndexOf(10) + 1;
  if (!end) return;
  let ahora = run.metadata.ahora;
  const base = {taskId: run.taskId, runId: run.id};
  for (const line of buffer.subarray(0, end).toString('utf8').split('\n')) {
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    const at = typeof e?.timestamp === 'string' ? e.timestamp : new Date().toISOString();
    const content = Array.isArray(e?.message?.content) ? e.message.content : [];
    if (e?.type === 'assistant') for (const b of content) {
      if (b?.type === 'text' && String(b.text ?? '').trim()) {
        appendEvent(db, 'tarea.dice', null, {...base, texto: String(b.text).trim().slice(0, 4000)});
        ahora = {tipo: 'hace', texto: 'Escribiéndote en el chat', at, previo: ahora?.previo};
      } else if (b?.type === 'thinking') ahora = {tipo: 'pensando', texto: 'Pensando', at, previo: ahora?.tipo === 'hace' ? ahora.texto : ahora?.previo};
      else if (b?.type === 'tool_use') {
        const texto = fraseDe(String(b.name), b.input ?? {});
        ahora = {tipo: 'hace', texto, at, previo: texto};
        const p = b.input?.file_path ?? b.input?.notebook_path;
        if (tocaArchivo[b.name] && typeof p === 'string')
          appendEvent(db, 'tarea.toca', null, {...base, archivo: relative(projectDir, p).replace(/\\/g, '/') || basename(p), accion: tocaArchivo[b.name]});
      }
    }
    // llegó el resultado de una herramienta: ahora piensa qué hacer con él
    else if (e?.type === 'user' && content.some((b: any) => b?.type === 'tool_result'))
      ahora = {tipo: 'pensando', texto: 'Pensando', at, previo: ahora?.previo ?? ahora?.texto};
  }
  updateRun(db, run.id, {tByte: from + end, ...(ahora ? {ahora} : {})});
}

/** La línea viva: lo que hace ahora, o «Pensando · lo último: … · 14 s» si lleva rato sin nada nuevo. Nunca muda. */
export function lineaViva(meta: Run['metadata'], startedAt: string, now = Date.now()): string {
  const s = (iso: string) => Math.max(0, Math.round((now - Date.parse(iso)) / 1000)), a = meta.ahora;
  if (!a) { const t = s(startedAt); return t * 1000 > MUDO_MS ? `Arrancando Claude Code · ${t} s` : 'Arrancando Claude Code'; }
  const t = s(a.at), cuenta = t * 1000 > MUDO_MS ? ` · ${t} s` : '';
  if (a.tipo === 'pensando') return `Pensando${a.previo ? ` · lo último: ${a.previo}` : ''}${cuenta}`;
  return a.texto + cuenta;
}

/** La línea viva de la tarea que trabaja, o null. */
/** Por qué está en cola una directa (la última vuelta a `pendiente`: parada, sin tiempo, te pregunta), o null. */
export function motivoEnCola(db: DatabaseSync, taskId: string): string | null {
  const r = db.prepare("select json_extract(payload,'$.reason') r from events where type='task.moved' and json_extract(payload,'$.taskId')=? and json_extract(payload,'$.state')='pendiente' order by seq desc limit 1").get(taskId);
  return (r?.r as string | null | undefined) ?? null;
}

export function ahoraDeTarea(db: DatabaseSync, taskId: string, now = Date.now()): string | null {
  const run = enMarcha(db, taskId);
  return run ? lineaViva(JSON.parse(run.metadata), run.startedAt, now) : null;
}

/** Pasos que empezó en el editor y no cerró (`vivo.paso` en `ahora` sin `hecho` ni `error`). */
function aMedias(db: DatabaseSync, taskId: string, desde: string): string[] {
  const ultimo = new Map<string, {estado: string; texto: string}>();
  for (const r of db.prepare(`select payload from events where type='vivo.paso' and json_extract(payload,'$.taskId')=? and created_at>=? order by seq`).all(taskId, desde)) {
    const p = JSON.parse(r.payload as string);
    ultimo.set(p.id, {estado: p.estado, texto: p.texto});
  }
  return [...ultimo.values()].filter(p => p.estado === 'ahora').map(p => `«${p.texto}»`);
}

/** La tarea espera a la persona porque su agente acabó el turno pidiéndole algo (`wait_reason` que pone cerrarTurno). */
export const teEsperaPorTurno = (waitReason?: string | null) => !!waitReason && /^Te (pregunta|espera):/.test(waitReason);

/** Al cerrar su turno: hecha → lo dice el chat general; si no, vuelve a la cola con por dónde iba (y si pregunta, te espera). */
export function cerrarTurno(db: DatabaseSync, run: Run, motivo: 'hecho' | 'tope' | 'perdido' | 'parada', maxMinutes = 0, projectDir?: string): void {
  const task = getTask(db, run.taskId);
  if (!task) return;
  // lo que no llegó a leer lo relanza (salvo que la persona la parara: entonces espera a Empezar, con el mensaje en su encargo)
  const perdidos = projectDir ? noRecibidos(db, projectDir, run) : 0;
  if (perdidos && motivo !== 'parada' && task.state !== 'done') db.prepare('update tasks set siguiente_at=? where id=?').run(new Date().toISOString(), task.id);
  const origen = origenDe(db, task.id), titulo = cell(task.title, 80);
  if (task.state === 'done') {
    if (origen) avisar(db, origen, 'tarea_hecha', `«${titulo}» está hecha.`, {taskId: task.id});
    tareaTick(db);
    return;
  }
  const dijo = db.prepare("select json_extract(payload,'$.texto') t from events where type='tarea.dice' and json_extract(payload,'$.runId')=? order by seq desc limit 1").get(run.id)?.t as string | undefined;
  const iba = run.metadata.ahora?.previo ?? run.metadata.ahora?.texto;
  const pregunta = motivo === 'hecho' && !!dijo && /[?？]\s*$/.test(dijo.trim());
  // acabó su turno por su cuenta sin cerrarla y sin nada sin leer que la relance: se paró porque necesita a la persona,
  // lo diga como pregunta («¿Pulsas…?») o no («Abre Unity y sigo.»). Las dos te esperan; no son cola.
  const teEspera = motivo === 'hecho' && !!dijo && !perdidos;
  let reason = motivo === 'parada' ? `Parada por la persona${iba ? `; iba por: ${iba}` : ''}`
    : motivo === 'tope' ? `Se le acabó el tiempo de su turno (${maxMinutes} min)${iba ? `; iba por: ${iba}` : ''}`
    : motivo === 'perdido' ? 'Su sesión se cerró sola (el servicio se reinició o el proceso murió)'
    : pregunta ? `Te pregunta: ${cell(dijo, 200)}`
    : teEspera ? `Te espera: ${cell(dijo, 200)}`
    : `Terminó su turno sin cerrarla${dijo ? `: ${cell(dijo, 160)}` : ''}`;
  const medias = aMedias(db, task.id, run.startedAt);
  if (medias.length) reason += `. Dejó a medias en el editor: ${medias.join(', ')}`;
  moveTask(db, task.id, 'pendiente', reason, origen);
  if (teEspera) {
    db.prepare('update tasks set wait_reason=?, updated_at=? where id=?').run(reason, new Date().toISOString(), task.id);
    appendEvent(db, 'task.waiting', null, {taskId: task.id, reason});
    if (origen) avisar(db, origen, 'tarea_pregunta', pregunta ? `«${titulo}» te pregunta algo en su chat.` : `«${titulo}» se paró y te espera en su chat.`, {taskId: task.id});
  } else if (motivo !== 'parada' && origen) avisar(db, origen, 'tarea_cola', `«${titulo}» volvió a la cola: ${reason}`, {taskId: task.id});
  tareaTick(db);
}

export type ItemChat = {at: string; tipo: 'mensaje' | 'agente' | 'paso' | 'archivo' | 'estado'; texto: string;
  /** mensaje: quién lo escribe y si su agente ya lo recibió */ de?: 'persona' | 'nomos'; id?: string; leido?: boolean;
  /** agente: nombre y color de quien lo dice */ nombre?: string; color?: string;
  /** paso: la actividad de siempre (vivo/pasos.ts) */ paso?: Actividad; archivo?: string};

/** `GET /tasks/<id>/chat`: el turno, la línea viva y la conversación de la tarea, en orden. */
export function chatDeTarea(db: DatabaseSync, taskId: string, now = Date.now()) {
  const task = requireTask(db, taskId), run = enMarcha(db, task.id);
  const quien = (runId: string) => { const r = {id: runId, taskId: task.id, role: ROL_TAREA}; return {nombre: nombreDe(r), color: colorDe(r)}; };
  const items: ItemChat[] = [];
  for (const m of db.prepare('select id, text, origin, created_at at, acked_at leido from messages where task_id=? order by created_at, rowid').all(task.id))
    items.push({at: m.at as string, tipo: 'mensaje', texto: m.text as string, id: m.id as string, de: m.origin === 'director' ? 'nomos' : 'persona', leido: !!m.leido});
  for (const e of db.prepare(`select type, payload, created_at at from events where type in ('tarea.dice','tarea.toca','task.moved','tarea.parada','tarea.fallo')
    and json_extract(payload,'$.taskId')=? order by seq`).all(task.id)) {
    const p = JSON.parse(e.payload as string), at = e.at as string;
    if (e.type === 'tarea.dice') items.push({at, tipo: 'agente', texto: p.texto, ...quien(p.runId)});
    else if (e.type === 'tarea.toca') items.push({at, tipo: 'archivo', texto: `${quien(p.runId).nombre} ${p.accion} ${p.archivo}`, archivo: p.archivo, ...quien(p.runId)});
    else if (e.type === 'task.moved') items.push({at, tipo: 'estado', texto: p.state === 'done' ? `Hecha${p.reason ? `: ${p.reason}` : ''}`
      : p.state === 'cerrando' ? '' : p.reason ?? ''});
    else items.push({at, tipo: 'estado', texto: p.texto});
  }
  const pasos = db.prepare(`select type, payload, created_at from events where type='vivo.paso' and json_extract(payload,'$.taskId')=? order by seq`).all(task.id);
  for (const a of actividad(db, pasos, [], now)) items.push({at: a.at, tipo: 'paso', texto: a.texto, paso: a});
  const turno = turnoDe(db, task.id), meta = run ? JSON.parse(run.metadata) as Run['metadata'] : null;
  return {taskId: task.id, turno,
    agente: run ? {runId: run.id, ...quien(run.id), desde: run.startedAt} : null,
    ahora: run && meta ? lineaViva(meta, run.startedAt, now) : null,
    items: items.filter(i => i.texto).sort((a, b) => a.at.localeCompare(b.at)).slice(-300)};
}

/** El encargo del turno (plantilla en references/brief-tarea.md): la spec, lo ya hecho en esta tarea y su chat. */
export function renderTareaBrief(db: DatabaseSync, dataDir: string, taskId: string, now = new Date()): string {
  const task = requireTask(db, taskId) as Task;
  const chat = chatDeTarea(db, task.id, now.getTime()).items;
  const hecho = chat.filter(i => i.tipo === 'paso' || i.tipo === 'archivo').slice(-15).map(i => i.tipo === 'paso'
    ? `- ${i.at.slice(11, 16)} paso ${i.paso!.estado === 'hecho' ? 'hecho' : i.paso!.estado === 'error' ? `falló (${i.paso!.error ?? ''})` : 'a medias'}: ${cell(i.texto)}${i.paso!.deshecho ? ' (deshecho por la persona)' : ''}`
    : `- ${i.at.slice(11, 16)} ${cell(i.texto)}`);
  const conversacion = chat.filter(i => i.tipo === 'mensaje' || i.tipo === 'agente' || i.tipo === 'estado').slice(-12).map(i =>
    i.tipo === 'mensaje' ? `- ${i.at.slice(11, 16)} ${i.de === 'nomos' ? 'Nomos (orquestador)' : 'La persona'}${i.leido ? '' : ' (nuevo)'}: «${cell(i.texto, 600)}»`
    : i.tipo === 'agente' ? `- ${i.at.slice(11, 16)} Tú (turno anterior): ${cell(i.texto, 300)}` : `- ${i.at.slice(11, 16)} ${cell(i.texto)}`);
  const values: Record<string, string> = {
    titulo: task.title, id: task.id, now: now.toISOString().slice(0, 16).replace('T', ' '), data: dataDir,
    nomos: `node "${join(nomosSkills, 'nomos', 'scripts', 'nomos.ts')}"`,
    spec: task.spec.trim() || task.title,
    criterios: task.acceptance.length ? task.acceptance.map(c => `- ${c}`).join('\n') : '- Lo que pide, hecho y probado.',
    hecho: hecho.join('\n') || 'Nada todavía: es su primer turno.',
    chat: conversacion.join('\n') || 'Nadie le ha escrito todavía.',
    reglas: (r => r.length ? ['## Reglas de esta persona', '', ...r.map(x => `- ${cell(x.texto)}`), '', ''].join('\n') : '')(reglasActivas(db)),
  };
  const template = readFileSync(join(nomosSkills, 'nomos', 'references', 'brief-tarea.md'), 'utf8');
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '');
}
