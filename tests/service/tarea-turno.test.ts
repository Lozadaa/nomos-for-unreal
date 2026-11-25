import { test } from 'node:test';
import { holdTask } from '../../service/src/hold.ts';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../../service/src/db.ts';
import { claim, complete, fail } from '../../service/src/commands.ts';
import { ackEvent, appendEvent, createMessage, listEvents } from '../../service/src/store.ts';
import { registrarPaso } from '../../service/src/vivo/pasos.ts';
import { createTask } from '../../service/src/repo/tasks.ts';
import { read } from '../../service/src/repo/rows.ts';
import { listMessages } from '../../service/src/chat.ts';
import { teEsperan } from '../../service/src/ahora.ts';
import { sinAcusar } from '../../service/src/director.ts';
import { transcriptDir } from '../../service/src/transcript.ts';
import { agentes } from '../../service/src/vivo/agentes.ts';
import { chatDeTarea, empezarTarea, escribirATarea, fraseDe, lineaViva, pararTarea, tareaPoll, tareaTick, tareaWake, turnoDe } from '../../service/src/tarea-turno.ts';
import type { Run } from '../../service/src/model.ts';
import { removeDir } from '../remove-dir.ts';

/** Proyecto de Unity de mentira con un Orca falso en memoria (como en director-wake.test.ts) y la carpeta de transcripciones aparte. */
function setup(t: any, config: object = {}) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-tarea-')), project = join(root, 'Juego'), dataDir = join(project, '.nomos');
  mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
  writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.32f1\n');
  mkdirSync(dataDir, {recursive: true});
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify(config));
  const claude = join(root, 'claude'), antes = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = claude;
  const db = openDb(join(dataDir, 'nomos.db'));
  t.after(() => { db.close(); process.env.CLAUDE_CONFIG_DIR = antes; if (antes === undefined) delete process.env.CLAUDE_CONFIG_DIR; removeDir(root); });
  const terms: {command: string; out: string[]; idle: boolean; closed: boolean; sent: string[]}[] = [];
  const term = (h: string) => terms[Number(h.slice(1)) - 1];
  const orca: any = {
    async terminalCreate(_path: string, _title: string, command: string) { terms.push({command, out: [], idle: false, closed: false, sent: []}); return `t${terms.length}`; },
    async terminalRead(h: string, cursor?: string) { const x = term(h), from = Number(cursor ?? 0); return {text: x.out.slice(from).join('\n'), cursor: String(x.out.length)}; },
    async terminalIsIdle(h: string) { return term(h).idle; },
    async terminalClose(h: string) { term(h).closed = true; },
    async terminalSend(h: string, text: string) { term(h).sent.push(text); },
    async terminalAlive(h: string) { return !term(h).closed; },
  };
  const ctx: any = {db, orca, dataDir, projectDir: project};
  // ejecuta las órdenes de tarea pendientes (sin esperar a notBefore) como el runner
  async function drain() {
    db.prepare("update commands set not_before=null where type like 'tarea.%'").run();
    for (let c = claim(db, 'test'); c; c = claim(db, 'test')) {
      if (!c.type.startsWith('tarea.')) { complete(db, c.id); continue; }
      try { complete(db, c.id, (await (c.type === 'tarea.wake' ? tareaWake : tareaPoll)(c, ctx)) || undefined); }
      catch (error) { fail(db, c.id, (error as Error).message, {retry: false}); }
    }
  }
  const tarea = (title: string) => createTask(db, {title, area: 'gameplay', directa: 1, state: 'pendiente', spec: `## Qué\n\n${title}`, acceptance: ['Se ve']},
    createMessage(db, `hazme ${title}`, 'unity').messageId);
  const runs = () => db.prepare("select id from runs where role='tarea' order by rowid").all().map(r => read<Run>(db, 'runs', r.id as string)!);
  const estado = (id: string) => db.prepare('select state, wait_reason w from tasks where id=?').get(id)!;
  /** escribe en la transcripción de la sesión de una run lo que dijo e hizo su agente */
  const transcribe = (run: Run, ...entradas: object[]) => {
    const dir = transcriptDir(project);
    mkdirSync(dir, {recursive: true});
    appendFileSync(join(dir, `${run.metadata.sessionId}.jsonl`), entradas.map(e => JSON.stringify(e) + '\n').join(''));
  };
  return {db, ctx, terms, drain, tarea, runs, estado, transcribe, dataDir, project};
}
const dice = (texto: string, at = new Date().toISOString()) => ({type: 'assistant', timestamp: at, message: {content: [{type: 'text', text: texto}]}});
const usa = (name: string, input: object, at = new Date().toISOString()) => ({type: 'assistant', timestamp: at, message: {content: [{type: 'tool_use', name, input}]}});
const resultado = (at = new Date().toISOString()) => ({type: 'user', timestamp: at, message: {content: [{type: 'tool_result', content: 'ok'}]}});

test('empezar arranca un turno de tarea con su encargo; parar lo cierra al momento y la deja en cola con por dónde iba', async t => {
  const f = setup(t), a = f.tarea('El personaje corre');
  assert.deepEqual(empezarTarea(f.db, a.id), {turno: 'arrancando'});
  await f.drain();
  assert.equal(f.terms.length, 1);
  assert.match(f.terms[0].command, /--session-id [0-9a-f-]{36} "Eres el agente de una tarea de Nomos: lee \.nomos\/tareas\/[0-9a-f-]+\.md y haz lo que dice"$/);
  const brief = readFileSync(join(f.dataDir, 'tareas', `${a.id}.md`), 'utf8');
  assert.match(brief, /# Turno de tarea · El personaje corre/);
  assert.match(brief, /sin pedir permiso para empezar/);
  assert.match(brief, new RegExp(`--tarea ${a.id}`));
  assert.match(brief, /## Cuándo está hecha\n\n- Se ve/);
  const [run] = f.runs();
  assert.deepEqual([run.role, run.taskId, run.state], ['tarea', a.id, 'running']);
  assert.equal(f.estado(a.id).state, 'implementando');
  assert.equal(turnoDe(f.db, a.id), 'trabajando');
  assert.equal(agentes(f.db)[0].ahora, 'Arrancando Claude Code', 'la ficha del agente dice qué hace, nunca muda');

  f.transcribe(run, dice('Empiezo por el script de movimiento.'), usa('Read', {file_path: join(f.project, 'Assets', 'PersonajeRed.cs')}));
  await f.drain();
  assert.equal(chatDeTarea(f.db, a.id).ahora, 'Leyendo PersonajeRed.cs');
  assert.deepEqual(pararTarea(f.db, a.id), {turno: 'trabajando', parando: true});
  const antes = Date.now();
  await f.drain();
  assert.ok(Date.now() - antes < 10_000);
  assert.equal(f.runs()[0].state, 'cancelled');
  assert.equal(f.terms[0].closed, true, 'su terminal se cierra');
  assert.deepEqual({...f.estado(a.id)}, {state: 'pendiente', w: null});
  const chat = chatDeTarea(f.db, a.id);
  assert.equal(chat.turno, null);
  assert.ok(chat.items.some(i => i.tipo === 'estado' && i.texto === 'Parada por la persona; iba por: Leyendo PersonajeRed.cs'));
  assert.ok(chat.items.some(i => i.tipo === 'agente' && i.texto === 'Empiezo por el script de movimiento.'));
});

test('una segunda tarea con otra en marcha queda «siguiente» y arranca al terminar la primera', async t => {
  const f = setup(t), a = f.tarea('Suelo'), b = f.tarea('Paredes');
  empezarTarea(f.db, a.id); await f.drain();
  assert.deepEqual(empezarTarea(f.db, b.id), {turno: 'siguiente'});
  assert.deepEqual(empezarTarea(f.db, a.id), {turno: 'trabajando'}, 'empezar la que ya trabaja no hace nada');
  await f.drain();
  assert.equal(f.terms.length, 1, 'un solo agente escribiendo en Unity');
  // la primera la cierra su agente y termina su turno
  appendEvent(f.db, 'noop', null, {});
  f.db.prepare("update tasks set state='done' where id=?").run(a.id);
  f.terms[0].out.push('Listo.'); f.terms[0].idle = true;
  await f.drain(); await f.drain();
  assert.equal(f.runs()[0].state, 'done');
  tareaTick(f.db); await f.drain();
  assert.equal(f.terms.length, 2);
  assert.equal(f.runs()[1].taskId, b.id);
  // el chat general lo dice en una línea con el chip de la tarea
  const general = listMessages(f.db);
  assert.ok(general.some(m => m.avisos.some(x => x.tipo === 'tarea_hecha' && x.taskId === a.id && x.text === '«Suelo» está hecha.')));
});

test('un mensaje a una tarea parada la relanza con el mensaje en su encargo; con el agente trabajando, se le entrega', async t => {
  const f = setup(t), a = f.tarea('Cámara');
  const m = escribirATarea(f.db, a.id, 'Que la cámara siga al personaje', 'unity');
  assert.equal(m.turno, 'arrancando');
  await f.drain();
  assert.equal(f.terms.length, 1);
  assert.match(readFileSync(join(f.dataDir, 'tareas', `${a.id}.md`), 'utf8'), /La persona \(nuevo\): «Que la cámara siga al personaje»/);
  assert.ok(f.db.prepare('select acked_at from messages where id=?').get(m.messageId)!.acked_at, 'el encargo lo da por leído');
  const otro = escribirATarea(f.db, a.id, 'Y más alta', 'unity');
  assert.equal(otro.turno, 'trabajando');
  await f.drain();
  assert.deepEqual(f.terms[0].sent, ['Mensaje de la persona en el chat de esta tarea: Y más alta']);
  assert.equal(chatDeTarea(f.db, a.id).items.filter(i => i.tipo === 'mensaje').every(i => i.leido), true);
  // el chat general no los ve y el director no se despierta por ellos
  assert.equal(listMessages(f.db).some(x => x.text === 'Y más alta'), false);
  assert.equal(sinAcusar(f.db).filter(x => x.id === otro.messageId).length, 0);
});

test('un mensaje entregado que su sesión no llegó a leer (lanzador por proceso) vuelve a sin leer y relanza la tarea', async t => {
  const f = setup(t), a = f.tarea('Luz');
  empezarTarea(f.db, a.id); await f.drain();
  const leido = escribirATarea(f.db, a.id, 'Más cálida', 'unity'), perdido = escribirATarea(f.db, a.id, 'Y apunta al cubo', 'unity');
  await f.drain();
  assert.equal(f.terms[0].sent.length, 2);
  // solo el primero llegó a su sesión (está en su transcripción como mensaje de usuario)
  f.transcribe(f.runs()[0], {type: 'user', message: {content: 'Mensaje de la persona en el chat de esta tarea: Más cálida'}}, dice('Hecho a medias.'));
  f.terms[0].out.push('Hecho a medias.'); f.terms[0].idle = true;
  await f.drain(); await f.drain();
  const acked = (id: string) => !!f.db.prepare('select acked_at a from messages where id=?').get(id)!.a;
  assert.equal(acked(leido.messageId), true);
  tareaTick(f.db); await f.drain();
  assert.equal(f.terms.length, 2, 'el que no llegó la relanza');
  assert.equal(acked(perdido.messageId), true, 'y ahora sí lo lleva su encargo');
  assert.match(readFileSync(join(f.dataDir, 'tareas', `${a.id}.md`), 'utf8'), /La persona \(nuevo\): «Y apunta al cubo»/);
});

test('el turno de tarea tiene su propio tope: al pasarlo vuelve a la cola con lo que iba haciendo', async t => {
  const f = setup(t, {tarea: {maxMinutos: 45}}), a = f.tarea('Nivel entero');
  empezarTarea(f.db, a.id); await f.drain();
  const [run] = f.runs();
  assert.equal(Math.round((Date.parse(run.metadata.deadlineAt!) - Date.parse(run.startedAt)) / 60_000), 45, 'tope configurable, no los 20 min del director');
  f.transcribe(run, usa('Bash', {command: 'nomos unity paso nivel.cs --texto "coloco las plataformas" --tarea x'}));
  await f.drain();
  f.db.prepare("update runs set metadata=json_set(metadata,'$.deadlineAt',?) where id=?").run(new Date(Date.now() - 1000).toISOString(), run.id);
  await f.drain();
  assert.equal(f.runs()[0].state, 'failed');
  assert.equal(f.estado(a.id).state, 'pendiente');
  assert.ok(chatDeTarea(f.db, a.id).items.some(i => i.texto === 'Se le acabó el tiempo de su turno (45 min); iba por: Dando un paso en el editor: coloco las plataformas'));
});

test('lo que hace sale de su transcripción: lo que dice, cada archivo que toca y una línea viva que nunca se queda muda', async t => {
  const f = setup(t), a = f.tarea('Menú');
  empezarTarea(f.db, a.id); await f.drain();
  const [run] = f.runs(), hace = (s: number) => new Date(Date.now() - s * 1000).toISOString();
  f.transcribe(run, dice('Hago el menú con Loro Kit.', hace(30)), usa('Write', {file_path: join(f.project, 'Assets', 'UI', 'Menu.cs')}, hace(25)), resultado(hace(14)));
  await f.drain();
  const chat = chatDeTarea(f.db, a.id);
  assert.deepEqual(chat.items.filter(i => i.tipo === 'archivo').map(i => i.archivo), ['Assets/UI/Menu.cs']);
  assert.match(chat.ahora!, /^Pensando · lo último: Escribiendo Menu\.cs · 1[45] s$/);
  // media línea al final (aún se escribe): no se lee hasta que llega entera
  appendFileSync(join(transcriptDir(f.project), `${run.metadata.sessionId}.jsonl`), '{"type":"assis');
  await f.drain();
  assert.equal(chatDeTarea(f.db, a.id).items.filter(i => i.tipo === 'agente').length, 1);
  assert.equal(fraseDe('Read', {file_path: 'C:/x/Library/NomosVivo/capturas/a-despues.png'}), 'Mirando la captura a-despues.png');
  assert.equal(fraseDe('Bash', {command: 'node nomos.ts unity probar --objeto Menu'}), 'Probando el juego en Play');
  assert.equal(lineaViva({}, hace(3)), 'Arrancando Claude Code');
  assert.equal(lineaViva({}, hace(12)), 'Arrancando Claude Code · 12 s');
});

test('si termina su turno con una pregunta, la tarea te espera y el chat general lo anuncia; tu respuesta la relanza', async t => {
  const f = setup(t), a = f.tarea('Música');
  empezarTarea(f.db, a.id); await f.drain();
  f.transcribe(f.runs()[0], dice('¿La quieres épica o tranquila?'));
  f.terms[0].out.push('¿La quieres épica o tranquila?'); f.terms[0].idle = true;
  await f.drain(); await f.drain();
  assert.equal(f.estado(a.id).w, 'Te pregunta: ¿La quieres épica o tranquila?');
  assert.ok(teEsperan(f.db).tareas.has(a.id));
  assert.ok(listMessages(f.db).some(m => m.avisos.some(x => x.tipo === 'tarea_pregunta' && x.taskId === a.id)));
  escribirATarea(f.db, a.id, 'Tranquila', 'unity');
  assert.equal(f.estado(a.id).w, null);
  await f.drain();
  assert.equal(f.terms.length, 2);
});

test('si se para sin cerrarla y sin preguntar, también te espera; y empezarla quita la espera vieja que la tapaba', async t => {
  const f = setup(t), a = f.tarea('Personaje');
  holdTask(f.db, a.id, 'En cola: va después de la otra');
  empezarTarea(f.db, a.id); await f.drain();
  assert.equal(f.db.prepare('select hold from tasks where id=?').get(a.id)!.hold, null, 'empezarla levanta la espera');
  f.transcribe(f.runs()[0], dice('Unity no responde. Abre Unity y sigo.'));
  f.terms[0].out.push('Abre Unity y sigo.'); f.terms[0].idle = true;
  await f.drain(); await f.drain();
  assert.equal(f.estado(a.id).w, 'Te espera: Unity no responde. Abre Unity y sigo.');
  assert.ok(teEsperan(f.db).tareas.has(a.id), 'no es cola: te espera');
  assert.ok(listMessages(f.db).some(m => m.avisos.some(x => x.tipo === 'tarea_pregunta' && x.taskId === a.id)));
  escribirATarea(f.db, a.id, 'Ya está abierto', 'unity');
  assert.equal(f.estado(a.id).w, null);
});

test('en pausa no arranca ningún turno; parar una que esperaba la saca de la cola sin lanzar nada', async t => {
  const f = setup(t), a = f.tarea('Sonido');
  f.db.prepare('update director set paused=1 where id=1').run();
  assert.deepEqual(empezarTarea(f.db, a.id), {turno: 'siguiente'});
  assert.deepEqual(pararTarea(f.db, a.id), {turno: null, parando: false});
  f.db.prepare('update director set paused=0 where id=1').run();
  tareaTick(f.db); await f.drain();
  assert.equal(f.terms.length, 0);
  assert.equal(listEvents(f.db, 0).filter(e => e.type === 'tarea.parada').length, 1);
});

test('migración sobre una base antigua: messages sin task_id y tasks sin siguiente_at se amplían sin perder nada', t => {
  const root = mkdtempSync(join(tmpdir(), 'nomos-migra-')), file = join(root, 'nomos.db');
  t.after(() => removeDir(root));
  const vieja = new DatabaseSync(file);
  vieja.exec(`create table messages(id text primary key, text text not null, origin text not null, created_at text not null, acked_at text, reply_text text, replied_at text);
    insert into messages(id,text,origin,created_at) values ('m1','hola de antes','unity','2026-11-20T10:00:00.000Z');`);
  vieja.close();
  const db = openDb(file);
  const cols = (tabla: string) => db.prepare(`pragma table_info(${tabla})`).all().map(r => r.name);
  assert.ok(cols('messages').includes('task_id'));
  assert.ok(cols('tasks').includes('siguiente_at'));
  assert.deepEqual(listMessages(db).map(m => m.text), ['hola de antes'], 'el chat general sigue igual');
  db.close();
  const otra = openDb(file);   // abrir dos veces no falla
  otra.close();
});

test('un paso de una tarea va al mensaje del que salió la tarea, no al último que leyó el director', t => {
  const f = setup(t), a = f.tarea('Cielo');
  const otro = createMessage(f.db, 'otra cosa', 'unity');
  ackEvent(f.db, otro.seq, 'director');
  const r = registrarPaso(f.db, {id: 'p1', texto: 'pinto el cielo', hash: 'h', estado: 'ahora', tarea: a.id}) as {messageId: string | null};
  assert.notEqual(r.messageId, otro.messageId);
  assert.equal(r.messageId, f.db.prepare("select message_id m from events where type='task.created' and json_extract(payload,'$.taskId')=?").get(a.id)!.m);
});
