import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { openDb } from '../service/src/db.ts';
import { createServer } from '../service/src/server.ts';
import { appendEvent, createMessage, ackEvent, listEvents } from '../service/src/store.ts';
import { createTask } from '../service/src/repo/tasks.ts';
import { startRun, finishRun } from '../service/src/repo/runs.ts';
import { parecida, pasarADirectas } from '../service/src/directa.ts';
import { plan } from '../service/src/scheduler.ts';
import { stalledTasks } from '../service/src/stall.ts';
import { renderDirectorBrief } from '../service/src/director.ts';
import { vivoDirUnity } from '../service/src/unity/vivo.ts';
import { baseUrl, token } from './helpers.ts';
import { cli, freePort, stopService } from './cli-helpers.ts';
import { removeDir } from './remove-dir.ts';

const run = promisify(execFile);
const cliTs = join(import.meta.dirname, '..', 'service', 'src', 'cli.ts');

/** Proyecto de Unity de mentira con su servidor en memoria (dataDir dentro: el servicio sabe que no hay workers). */
async function juego(t: TestContext, motor: 'unity' | 'unreal' = 'unity') {
  const root = mkdtempSync(join(tmpdir(), 'nomos-directa-')), dataDir = join(root, '.nomos');
  mkdirSync(dataDir);
  if (motor === 'unity') { mkdirSync(join(root, 'ProjectSettings')); writeFileSync(join(root, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.32f1\n'); }
  else writeFileSync(join(root, 'Juego.uproject'), '{}');
  const db = openDb(':memory:'), web = mkdtempSync(join(tmpdir(), 'nomos-web-'));
  writeFileSync(join(web, 'index.html'), '<!doctype html>');
  const server = createServer(db, token, web, dataDir);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); db.close(); removeDir(root); removeDir(web); });
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(baseUrl(server) + path, {method, headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, body: await r.json() as any};
  };
  /** un mensaje de la persona que el director ya leyó: a él se enlaza lo que se haga ahora */
  const leido = (text: string) => { const m = createMessage(db, text, 'unity'); ackEvent(db, m.seq, 'director'); return m.messageId; };
  return {root, dataDir, db, call, leido};
}
const tarea = {title: 'Tetris 3D simple', area: 'gameplay', spec: '', acceptance: []};

test('parecida: mismas palabras o unas dentro de otras, sin acentos ni palabras vacías; primero las abiertas', () => {
  const tareas = [{title: 'Tetris 3D', state: 'done'}, {title: 'El tetris en 3D simple', state: 'implementando'}, {title: 'Menú', state: 'preparada'}];
  assert.equal(parecida('Tetris 3D simple', tareas)?.state, 'implementando');
  assert.equal(parecida('tetris 3d', [tareas[0]])?.title, 'Tetris 3D');
  assert.equal(parecida('Menu', tareas)?.title, 'Menú');
  assert.equal(parecida('Puntuación', tareas), undefined);
  assert.equal(parecida('el de la', tareas), undefined);
});

test('Unity: la tarea nace directa y en cola (la lleva su turno de tarea), el planificador y el detector de atascos no la ven', async t => {
  const g = await juego(t), messageId = g.leido('hazme un tetris en 3D');
  const r = await g.call('POST', '/tasks', tarea);
  assert.equal(r.status, 201);
  assert.equal(r.body.state, 'pendiente');
  assert.equal(r.body.directa, 1);
  assert.equal(listEvents(g.db, 0).find(e => e.type === 'task.created')!.messageId, messageId);
  const spec = await g.call('POST', `/tasks/${r.body.id}/spec`, {spec: 'Un tetris', acceptance: ['cae'], area: 'gameplay', scope: ['Assets/Scripts']});
  assert.equal(spec.status, 200);
  assert.equal(spec.body.state, 'pendiente');
  assert.deepEqual(plan(g.db, {} as any).filter(p => p.taskId === r.body.id), []);
  assert.deepEqual(stalledTasks(g.db, Date.now() + 3_600_000).filter(s => s.taskId === r.body.id), []);
  const lista = await g.call('GET', '/tasks');
  assert.equal(lista.body.find((x: any) => x.id === r.body.id).turno, null, 'nadie la lleva hasta Empezar');
});

test('Unreal: sin --directa la tarea espera worker; con directa nace en marcha y task hecha la cierra sin revisión', async t => {
  const g = await juego(t, 'unreal');
  assert.equal((await g.call('POST', '/tasks', tarea)).body.state, 'pendiente');
  const normal = (await g.call('POST', '/tasks', {...tarea, title: 'Otra'})).body;
  assert.equal((await g.call('POST', `/tasks/${normal.id}/hecha`, {resumen: 'x'})).status, 409, 'una tarea de worker no se cierra a mano');
  const d = (await g.call('POST', '/tasks', {...tarea, title: 'Directa', directa: true})).body;
  assert.equal(d.state, 'implementando');
  const hecha = await g.call('POST', `/tasks/${d.id}/hecha`, {resumen: 'Hecha; sin probar en Play'});
  assert.equal(hecha.status, 200);
  assert.equal(hecha.body.state, 'done');
  const moves = listEvents(g.db, 0).filter(e => e.type === 'task.moved' && e.payload.taskId === d.id);
  assert.deepEqual(moves.map(e => e.payload.state), ['cerrando', 'done']);
  assert.equal(moves[1].payload.reason, 'Hecha; sin probar en Play');
  assert.equal((await g.call('POST', `/tasks/${d.id}/hecha`, {})).status, 409, 'no se cierra dos veces');
});

test('migración suave: al arrancar en Unity, lo que esperaba worker pasa a directa y en cola; una directa en marcha sin nadie vuelve a la cola; nada se cierra', async t => {
  const g = await juego(t), messageId = g.leido('tetris');
  const vieja = createTask(g.db, {title: 'Tetris 3D simple', area: 'gameplay', state: 'preparada'}, messageId);
  const cerrada = createTask(g.db, {title: 'Hecha antes', area: 'gameplay', state: 'done'});
  const huerfana = createTask(g.db, {title: 'Menú de pausa', area: 'ui', state: 'implementando', directa: 1});
  assert.equal(pasarADirectas(g.db, g.dataDir), 2);
  const ahora = g.db.prepare('select state,directa from tasks where id=?').get(vieja.id)!;
  assert.deepEqual({...ahora}, {state: 'pendiente', directa: 1});
  assert.equal(g.db.prepare('select state from tasks where id=?').get(huerfana.id)!.state, 'pendiente');
  assert.equal(g.db.prepare('select state from tasks where id=?').get(cerrada.id)!.state, 'done');
  // también una que quedó `preparada` sin marca (servicio sin migrar): en Unity no hay worker posible
  const otra = createTask(g.db, {title: 'Menú', area: 'ui', state: 'preparada'});
  assert.equal((await g.call('POST', `/tasks/${otra.id}/hecha`, {por: 'persona'})).body.state, 'done');
});

test('red de seguridad: la run del director que deja una directa abierta sin nombrarla deja un aviso, una sola vez', async t => {
  const g = await juego(t), messageId = g.leido('tetris');
  const d = (await g.call('POST', '/tasks', tarea)).body;
  const r1 = startRun(g.db, {taskId: 'director', role: 'director', provider: 'claude'});
  finishRun(g.db, r1.id, 'done', 'Listo');
  const avisos = () => listEvents(g.db, 0).filter(e => e.type === 'message.notice' && e.payload.tipo === 'sin_cerrar');
  assert.equal(avisos().length, 1);
  assert.equal(avisos()[0].messageId, messageId);
  assert.match(String(avisos()[0].payload.text), /Nomos dejó «Tetris 3D simple» sin cerrar/);
  finishRun(g.db, startRun(g.db, {taskId: 'director', role: 'director', provider: 'claude'}).id, 'done', 'x');
  assert.equal(avisos().length, 1);
  // la nombró en una respuesta: no hay aviso
  const otra = (await g.call('POST', '/tasks', {...tarea, title: 'Menú'})).body;
  const r3 = startRun(g.db, {taskId: 'director', role: 'director', provider: 'claude'});
  await g.call('POST', `/messages/${messageId}/reply`, {text: 'Voy con el menú', bloques: [{tipo: 'tarea', id: 'b1', taskId: otra.id}]});
  finishRun(g.db, r3.id, 'done', 'x');
  assert.equal(avisos().filter(e => e.payload.taskId === otra.id).length, 0);
  assert.equal(d.directa, 1);
});

test('POST /vivo/paso: ahora y hecho en el mismo mensaje; el mismo script hecho hace poco vuelve como repetido salvo repetir', async t => {
  const g = await juego(t), messageId = g.leido('mueve el cubo');
  const p = {id: 'p1', texto: 'subo el cubo', hash: 'h1', limiteMs: 60_000};
  assert.equal((await g.call('POST', '/vivo/paso', {...p, estado: 'ahora'})).status, 201);
  const otroId = g.leido('otro mensaje');  // el cierre va al mensaje del inicio, no al último leído
  const fin = await g.call('POST', '/vivo/paso', {...p, estado: 'hecho', ms: 1200, cambios: {creados: ['Cubo'], modificados: [], borrados: []}});
  assert.equal(fin.body.messageId, messageId);
  const otra = await g.call('POST', '/vivo/paso', {...p, id: 'p2', estado: 'ahora'});
  assert.equal(otra.status, 200);
  assert.equal(otra.body.repetido.paso, 'subo el cubo');
  assert.deepEqual(otra.body.repetido.cambios.creados, ['Cubo']);
  assert.ok(otra.body.repetido.hace_s <= 5);
  assert.equal((await g.call('POST', '/vivo/paso', {...p, id: 'p2', estado: 'ahora', repetir: true})).status, 201);
  assert.equal((await g.call('POST', '/vivo/paso', {id: 'x', estado: 'raro', hash: 'h', texto: ''})).status, 400);
  // un paso en `ahora` pasado su límite se da por error en la actividad
  g.db.prepare("update events set created_at=? where type='vivo.paso' and json_extract(payload,'$.id')='p2'").run(new Date(Date.now() - 120_000).toISOString());
  const mensajes = (await g.call('GET', '/messages')).body, de = (id: string) => mensajes.find((x: any) => x.id === id).actividad;
  assert.deepEqual(de(messageId).map((a: any) => [a.tipo, a.texto, a.estado, a.cambios?.creados]), [['paso', 'subo el cubo', 'hecho', ['Cubo']]]);
  assert.deepEqual(de(otroId).map((a: any) => [a.texto, a.estado, a.error]), [['subo el cubo', 'error', 'sin_respuesta']]);
});

test('la actividad de un paso lleva su id', async t => {
  const g = await juego(t);
  g.leido('pon un cubo');
  const p = {id: 'p1', texto: 'creo el cubo', hash: 'h1'};
  await g.call('POST', '/vivo/paso', {...p, estado: 'ahora'});
  await g.call('POST', '/vivo/paso', {...p, estado: 'hecho', cambios: {creados: ['Cubo'], modificados: [], borrados: [], archivos: {creados: ['Assets/Cubo.prefab'], borrados: []}}});
  const a = (await g.call('GET', '/messages')).body[0].actividad[0];
  assert.equal(a.id, 'p1');
  assert.equal(a.deshecho, false);
  assert.deepEqual(a.cambios.archivos.creados, ['Assets/Cubo.prefab']);
});

test('un pedido deshecho marca sus pasos', async t => {
  const g = await juego(t), messageId = g.leido('pon dos cubos');
  for (const id of ['p1', 'p2']) {
    await g.call('POST', '/vivo/paso', {id, texto: 'cubo ' + id, hash: 'h-' + id, estado: 'ahora'});
    await g.call('POST', '/vivo/paso', {id, texto: 'cubo ' + id, hash: 'h-' + id, estado: 'hecho'});
  }
  const mal = await g.call('POST', '/vivo/deshecho', {messageId, pasos: ['p1', 'inventado']});
  assert.equal(mal.status, 400);
  assert.equal(mal.body.error, 'invalid_deshecho');
  assert.equal((await g.call('POST', '/vivo/deshecho', {messageId, pasos: []})).status, 400);
  assert.equal((await g.call('POST', '/vivo/deshecho', {messageId: 'no-existe', pasos: ['p1']})).status, 404);
  const ok = await g.call('POST', '/vivo/deshecho', {messageId, pasos: ['p2', 'p1']});
  assert.equal(ok.status, 201);
  assert.equal(typeof ok.body.seq, 'number');
  const m = (await g.call('GET', '/messages')).body.find((x: any) => x.id === messageId);
  assert.deepEqual(m.actividad.map((a: any) => [a.id, a.deshecho]), [['p1', true], ['p2', true]]);
  // el director se entera por el brief y repetir un paso deshecho no da paso_repetido
  const brief = renderDirectorBrief(g.db, g.dataDir);
  assert.match(brief, /cubo p1 \(deshecho por la persona\)/);
  assert.doesNotMatch(brief, /hecho: cubo p1/);
  const otra = await g.call('POST', '/vivo/paso', {id: 'p3', texto: 'cubo p1', hash: 'h-p1', estado: 'ahora'});
  assert.equal(otra.status, 201);
  assert.equal(otra.body.repetido, undefined);
});

test('task hecha avisa si no se probó', async t => {
  const g = await juego(t);
  g.leido('pon un tablero');
  const d = (await g.call('POST', '/tasks', tarea)).body;
  const paso = async (id: string, extra: object) => {
    await g.call('POST', '/vivo/paso', {id, texto: id, hash: 'h-' + id, estado: 'ahora', tarea: d.id, ...extra});
    await g.call('POST', '/vivo/paso', {id, texto: id, hash: 'h-' + id, estado: 'hecho', tarea: d.id, ...extra});
  };
  await paso('p1', {cambios: {creados: ['Tablero'], modificados: [], borrados: []}});
  // una prueba con errores no cuenta como probada
  await paso('t1', {prueba: true, ok: false, errores: ['NullReferenceException: x'], objetos: {Tablero: true}});
  const sin = (await g.call('POST', `/tasks/${d.id}/hecha`, {resumen: 'x'})).body;
  assert.equal(sin.aviso, 'sin_probar');
  assert.equal(sin.state, 'done', 'no bloquea');

  const otra = (await g.call('POST', '/tasks', {...tarea, title: 'Menú'})).body;
  const pasoDe = async (id: string, extra: object) => {
    await g.call('POST', '/vivo/paso', {id, texto: id, hash: 'h-' + id, estado: 'ahora', tarea: otra.id, ...extra});
    await g.call('POST', '/vivo/paso', {id, texto: id, hash: 'h-' + id, estado: 'hecho', tarea: otra.id, ...extra});
  };
  await pasoDe('p2', {cambios: {creados: ['Menu'], modificados: [], borrados: []}});
  await pasoDe('t2', {prueba: true, ok: true, errores: [], objetos: {Menu: true}});
  assert.equal((await g.call('POST', `/tasks/${otra.id}/hecha`, {resumen: 'x'})).body.aviso, undefined);
});

test('componentes: prueba se valida; pasos con taskId se marcan con el estado de la tarea; teEspera y teEsperan cuentan lo mismo', async t => {
  const g = await juego(t, 'unreal'), messageId = g.leido('plan');
  const a = (await g.call('POST', '/tasks', {...tarea, directa: true})).body, b = (await g.call('POST', '/tasks', {...tarea, title: 'Menú', directa: true})).body;
  const mal = await g.call('POST', `/messages/${messageId}/reply`, {text: 'x', bloques: [{tipo: 'prueba', id: 'b1'}]});
  assert.equal(mal.status, 400);
  assert.equal((await g.call('POST', `/messages/${messageId}/reply`, {text: 'x', bloques: [{tipo: 'pasos', id: 'p', pasos: [{texto: 'a', estado: 'pendiente', taskId: 'no-existe'}, {texto: 'b', estado: 'pendiente'}]}]})).status, 400);
  const ok = await g.call('POST', `/messages/${messageId}/reply`, {text: 'Ya puedes probarlo', bloques: [
    {tipo: 'prueba', id: 'b1', titulo: 'Probar el tetris', objetivo: 'Haz una línea'},
    {tipo: 'pasos', id: 'b2', pasos: [{id: 's1', texto: 'Tablero', estado: 'pendiente', taskId: a.id}, {texto: 'Menú', estado: 'pendiente', taskId: b.id}]},
    {tipo: 'pregunta', id: 'b3', pregunta: '¿Cámara?', opciones: [{id: 'a', etiqueta: 'A'}, {id: 'b', etiqueta: 'B'}]}]});
  assert.equal(ok.status, 201);
  await g.call('POST', `/tasks/${a.id}/hecha`, {resumen: 'ok'});
  const m = (await g.call('GET', '/messages')).body.find((x: any) => x.id === messageId);
  assert.deepEqual(m.replies.at(-1).bloques[1].pasos.map((p: any) => p.estado), ['hecho', 'ahora']);
  // te esperan: la pregunta sin contestar y una aprobación pendiente; la tarea aprobable lleva teEspera
  const now = new Date().toISOString();
  g.db.prepare("insert into approvals(id,task_id,state,created_at,updated_at) values('ap1',?,'pending',?,?)").run(b.id, now, now);
  const status = (await g.call('GET', '/status')).body;
  assert.deepEqual(status.teEsperan, {total: 2, decisiones: 0, aprobaciones: 1, preguntas: 1});
  const tareas = (await g.call('GET', '/tasks')).body;
  assert.deepEqual(tareas.filter((x: any) => x.teEspera).map((x: any) => x.id), [b.id]);
});

test('brief del director en Unity: orquesta (empezar, reenviar, parar), mirar antes de crear y lo que ya hay', async t => {
  const g = await juego(t), messageId = g.leido('tetris');
  await g.call('POST', '/tasks', tarea);
  appendEvent(g.db, 'vivo.paso', messageId, {id: 'p', texto: 'creo el tablero', estado: 'hecho', hash: 'h', cambios: {creados: ['Tetris3D'], modificados: [], borrados: []}});
  const brief = renderDirectorBrief(g.db, g.dataDir);
  assert.match(brief, /Tetris 3D simple .*en cola: arráncala con task empezar/);
  assert.match(brief, /eres el orquestador/);
  assert.match(brief, /`nomos task empezar` la que nombra .*sin pedir confirmación/);
  assert.match(brief, /nomos task escribir <id>/);
  assert.match(brief, /nomos existe/);
  assert.match(brief, /--bloques <archivo\.json>.*nunca escritos dentro del texto/);
  assert.match(brief, /## Lo que ya hay\n\n- \d\d:\d\d hecho: creo el tablero · creados Tetris3D/);
  assert.doesNotMatch(brief, /no crees tareas/);
  assert.ok(brief.split('\n').length <= 60);
});

const pasoCs = 'using UnityEditor;\npublic static class Paso\n{\n    public static void Ejecutar() { }\n}\n';

/** Hace de editor de Unity: late y consume la cola escribiendo un resultado con `cambios`. */
function editorFalso(u: string, cambios: object, capturas?: object) {
  const cola = vivoDirUnity(u);
  mkdirSync(join(cola, 'salida'), {recursive: true});
  let vivo = true, hechos = 0;
  const bucle = (async () => {
    while (vivo) {
      writeFileSync(join(cola, 'latido.json'), JSON.stringify({pid: process.pid, en: Date.now() / 1000}));
      const entrada = join(cola, 'entrada');
      for (const f of existsSync(entrada) ? readdirSync(entrada).filter(n => n.endsWith('.json')) : []) {
        const trabajo = JSON.parse(readFileSync(join(entrada, f), 'utf8'));
        rmSync(join(entrada, f));
        writeFileSync(join(cola, 'salida', `${trabajo.id}.json`), JSON.stringify({ok: true, salida: 'Tetris3D creado', error: null, ms: 30, cambios, ...(capturas ? {capturas} : {})}));
        hechos++;
      }
      await sleep(30);
    }
  })();
  return {hechos: () => hechos, parar: async () => { vivo = false; await bucle; }};
}

test('caso de anoche de punta a punta: Unity → task create directa → paso con JSON final → repetido rechazado → task hecha → GET /messages', async t => {
  const u = mkdtempSync(join(tmpdir(), 'nomos-anoche-')), dataDir = join(u, '.nomos'), port = String(await freePort());
  mkdirSync(join(u, 'ProjectSettings')); writeFileSync(join(u, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.32f1\n');
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({unrealPath: join(u, 'no-existe.exe')}));
  const capturas = {antes: 'Library/NomosVivo/capturas/x-antes.png', despues: 'Library/NomosVivo/capturas/x-despues.png'};
  const editor = editorFalso(u, {creados: ['Tetris3D'], modificados: [], borrados: []}, capturas);
  t.after(async () => { await editor.parar(); stopService(dataDir); removeDir(u); });
  assert.equal(cli(dataDir, 'start', '--no-open', '--port', port).status, 0);
  const nomos = (...args: string[]) => run(process.execPath, [cliTs, ...args, '--data', dataDir], {cwd: u, windowsHide: true, timeout: 60_000})
    .then(r => ({code: 0, ...r}), (e: any) => ({code: e.code as number, stdout: e.stdout as string, stderr: e.stderr as string}));
  const {token: tk} = JSON.parse(readFileSync(join(dataDir, 'service.json'), 'utf8'));
  const call = async (path: string, body?: object) => (await fetch(`http://127.0.0.1:${port}${path}`, {method: body ? 'POST' : 'GET',
    headers: {Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json'}, body: body && JSON.stringify(body)})).json() as Promise<any>;

  const {messageId, seq} = await call('/messages', {text: 'un tetris en 3D', origin: 'unity'});
  assert.equal((await nomos('ack', String(seq), '--session', 'director')).code, 0);
  const creada = await nomos('task', 'create', '--title', 'Tetris 3D simple', '--area', 'gameplay');
  assert.equal(creada.code, 0, creada.stderr);
  const task = JSON.parse(creada.stdout);
  assert.deepEqual([task.state, task.directa], ['pendiente', 1]);
  const doble = await nomos('task', 'create', '--title', 'tetris 3d', '--area', 'gameplay');
  assert.equal(doble.code, 1);
  assert.deepEqual(JSON.parse(doble.stdout.trim().split('\n').at(-1)!), {ok: false, error: 'tarea_parecida', tarea: {id: task.id, title: 'Tetris 3D simple', state: 'pendiente'}});
  assert.match(doble.stderr, /--aunque-exista/);

  writeFileSync(join(u, 'paso.cs'), pasoCs);
  const paso = await nomos('unity', 'paso', 'paso.cs', '--texto', 'creo el tetris', '--proyecto', u);
  assert.equal(paso.code, 0, paso.stderr);
  const lineas = paso.stdout.trim().split('\n');
  assert.equal(lineas[0], 'Tetris3D creado', 'la salida del script va antes');
  const final = JSON.parse(lineas.at(-1)!);
  assert.equal(final.ok, true);
  assert.equal(final.paso, 'creo el tetris');
  assert.deepEqual(final.cambios.creados, ['Tetris3D']);
  assert.deepEqual(final.capturas, capturas, 'la línea final trae las capturas');
  assert.equal(typeof final.ms, 'number');

  const otra = await nomos('unity', 'paso', 'paso.cs', '--texto', 'creo el tetris', '--proyecto', u);
  assert.equal(otra.code, 1);
  const rechazo = JSON.parse(otra.stdout.trim().split('\n').at(-1)!);
  assert.equal(rechazo.error, 'paso_repetido');
  assert.deepEqual(rechazo.cambios.creados, ['Tetris3D']);
  assert.match(otra.stderr, /ya se hizo.*--repetir/s);
  assert.equal(editor.hechos(), 1, 'el segundo no llegó al editor: no hay dos Tetris3D');

  const hecha = await nomos('task', 'hecha', task.id.slice(0, 8), '--resumen', 'Tetris jugable; sin probar el récord');
  assert.equal(hecha.code, 0, hecha.stderr);
  assert.equal(JSON.parse(hecha.stdout).state, 'done');

  const m = (await call('/messages')).find((x: any) => x.id === messageId);
  assert.deepEqual(m.actividad.map((a: any) => [a.tipo, a.texto, a.estado]), [
    ['tarea', 'Tarea «Tetris 3D simple» creada', 'hecho'],
    ['paso', 'creo el tetris', 'hecho'],
    ['tarea', 'Tarea «Tetris 3D simple» terminada', 'hecho']]);
  assert.deepEqual(m.actividad[1].capturas, capturas, 'la actividad del paso trae sus capturas');
  assert.deepEqual(m.links.map((l: any) => [l.kind, l.taskId]), [['task', task.id]]);
  const ahora = (await call('/tasks')).find((x: any) => x.id === task.id);
  assert.equal(ahora.state, 'done');

  const existe = await nomos('existe', 'Tetris', '3D');
  const r = JSON.parse(existe.stdout);
  assert.equal(r.hay, true);
  assert.deepEqual(r.tareas.map((x: any) => x.estado), ['done']);
  assert.equal(r.pasos[0].texto, 'creo el tetris');
  assert.equal(r.escena.mirada, false);
});

test('nomos existe: archivos por nombre o clase (sin Library ni Temp) y objetos de escena.json', async t => {
  const u = mkdtempSync(join(tmpdir(), 'nomos-existe-'));
  t.after(() => removeDir(u));
  mkdirSync(join(u, 'ProjectSettings')); writeFileSync(join(u, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.32f1\n');
  mkdirSync(join(u, 'Assets', 'Scripts'), {recursive: true}); mkdirSync(join(u, 'Library', 'NomosVivo'), {recursive: true}); mkdirSync(join(u, 'Assets', 'Temp'));
  writeFileSync(join(u, 'Assets', 'Scripts', 'Tetris3D.cs'), 'public class Tetris3D {}');
  writeFileSync(join(u, 'Assets', 'Scripts', 'Juego.cs'), 'public class TetrisPieza : MonoBehaviour {}');
  writeFileSync(join(u, 'Assets', 'Temp', 'Tetris.cs'), '');
  writeFileSync(join(u, 'Library', 'NomosVivo', 'escena.json'), JSON.stringify({escena: 'Main', en: 1, objetos: [
    {ruta: 'Juego/Tetris3D', componentes: ['Tetris3D']}, {ruta: 'Tetris3D (1)', componentes: []}, {ruta: 'Main Camera', componentes: ['Camera']}]}));
  const r = JSON.parse((await run(process.execPath, [cliTs, 'existe', 'tetris', '--data', join(u, '.nomos')], {cwd: u, windowsHide: true})).stdout);
  assert.deepEqual(r.archivos.map((a: any) => a.ruta).sort(), ['Assets/Scripts/Juego.cs', 'Assets/Scripts/Tetris3D.cs']);
  assert.equal(r.archivos.find((a: any) => a.ruta.endsWith('Juego.cs')).clase, 'TetrisPieza');
  assert.deepEqual(r.escena.objetos.map((o: any) => o.ruta), ['Juego/Tetris3D', 'Tetris3D (1)']);
  assert.equal(r.escena.escena, 'Main');
});

/** Tarea 7: una run de director terminada en [desde, hasta] (segundos respecto al acuse) con su fila de tokens, si `nota` la trae. */
function runDirector(db: ReturnType<typeof openDb>, acuse: string, desde: number, hasta: number, nota?: string) {
  const r = startRun(db, {taskId: 'director', role: 'director', provider: 'claude'});
  finishRun(db, r.id, 'done', 'x');
  const at = (s: number) => new Date(Date.parse(acuse) + s * 1000).toISOString();
  db.prepare('update runs set started_at=?, finished_at=? where id=?').run(at(desde), at(hasta), r.id);
  if (nota !== undefined) db.prepare("insert into spends(id,created_at,updated_at,budget_id,run_id,kind,amount,note) values(?,?,?,'b',?,'tokens',0,?)")
    .run(`s-${r.id}`, acuse, acuse, r.id, nota);
}
const usage = (input: number, output: number, cacheRead: number, cacheWrite: number, turns: number) =>
  JSON.stringify({input, output, cacheRead, cacheWrite, turns, model: 'claude-opus'});
const acuseDe = (db: ReturnType<typeof openDb>, id: string) => String(db.prepare('select acked_at from messages where id=?').get(id)!.acked_at);

test('el mensaje suma el coste de sus runs', async t => {
  const g = await juego(t), id = g.leido('pon un cubo'), acuse = acuseDe(g.db, id);
  runDirector(g.db, acuse, -2, 30, usage(5000, 2000, 100000, 10000, 2));
  runDirector(g.db, acuse, -1, 17, usage(4100, 1300, 90000, 10000, 1));
  const m = (await g.call('GET', '/messages')).body.find((x: any) => x.id === id);
  assert.deepEqual(m.coste, {ms: 50_000, entrada: 9100, salida: 3300, cache: 210000, turnos: 3});
});

test('sin medición no hay coste', async t => {
  const g = await juego(t), id = g.leido('pon un cubo'), acuse = acuseDe(g.db, id);
  runDirector(g.db, acuse, -2, 30, 'sin transcripción');
  runDirector(g.db, acuse, -1, 10);
  assert.equal((await g.call('GET', '/messages')).body.find((x: any) => x.id === id).coste, null);
});

test('una run que no acusó el mensaje no le cuenta', async t => {
  const g = await juego(t), id = g.leido('pon un cubo'), acuse = acuseDe(g.db, id);
  runDirector(g.db, acuse, -60, -10, usage(1, 1, 1, 1, 1));
  runDirector(g.db, acuse, -1, 9, usage(100, 50, 0, 0, 1));
  assert.deepEqual((await g.call('GET', '/messages')).body.find((x: any) => x.id === id).coste, {ms: 10_000, entrada: 100, salida: 50, cache: 0, turnos: 1});
});

test('nomos existe: con la escena mirada, un paso de antes no dice que hay; un paso deshecho no sale', async () => {
  const u = mkdtempSync(join(tmpdir(), 'nomos-existe-'));
  try {
    mkdirSync(join(u, 'ProjectSettings')); writeFileSync(join(u, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.32f1\n');
    mkdirSync(join(u, '.nomos')); mkdirSync(join(u, 'Library', 'NomosVivo'), {recursive: true});
    const db = openDb(join(u, '.nomos', 'nomos.db')), m = createMessage(db, 'pon un cubo', 'unity');
    appendEvent(db, 'vivo.paso', m.messageId, {id: 'p1', texto: 'Pongo el CuboRojo', estado: 'hecho', hash: 'a', cambios: {creados: ['CuboRojo'], modificados: [], borrados: []}});
    appendEvent(db, 'vivo.paso', m.messageId, {id: 'p2', texto: 'Le pinto el CuboRojo', estado: 'hecho', hash: 'b', cambios: {creados: [], modificados: ['CuboRojo'], borrados: []}});
    appendEvent(db, 'vivo.deshecho', m.messageId, {messageId: m.messageId, pasos: ['p1']});
    db.close();
    writeFileSync(join(u, 'Library', 'NomosVivo', 'escena.json'), JSON.stringify({escena: 'Main', en: Date.now() / 1000, objetos: [{ruta: 'Main Camera', componentes: ['Camera']}]}));
    const r = JSON.parse((await run(process.execPath, [cliTs, 'existe', 'CuboRojo', '--data', join(u, '.nomos')], {cwd: u, windowsHide: true})).stdout);
    assert.deepEqual(r.pasos.map((p: any) => p.texto), ['Le pinto el CuboRojo'], 'el deshecho no sale');
    assert.equal(r.hay, false, 'la escena no lo tiene: no hay');
  } finally { removeDir(u); }
});
