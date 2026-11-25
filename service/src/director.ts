import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { autonomous, directorConfig, readConfig, roleModel } from './config.ts';
import { autoOption } from './decisiones-auto.ts';
import { read } from './repo/rows.ts';
import type { Decision, Run } from './model.ts';
import type { Handler, WorkerContext } from './runner.ts';
import { enqueue } from './commands.ts';
import { writeAtomic } from './atomic.ts';
import { finishRun, startRun } from './repo/runs.ts';
import { requireRun, updateRun } from './repo/worker.ts';
import { launchCommand } from './handlers/worker-launch.ts';
import { listDecisions } from './repo/decisions.ts';
import { listLeases } from './leases.ts';
import { listPeers, teamConfig } from './team.ts';
import { nomosSkills } from './skills-install.ts';
import { listarPedidos } from './pedidos.ts';
import { requiredTypes } from './watcher-cursors.ts';
import { appendEvent, status, type EventRow } from './store.ts';
import { motorDe } from './motor.ts';
import { correccionesAnotadas, reglasActivas } from './reglas.ts';
import { lineaAssets } from './unity/assets.ts';
import { ahoraDeTarea, turnoDe } from './tarea-turno.ts';

/** Hito 27: lo que despierta al director (SKILL.md paso 3, Decisiones y «Por aprobar», equipo y conflictos). */
export const wakeTypes = [...new Set(['message.received', 'run.finished', 'worker.waiting', 'command.failed', 'review.finished', 'test.failed',
  'task.moved', 'integration.completed', 'task.closing_blocked', ...requiredTypes, 'team.joined', 'team.request', 'lease.conflict', 'integration.conflict'])];
const cell = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);
/** Candela 2026-11-10: el brief cortaba el mensaje a 90 caracteres y el director inventó otro juego. El texto entero va a
 *  `<datos>/mensajes/<id>.md` y el brief manda leerlo. */
function whole(dataDir: string, m: {id: unknown; text: unknown}): string {
  const text = String(m.text ?? '');
  if (text.replace(/\s+/g, ' ').trim().length <= 90) return '';
  const dir = join(dataDir, 'mensajes');
  mkdirSync(dir, {recursive: true});
  writeFileSync(join(dir, `${m.id}.md`), text);
  return ` → recortado: léelo entero en \`${basename(dataDir)}/mensajes/${m.id}.md\` antes de actuar`;
}
const short = (id: unknown) => String(id ?? '').slice(0, 8);
const more = (rows: string[], max: number, empty: string, tail = (n: number) => `… ${n} más`) =>
  !rows.length ? [empty] : rows.length > max ? [...rows.slice(0, max), tail(rows.length - max)] : rows;

/** Eventos que despiertan, posteriores al cursor propio `director.wake_seq`; lo que provoca el propio director no cuenta. */
export function pendingWake(db: DatabaseSync, dataDir: string): EventRow[] {
  const since = Number(db.prepare('select wake_seq from director where id=1').get()!.wake_seq);
  return db.prepare(`select seq,id,type,message_id messageId,payload,created_at createdAt from events where seq>? and type in (${wakeTypes.map(() => '?').join(',')}) order by seq`)
    .all(since, ...wakeTypes).map(r => ({...r, payload: JSON.parse(r.payload as string)}) as EventRow)
    .filter(e => e.payload.taskId !== 'director' && !String(e.payload.type ?? '').startsWith('director.') && !e.payload.tarea && !serviceHandles(db, dataDir, e));
}

/** Experimento metras 2026-11-08 (40 despertares, casi todos rutinarios): lo que el servicio ya mueve solo no despierta.
 *  Quedan mensajes, esperas, fallos, Decisiones que no se resuelven solas y hallazgos que nadie reenvió. */
function serviceHandles(db: DatabaseSync, dataDir: string, e: EventRow): boolean {
  const p = e.payload as Record<string, any>;
  // el servicio reenvió los hallazgos al responsable (corrección en cola tras el evento)
  const forwarded = () => !!db.prepare(`select 1 from commands where type='worker.send' and created_at>=?
    and json_extract(payload,'$.runId') in (select id from runs where task_id=?)`).get(e.createdAt, p.taskId ?? '');
  switch (e.type) {
    // la revisión tras NOMOS_DONE, la integración tras aprobar y el cierre tras integrar los pide el servicio
    case 'task.moved': case 'integration.completed': return true;
    // el cierre de un turno de tarea lo cuenta el servicio en el chat (tarea-turno.ts)
    case 'run.finished': return p.state === 'done' || p.rol === 'tarea';
    case 'review.finished': return !p.stale && (p.approved || forwarded());
    case 'test.failed': return forwarded();
    case 'decision.opened': case 'decision.updated': {
      const d = read<Decision>(db, 'decisions', p.decisionId);
      return !!d && autoOption(d, 0, autonomous(readConfig(dataDir))) !== null;
    }
    default: return false;
  }
}

/** Bloques `ajuste` que movió la persona, con su último valor y el mensaje al que pertenecen (los 3 más recientes). */
function ajustesMovidos(db: DatabaseSync): string[] {
  const lineas: string[] = [], vistos = new Set<string>();
  for (const f of db.prepare("select message_id m, payload from events where type='message.block_adjusted' order by seq desc limit 50").all()) {
    const {bloqueId, valor} = JSON.parse(f.payload as string), clave = `${f.m}/${bloqueId}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    const bloque = db.prepare("select payload from events where message_id=? and type in ('message.replied','reply.published') order by seq desc").all(f.m as string)
      .flatMap(e => JSON.parse(e.payload as string).bloques ?? []).find((b: any) => b.id === bloqueId);
    const texto = cell(db.prepare('select text from messages where id=?').get(f.m as string)?.text);
    const cifra = typeof valor === 'number' ? String(Math.round(valor * 100) / 100).replace('.', ',') : String(valor);
    lineas.push(`- La persona dejó ${cell(bloque?.etiqueta ?? bloqueId)} en ${cifra}${bloque?.unidad ?? ''} (en «${texto}»)`);
    if (lineas.length === 3) break;
  }
  return lineas;
}

/** `nomos brief director`: ≤ 60 líneas para decidir sin historial (plantilla en references/brief-director.md). */
export function renderDirectorBrief(db: DatabaseSync, dataDir: string, now = new Date()): string {
  const config = readConfig(dataDir) as {jam?: {enabled?: boolean; days?: number; start?: string}};
  // tarea-chat: en Unity cada tarea la lleva su turno de tarea; el director orquesta
  const unity = motorDe(dirname(resolve(dataDir))) === 'unity';
  const turnoLinea = (id: string) => (t => t === 'trabajando' ? `su agente trabaja: ${ahoraDeTarea(db, id) ?? ''}` : t === 'siguiente' ? 'siguiente (espera a la que está en marcha)'
    : t === 'arrancando' ? 'arrancando su agente' : 'en cola: arráncala con task empezar')(turnoDe(db, id));
  const title = (id: unknown) => cell((db.prepare('select title from tasks where id=?').get(String(id ?? ''))?.title as string) ?? id);
  const tasks = db.prepare("select id,title,state,blocked_reason blocked,wait_reason wait,directa from tasks where state!='done' order by updated_at desc").all();
  // último evento de cada tarea, entre los 5 000 más recientes (Block Kings tiene 100 000)
  const last = new Map(db.prepare(`select json_extract(payload,'$.taskId') t,type from events where seq>(select coalesce(max(seq),0)-5000 from events)
    and json_extract(payload,'$.taskId') is not null order by seq`).all().map(r => [r.t as string, r.type as string]));
  const mine = listLeases(db).map(l => l.path.toLowerCase());
  const equipo = teamConfig(dataDir) ? ['## Equipo', '', ...more(listPeers(db, now.getTime()).map(p => {
    const clash = p.leases.filter(l => mine.includes(l.path.toLowerCase())).map(l => l.path.split('/').at(-1));
    return `- ${p.name} (${p.frente}): ${p.present ? 'presente' : 'ausente'} · ${p.tasks.length} tareas · reservas ${p.leases.map(l => l.path.split('/').at(-1)).join(', ') || '—'}`
      + ` · build ${p.build?.commit.slice(0, 7) ?? '—'}${clash.length ? ` · aviso: también reservas ${clash.join(', ')}` : ''}`;
  }), 3, 'Nadie más todavía.'), '', ''].join('\n') : '';
  const closing = tasks.filter(t => /^\s*cierre/i.test(t.title as string)).at(-1);
  const jam = config.jam?.enabled && config.jam.start ? ` · día ${Math.floor((now.getTime() - Date.parse(config.jam.start)) / 86_400_000) + 1} de ${config.jam.days}` : '';
  const approvals = db.prepare("select task_id t from approvals where state='pending' order by created_at").all();
  const messages = db.prepare(`select m.id,m.text,e.seq,json_extract(e.payload,'$.respondeA.pregunta') pregunta from messages m join events e on e.message_id=m.id and e.type='message.received'
    where m.replied_at is null and m.task_id is null order by e.seq`).all();
  const events = pendingWake(db, dataDir), waiting = db.prepare("select id,task_id t from runs where state='running' and json_extract(metadata,'$.waiting')").all();
  const actions = [
    ...messages.map(m => `\`nomos ack ${m.seq} --session director\` y \`nomos reply ${m.id} -- '<respuesta>'\``),
    ...waiting.map(r => `\`nomos worker send ${r.id} --text '<respuesta>'\` (espera en ${title(r.t)})`),
    ...tasks.filter(t => t.state === 'revisando' && !t.blocked).map(t => `\`nomos task review ${t.id}\` (${cell(t.title)})`),
    ...tasks.filter(t => t.state === 'integrando' && !t.blocked).map(t => `\`nomos task integrate ${t.id}\` (${cell(t.title)})`),
  ].slice(0, 3).map((a, i) => `${i + 1}. ${a}`);
  const values: Record<string, string> = {now: now.toISOString().slice(0, 16).replace('T', ' '), data: dataDir, equipo,
    nomos: `node "${join(nomosSkills, 'nomos', 'scripts', 'nomos.ts')}"`,
    hito: closing ? `${cell(closing.title)} (${short(closing.id)}, ${closing.state})${jam}` : `Sin tarea de cierre abierta${jam}`,
    tareas: more(tasks.map(t => `- ${t.state} · ${cell(t.title)} (${short(t.id)}) · ${t.directa ? (unity ? turnoLinea(t.id as string) : 'la llevas tú (ciérrala con task hecha)') :`último: ${last.get(t.id as string) ?? '—'}`}${t.blocked || t.wait ? ` · ${cell(t.blocked ?? t.wait)}` : ''}`), 8, 'Ninguna abierta.').join('\n'),
    pendientes: more([...listDecisions(db, 'open').map(d => `- Decisión ${short(d.id)} · ${title(d.taskId)}: ${cell(d.reason)}`),
      ...approvals.map(a => `- Por aprobar: ${title(a.t)}`),
      // lo que solo puede hacer el usuario a mano (PBRGen en el navegador): docs/pedidos/ del juego, ya integrado
      ...listarPedidos(dirname(resolve(dataDir))).filter(p => p.estado === 'pendiente').map(p => `- Pedido manual ${p.id} (${p.para}): ${cell(p.prompt)} → ${p.destino}/`)],
      4, 'Nada pendiente.').join('\n'),
    mensajes: more(messages.map(m => `- seq ${m.seq} · ${m.id} · ${m.pregunta ? `responde a «${cell(m.pregunta)}»: ` : ''}«${cell(m.text)}»${whole(dataDir, m)}`), 3, 'Ninguno.').join('\n'),
    eventos: (events.length > 6 ? [`… ${events.length - 6} anteriores`] : []).concat(events.slice(-6).map(e =>
      `- ${e.seq} ${e.type} · ${cell(e.payload.text ?? (e.payload.taskId ? title(e.payload.taskId) : '') ?? '')}${e.payload.summary || e.payload.reason ? ` · ${cell(e.payload.summary ?? e.payload.reason)}` : ''}`))
      .join('\n') || 'Ninguno desde la última sesión.',
    acciones: actions.join('\n') || '1. Sin nada que decidir: termina.',
    // lo que ya se hizo en vivo, para no repetirlo: los 8 últimos pasos terminados (vivo.paso)
    ya: (pasos => pasos.length ? ['## Lo que ya hay', '', ...pasos, '', ''].join('\n') : '')(db.prepare(`select payload,created_at at from events
      where type='vivo.paso' and json_extract(payload,'$.estado') in ('hecho','error') order by seq desc limit 8`).all().map(r => {
      const p = JSON.parse(r.payload as string), c = p.cambios ?? {};
      // un paso que la persona deshizo desde la ventana (vivo.deshecho) ya no está hecho
      if (p.estado === 'hecho' && db.prepare(`select 1 from events d, json_each(d.payload,'$.pasos') j where d.type='vivo.deshecho' and j.value=?`).get(p.id))
        return `- ${String(r.at).slice(11, 16)} ${cell(p.texto)} (deshecho por la persona)`;
      const lista = ['creados', 'modificados', 'borrados'].flatMap(k => Array.isArray(c[k]) && c[k].length ? [`${k} ${c[k].slice(0, 3).join(', ')}`] : []);
      return `- ${String(r.at).slice(11, 16)} ${p.estado === 'hecho' ? 'hecho' : 'falló'}: ${cell(p.texto)}${lista.length ? ` · ${cell(lista.join('; '))}` : ''}`;
    }).concat(ajustesMovidos(db))),
    // que aprenda tus reglas solo (reglas.ts): las guardadas mandan; las anotadas, para reconocer «lo mismo» a la segunda
    reglas: [...(r => r.length ? ['## Reglas de esta persona', '', ...r.map(x => `- ${cell(x.texto)}`), '', ''] : [])(reglasActivas(db)),
      ...(c => c.length ? ['## Correcciones anotadas', '', ...more(c.map(x => `- ${x.id} · ${cell(x.texto)} · ${x.veces === 1 ? '1 vez' : `${x.veces} veces`}`), 5, ''), '', ''] : [])(correccionesAnotadas(db))].join('\n'),
    // Nomos en vivo: en Unity no hay workers de worktree; las tareas son directas (directa.ts) y las cierra el director
    motor: unity ? [
      'Unity: eres el orquestador. No haces el trabajo ni tocas la escena: cada tarea la lleva su propio agente en el chat de esa tarea (un turno de tarea, uno a la vez); tú repartes y contestas en corto.',
      'Algo nuevo: `nomos task create` (nace en cola) y enseguida `nomos task empezar <id>`. Si la persona dice que sigas o que empieces («sigue», «dale», «go», «empieza X»), `nomos task empezar` la que nombra o la primera de la cola, ya, sin pedir confirmación ni que repita la orden, y contesta en una línea qué empezaste con el bloque `tarea`. Si otra está en marcha, la nueva queda «siguiente»: dilo.',
      'Lo que pida sobre una tarea concreta («en la del personaje, que corra más») se lo reenvías a su agente con `nomos task escribir <id> --text "<lo que pide>"` y contestas que se lo pasaste. Parar una: `nomos task parar <id>`.',
      'Lo que pasa dentro de una tarea (pasos, pruebas, sus preguntas) ya se ve en su chat: no lo repitas. Pregunta solo antes de gastar dinero, borrar trabajo o instalar algo.',
      // los assets que ya tiene la persona (unity/assets.ts): una línea, solo si hay alguno descargado
      ...(l => l ? [l] : [])(lineaAssets(dirname(resolve(dataDir)), db)), ''].join('\n') : ''};
  const template = readFileSync(join(nomosSkills, 'nomos', 'references', 'brief-director.md'), 'utf8');
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '').split('\n').slice(0, 60).join('\n');
}

const maxMinutes = 20, pollMs = 5000;
const activeRun = (db: DatabaseSync) => db.prepare("select id,metadata from runs where role='director' and state='running'").get();
const poll = (db: DatabaseSync, runId: string, key = randomUUID()) => reprogramar(db, {tipo: 'director.poll', pollMs}, runId, key);

/** Lo que escribe una persona (panel o ventana de un motor) despierta al director a los 5 s, también en modo `sesion`. */
export const ESPERA_PERSONA_MS = 5_000;

/**
 * Garantía en vivo: tras un mensaje de una persona hay un director en marcha en 15 s y el mensaje queda acusado en 90 s;
 * si no, el servicio lo reintenta solo (a los 10, 30 y 60 s) y al final le dice a la persona por qué, en llano.
 * Todo esto es el tick del planificador: ninguna IA espera escuchando.
 */
export const REINTENTOS_PERSONA_MS = [10_000, 30_000, 60_000];
const ORIGENES_PERSONA = ['web', 'unreal', 'unity'];
type SinAcusar = {id: string; createdAt: string};

/** Mensajes de una persona que nadie acusó ni respondió y que el servicio no dio ya por perdidos. Se lee de la tabla, no de
 *  `wake_seq`: un despertar fallido o un reinicio movían el cursor y el mensaje se quedaba atrás para siempre. */
export function sinAcusar(db: DatabaseSync): SinAcusar[] {
  // los mensajes al chat de una tarea los atiende su turno (tarea-turno.ts), no el director
  return db.prepare(`select id, created_at createdAt from messages m where acked_at is null and replied_at is null and task_id is null
    and origin in (${ORIGENES_PERSONA.map(() => '?').join(',')})
    and not exists(select 1 from events e where e.message_id=m.id and e.type='director.wake_abandoned') order by created_at, rowid`)
    .all(...ORIGENES_PERSONA) as SinAcusar[];
}

/** Un aviso del servicio en la conversación (no es una respuesta del director: no cambia el estado del mensaje). */
export function avisar(db: DatabaseSync, messageId: string, tipo: string, text: string, extra: Record<string, unknown> = {}): void {
  appendEvent(db, 'message.notice', messageId, {messageId, tipo, text, ...extra});
}
const avisado = (db: DatabaseSync, messageId: string, tipo: string) =>
  !!db.prepare("select 1 from events where message_id=? and type='message.notice' and json_extract(payload,'$.tipo')=?").get(messageId, tipo);

/** Claude Code sin sesión: reintentar no lo arregla, así que se avisa a la primera. */
export const SIN_SESION = 'Claude Code no tiene sesión iniciada en esta máquina. Abre una terminal, ejecuta `claude auth login` y vuelve a escribir.';
export const sesionCaida = (texto: string) => /failed to authenticate|not logged in|claude auth login|claude setup-token|please run \/login|invalid api key/i.test(texto);

/** El motivo de un fallo de arranque, en una frase que dice qué hacer (nunca el error crudo). */
export function motivoLlano(motivo: string): string {
  const m = motivo.toLowerCase();
  if (sesionCaida(motivo)) return SIN_SESION;
  if (/enoent|not recognized|no se reconoce|command not found|claude.*not found/.test(m))
    return 'No encuentro Claude Code en esta máquina: instálalo y vuelve a escribir.';
  if (/se cerró sin acusar|terminal ya no existe/.test(m))
    return 'El director arrancó pero se cerró sin leer tu mensaje: vuelve a escribir y, si se repite, mira «nomos doctor».';
  if (/timeout|tiempo agotado|tardó|no terminó/.test(m)) return 'Claude Code tardó demasiado en arrancar: vuelve a escribir en un minuto.';
  if (/orca/.test(m)) return 'No pude abrir el terminal de Orca: ábrelo o pon «launcher: process» en la configuración y vuelve a escribir.';
  return 'No pude arrancar al director: mira «nomos doctor» y vuelve a escribir.';
}

/** Un despertar por mensaje de persona: el primero a los `ESPERA_PERSONA_MS`; si termina sin que el mensaje quede acusado
 *  (falló al lanzar, o la run murió), otro a los 10, 30 y 60 s; tras el tercer reintento, aviso con el motivo y se deja. */
function atenderPersona(db: DatabaseSync, m: SinAcusar, now: number): void {
  const clave = `director.wake:m:${m.id}`;
  const intentos = db.prepare(`select state, error, created_at createdAt, finished_at finishedAt, updated_at updatedAt from commands
    where type='director.wake' and idempotency_key like ? order by created_at, rowid`).all(`${clave}:%`);
  if (!intentos.length) {
    if (now - Date.parse(m.createdAt) >= ESPERA_PERSONA_MS) enqueue(db, 'director.wake', {messageId: m.id}, `${clave}:1`);
    return;
  }
  const ultimo = intentos.at(-1)!;
  if (ultimo.state === 'pending' || ultimo.state === 'running') return;
  // terminó y no hay director vivo (directorTick ya lo miró) pero el mensaje sigue sin acusar: ese intento falló
  // una run `done` que no acusó el mensaje tampoco cuenta como buena (caso real: «Failed to authenticate» y salida a los 17 s)
  const run = db.prepare(`select state, summary, finished_at finishedAt, json_extract(metadata,'$.lastLines') lineas from runs
    where role='director' and created_at>=? order by created_at desc, rowid desc limit 1`).get(String(ultimo.createdAt));
  const salida = `${run?.summary ?? ''}
${run?.lineas ?? ''}
${ultimo.error ?? ''}`;
  const motivo = sesionCaida(salida) ? salida
    : String(run?.state === 'failed' ? run.summary : run ? 'el director se cerró sin acusar el mensaje' : ultimo.error ?? 'sin run');
  if (intentos.length > REINTENTOS_PERSONA_MS.length || sesionCaida(salida)) {
    appendEvent(db, 'director.wake_abandoned', m.id, {messageId: m.id, motivo});
    avisar(db, m.id, 'fallo', motivoLlano(motivo));
    return;
  }
  const desde = Date.parse(String(run?.finishedAt ?? ultimo.finishedAt ?? ultimo.updatedAt));
  if (now - desde < REINTENTOS_PERSONA_MS[intentos.length - 1]) return;
  enqueue(db, 'director.wake', {messageId: m.id}, `${clave}:${intentos.length + 1}`);
}

// tras un reinicio, la run de director que quedó «en marcha» se sondea enseguida (su terminal ya no existe y se cierra)
const sondeadas = new WeakMap<DatabaseSync, Set<string>>();

/** Pasada del planificador. Un mensaje de una persona sin acusar y nadie escuchando (`status().listener`) despierta al
 *  director (`atenderPersona`) en cualquier modo; en pausa recibe un aviso y espera a Seguir. El disco no frena esto:
 *  atender a alguien no gasta disco. Lo demás, solo con `director.mode: "evento"`. */
export function directorTick(ctx: Pick<WorkerContext, 'db' | 'dataDir'>, now = Date.now()): void {
  const {mode, debounceSeconds} = directorConfig(readConfig(ctx.dataDir));
  const active = activeRun(ctx.db);
  if (active) {
    const vistas = sondeadas.get(ctx.db) ?? new Set<string>();
    sondeadas.set(ctx.db, vistas);
    if (!vistas.has(active.id as string)) { vistas.add(active.id as string); poll(ctx.db, active.id as string, 'arranque'); }
    // si su sondeo se perdió (Orca sin responder), un sondeo pasado el plazo la cierra
    else if (now > Date.parse(JSON.parse(active.metadata as string).deadlineAt)) poll(ctx.db, active.id as string, 'plazo');
    return;
  }
  const st = status(ctx.db);
  const personas = st.listener ? [] : sinAcusar(ctx.db);
  if (personas.length) {
    if (!st.paused) { atenderPersona(ctx.db, personas[0], now); return; }
    for (const m of personas) if (!avisado(ctx.db, m.id, 'pausa')) avisar(ctx.db, m.id, 'pausa', 'Nomos está en pausa. Pulsa Seguir y te atiendo.');
  }
  const pending = pendingWake(ctx.db, ctx.dataDir), first = pending[0];
  if (mode === 'evento' && !st.paused && first && now - Date.parse(first.createdAt) >= debounceSeconds * 1000) despertar(ctx.db, first.seq, now);
}

/** Despertares por evento (modo «evento», no de persona): tres como mucho, y el siguiente solo si el anterior falló hace 30 s. */
export const DESPERTARES_MAX = 3, REINTENTO_DESPERTAR_MS = 30_000;

/** Antes la clave `director.wake:<seq>` era única: si ese despertar fallaba, ningún tick podía volver a intentarlo. */
function despertar(db: DatabaseSync, seq: number, now: number): void {
  const previos = db.prepare(`select state, finished_at, updated_at from commands where type='director.wake'
    and (idempotency_key=? or idempotency_key like ?) order by created_at, rowid`).all(`director.wake:${seq}`, `director.wake:${seq}:%`);
  if (!previos.length) { enqueue(db, 'director.wake', {}, `director.wake:${seq}`); return; }
  const ultimo = previos.at(-1)!;
  if (ultimo.state !== 'failed' || previos.length >= DESPERTARES_MAX) return;
  if (now - Date.parse(String(ultimo.finished_at ?? ultimo.updated_at)) < REINTENTO_DESPERTAR_MS) return;
  enqueue(db, 'director.wake', {}, `director.wake:${seq}:${previos.length + 1}`);
}

/** Lanza una sesión corta de Claude Code en la raíz del juego con el mismo lanzador que los workers (Orca o proceso). */
export const directorWake: Handler = async (_cmd, ctx) => {
  const {db, orca, dataDir, projectDir} = ctx;
  if (activeRun(db)) return {skipped: 'director en marcha'};
  const events = pendingWake(db, dataDir);
  // un mensaje de persona sin acusar despierta aunque el cursor `wake_seq` ya lo haya dejado atrás
  if (!events.length && !sinAcusar(db).length) return {skipped: 'sin eventos'};
  const brief = renderDirectorBrief(db, dataDir), file = join(dataDir, 'director-brief.md');
  // el cursor avanza antes de lanzar: si el lanzamiento falla, el siguiente evento vuelve a lanzar
  if (events.length) db.prepare('update director set wake_seq=? where id=1').run(events.at(-1)!.seq);
  writeAtomic(file, brief);
  const model = roleModel(readConfig(dataDir), 'director'), sessionId = randomUUID();
  const run = startRun(db, {taskId: 'director', role: 'director', provider: 'claude', model,
    metadata: {sessionId, model, phase: 'running', deadlineAt: new Date(Date.now() + maxMinutes * 60_000).toISOString()}});
  try {
    if (!orca.terminalCreate) throw new Error('orca: no puede abrir un terminal para el director');
    const path = relative(projectDir, file).replace(/\\/g, '/');
    const handle = await orca.terminalCreate(projectDir, 'nomos-director', `${launchCommand('claude', model, 'nomos', sessionId)} "/nomos evento: lee ${path} y actúa solo con lo que dice"`);
    updateRun(db, run.id, {}, {sessionRef: handle});
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    finishRun(db, run.id, 'failed', motivo);
    // el mensaje sigue sin acusar: directorTick lo reintenta a los 10, 30 y 60 s y al final avisa a la persona en llano
    throw error;
  }
  poll(db, run.id);
  return {runId: run.id, events: events.length};
};

/** Cómo se sondea un turno de agente corto (director, o turno de tarea en tarea-turno.ts): el mismo bucle, otros datos. */
export type Turno = {
  /** tipo de la orden de sondeo y cada cuánto */ tipo: string; pollMs: number;
  /** «El director» / «El agente de la tarea»: sale en el resumen al cerrar */ quien: string; maxMinutes: number;
  /** tras cada lectura (con la run al día): la tarea lee su transcripción y entrega los mensajes nuevos */ alLeer?: (run: Run) => Promise<void> | void;
  /** al cerrar, ya con la run terminada */ alCerrar?: (run: Run, motivo: 'hecho' | 'tope' | 'perdido' | 'parada') => void;
};
export const reprogramar = (db: DatabaseSync, t: Pick<Turno, 'tipo' | 'pollMs'>, runId: string, key = randomUUID(), now = Date.now()) =>
  enqueue(db, t.tipo, {runId}, `${t.tipo}:${runId}:${key}`, {notBefore: new Date(now + t.pollMs).toISOString()});

/** Terminada = hubo salida y el terminal está en reposo dos sondeos seguidos (proceso salido o TUI quieta). */
export async function sondearTurno(runId: string, ctx: Pick<WorkerContext, 'db' | 'orca'>, t: Turno) {
  const {db, orca} = ctx, run = requireRun(db, runId);
  if (run.state !== 'running') return;
  const close = async (state: 'done' | 'failed' | 'cancelled', summary: string, motivo: 'hecho' | 'tope' | 'perdido' | 'parada') => {
    // lo último que dejó escrito antes de cerrar (la transcripción va unos segundos por detrás del terminal)
    try { await t.alLeer?.(requireRun(db, run.id)); } catch { /* cerrar no depende de leer */ }
    finishRun(db, run.id, state, summary);
    try { await orca.terminalClose(run.sessionRef!); } catch { /* ya cerrado */ }
    updateRun(db, run.id, {phase: 'finished', terminalClosed: true});
    t.alCerrar?.(requireRun(db, run.id), motivo);
  };
  if (run.metadata.parar) { await close('cancelled', `${t.quien} se paró a petición de la persona`, 'parada'); return {parada: true}; }
  if (Date.now() >= Date.parse(run.metadata.deadlineAt!)) {
    await close('failed', `${t.quien} no terminó en ${t.maxMinutes} min`, 'tope');
    throw new Error(`orca: ${t.quien.toLowerCase()} no terminó en ${t.maxMinutes} min`);
  }
  let page;
  try { page = await orca.terminalRead(run.sessionRef!, run.metadata.cursor); }
  catch (error) {
    // el terminal ya no existe (reinicio del servicio, proceso muerto): la run se cierra y el mensaje vuelve a atenderse
    if (run.sessionRef && await orca.terminalAlive(run.sessionRef).catch(() => false)) throw error;
    await close('failed', `${t.quien} se cerró: su terminal ya no existe`, 'perdido');
    return {cerrada: 'terminal perdido'};
  }
  const lastLines = [...run.metadata.lastLines ?? [], ...page.text.split('\n')].map(l => l.replace(/[│┃╭╮╰╯─━]/g, '').trim()).filter(Boolean).slice(-20);
  const idlePolls = lastLines.length && await orca.terminalIsIdle(run.sessionRef!) ? (run.metadata.idlePolls ?? 0) + 1 : 0;
  updateRun(db, run.id, {cursor: page.cursor, lastLines, idlePolls});
  if (idlePolls >= 2) { await close('done', (lastLines.at(-1) ?? '').slice(0, 280), 'hecho'); return {done: true}; }
  await t.alLeer?.(requireRun(db, run.id));
  reprogramar(db, t, run.id);
}

const turnoDirector: Turno = {tipo: 'director.poll', pollMs, quien: 'El director', maxMinutes};
export const directorPoll: Handler = (cmd, ctx) => sondearTurno((cmd.payload as {runId: string}).runId, ctx, turnoDirector);
