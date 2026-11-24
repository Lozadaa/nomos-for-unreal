import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../service/src/db.ts';
import { createMessage, listEvents } from '../service/src/store.ts';
import { listMessages } from '../service/src/chat.ts';
import { createTask } from '../service/src/repo/tasks.ts';
import { openDecision } from '../service/src/repo/decisions.ts';
import { TIPOS, validarBloques } from '../service/src/vivo/bloques.ts';
import { directorTick, ESPERA_PERSONA_MS, renderDirectorBrief } from '../service/src/director.ts';
import { anotarCorreccion } from '../service/src/reglas.ts';
import { removeDir } from './remove-dir.ts';
import { fixture, requestJson } from './helpers.ts';

/** Componentes en las respuestas de Nomos (docs/vivo-componentes.md). */
function base(t: any) {
  const root = mkdtempSync(join(tmpdir(), 'nomos-bloques-')), dataDir = join(root, '.nomos');
  mkdirSync(dataDir, {recursive: true});
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({director: {mode: 'sesion'}}));
  const db = openDb(join(dataDir, 'nomos.db'));
  t.after(() => { db.close(); removeDir(root); });
  return {db, dataDir};
}

const ejemplos = (ids: {taskId: string; decisionId: string; approvalId: string; reglaId?: string}) => ({
  texto: {md: '**Hecho**: la cámara baja 40 cm.'},
  tarea: {taskId: ids.taskId},
  pregunta: {pregunta: '¿Cómo se ve el tablero?', opciones: [{id: 'frente', etiqueta: 'De frente', recomendada: true}, {id: 'cenital', etiqueta: 'Desde arriba'}]},
  opciones: {opciones: [{id: 'si', etiqueta: 'Sí'}, {id: 'no', etiqueta: 'No'}]},
  pasos: {titulo: 'Plan', pasos: [{texto: 'Tablero', estado: 'ahora'}, {texto: 'Piezas', estado: 'pendiente'}]},
  objeto: {ruta: '/Main Camera', etiqueta: 'Main Camera'},
  imagen: {ruta: 'docs/capturas/tetris.png', pie: 'Así se ve'},
  codigo: {ruta: 'Assets/Scripts/Tetris.cs', linea: 12},
  decision: {decisionId: ids.decisionId},
  aprobacion: {approvalId: ids.approvalId},
  aviso: {nivel: 'atencion', texto: 'Nomos está en pausa', accion: {etiqueta: 'Seguir', orden: 'seguir'}},
  prueba: {titulo: 'Probar el tetris', objetivo: 'Haz una línea', rutaObjeto: '/Tetris3D'},
  regla: {reglaId: ids.reglaId},
  ajuste: {rutaObjeto: '/Main Camera', parametro: 'camara.campo', etiqueta: 'Campo de visión', min: 30, max: 90, paso: 1, unidad: '°'},
  comparacion: {titulo: 'La cámara', antes: {ruta: 'Library/NomosVivo/capturas/p1-antes.png'}, despues: {ruta: 'Library/NomosVivo/capturas/p1-despues.png', pie: 'Más baja'}},
  asset: {nombre: 'Feel', autor: 'More Mountains', url: 'https://assetstore.unity.com/packages/tools/particles-effects/feel-183370', motivo: 'Temblor y rebote al golpear'},
});

function datos(db: any) {
  const task = createTask(db, {title: 'Tetris', area: 'gameplay'});
  const decision = openDecision(db, {taskId: task.id, reason: '¿Cámara?', evidence: [], options: [{id: 'a', label: 'A', description: 'a'}, {id: 'b', label: 'B', description: 'b'}]});
  const approvalId = 'ap-1', ahora = new Date().toISOString();
  db.prepare("insert into approvals(id,task_id,state,focus,created_at,updated_at) values (?,?,'pending','[]',?,?)").run(approvalId, task.id, ahora, ahora);
  const reglaId = anotarCorreccion(db, undefined, {texto: 'Textos del pie, pequeños', cita: 'más pequeño'}).id;
  return {taskId: task.id, decisionId: decision.id, approvalId, reglaId};
}

test('bloques: cada tipo del catálogo con su ejemplo es válido', t => {
  const {db} = base(t);
  const ej = ejemplos(datos(db)) as Record<string, object>;
  assert.deepEqual(Object.keys(ej).sort(), [...TIPOS].sort(), 'un ejemplo por tipo');
  for (const tipo of TIPOS) assert.equal(validarBloques(db, [{tipo, id: 'b1', ...ej[tipo]}]).length, 1, tipo);
});

test('bloques: cada fallo dice qué bloque, por qué y los tipos válidos', t => {
  const {db} = base(t);
  const casos: [unknown, RegExp][] = [
    [[{tipo: 'carrusel', id: 'b1'}], /bloque 1 \(«b1»\): el tipo «carrusel» no existe\. Tipos válidos: texto, tarea/],
    [[{tipo: 'texto', md: 'x'}], /necesita un «id»/],
    [[{tipo: 'texto', id: 'b1'}], /necesita «md»/],
    [[{tipo: 'texto', id: 'b1', md: 'x'}, {tipo: 'texto', id: 'b1', md: 'y'}], /el id «b1» se repite/],
    [[{tipo: 'tarea', id: 'b1', taskId: 'no-existe'}], /la tarea «no-existe» no existe/],
    [[{tipo: 'decision', id: 'b1', decisionId: 'x'}], /la decisión «x» no existe/],
    [[{tipo: 'aprobacion', id: 'b1', approvalId: 'x'}], /la aprobación «x» no existe/],
    [[{tipo: 'pregunta', id: 'b1', pregunta: '¿?', opciones: [{id: 'a', etiqueta: 'A'}]}], /«opciones» lleva de 2 a 6/],
    [[{tipo: 'pregunta', id: 'b1', pregunta: '¿?', opciones: [{id: 'a', etiqueta: 'A'}, {id: 'a', etiqueta: 'B'}]}], /«a» se repite/],
    [[{tipo: 'opciones', id: 'b1', opciones: [{id: 'a'}, {id: 'b', etiqueta: 'B'}]}], /la opción 1 necesita «id» y «etiqueta»/],
    [[{tipo: 'pasos', id: 'b1', pasos: [{texto: 'a', estado: 'hecho'}, {texto: 'b', estado: 'quizá'}]}], /el paso 2 necesita/],
    [[{tipo: 'objeto', id: 'b1', ruta: '/A'}], /necesita «ruta» y «etiqueta»/],
    [[{tipo: 'imagen', id: 'b1', ruta: '../../secreto.png'}], /«ruta» va dentro del proyecto/],
    [[{tipo: 'codigo', id: 'b1'}], /necesita «texto» o «ruta»/],
    [[{tipo: 'aviso', id: 'b1', nivel: 'grave', texto: 'x'}], /necesita «nivel»/],
    [[{tipo: 'aviso', id: 'b1', nivel: 'info', texto: 'x', accion: {etiqueta: 'Borrar', orden: 'borrar'}}], /«accion» necesita/],
    [Array.from({length: 7}, (_, i) => ({tipo: 'texto', id: `b${i}`, md: 'x'})), /como mucho 6, llegaron 7/],
    ['no es lista', /tiene que ser una lista/],
  ];
  for (const [bloques, error] of casos) assert.throws(() => validarBloques(db, bloques), error, JSON.stringify(bloques).slice(0, 60));
  assert.throws(() => validarBloques(db, [{tipo: 'carrusel', id: 'b1'}]), /^Error: invalid_bloque: /);
});

test('comparacion: antes y después con rutas dentro del proyecto', t => {
  const {db} = base(t);
  const ok = {tipo: 'comparacion', id: 'c1', antes: {ruta: 'a.png'}, despues: {ruta: 'b.png'}};
  assert.equal(validarBloques(db, [ok]).length, 1);
  assert.throws(() => validarBloques(db, [{...ok, despues: {pie: 'x'}}]), /invalid_bloque: .*despues/);
  assert.throws(() => validarBloques(db, [{...ok, antes: {ruta: '../x.png'}}]), /invalid_bloque: .*antes/);
});

test('POST /messages/<id>/reply con bloques: GET /messages los devuelve; inválidos dan 400 invalid_bloque', async t => {
  const {server} = await fixture(t);
  const {messageId} = await (await requestJson(server, 'POST', '/messages', {text: 'hazme un tetris', origin: 'unity'})).json();
  const bloques = [{tipo: 'pregunta', id: 'b1', pregunta: '¿Cómo se ve el tablero?', opciones: [{id: 'frente', etiqueta: 'De frente', recomendada: true}, {id: 'cenital', etiqueta: 'Desde arriba'}]},
    {tipo: 'pasos', id: 'b2', pasos: [{texto: 'Tablero', estado: 'ahora'}, {texto: 'Caída', estado: 'pendiente'}]}];
  assert.equal((await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'Antes de empezar, dime cómo quieres la cámara.', bloques})).status, 201);
  const [m] = await (await requestJson(server, 'GET', '/messages')).json();
  assert.equal(m.replies[0].text, 'Antes de empezar, dime cómo quieres la cámara.');
  assert.deepEqual(m.replies[0].bloques.map((b: any) => b.tipo), ['pregunta', 'pasos']);
  const mal = await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'x', bloques: [{tipo: 'carrusel', id: 'b1'}]});
  assert.equal(mal.status, 400);
  assert.match((await mal.json()).error, /^invalid_bloque: .*carrusel.*Tipos válidos/);
});

test('una valla ```nomos en el texto sale como bloques; si no valida se quita igual y nunca llega JSON crudo', async t => {
  const {server} = await fixture(t);
  const {messageId} = await (await requestJson(server, 'POST', '/messages', {text: 'pon un cubo rojo', origin: 'unity'})).json();
  const comparacion = {tipo: 'comparacion', id: 'c1', antes: {ruta: 'Library/NomosVivo/capturas/x-antes.png'}, despues: {ruta: 'Library/NomosVivo/capturas/x-despues.png'}};
  const valla = (tipo: string, v: unknown) => '\n\n```' + tipo + '\n' + JSON.stringify(v) + '\n```';
  const objeto = {tipo: 'objeto', id: 'o1', ruta: '/Cubo', etiqueta: 'Cubo'};
  // la del recorrido: el bloque dentro del texto, y además otro por --bloques
  assert.equal((await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'Listo: cubo rojo.' + valla('nomos', [comparacion]), bloques: [objeto]})).status, 201);
  // inválido: se quita y la respuesta sale sin él
  assert.equal((await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'Otra.' + valla('nomos', [{tipo: 'comparacion', id: 'c2', antes: {ruta: '../x.png'}}])})).status, 201);
  // ```json con una lista de bloques también; un ```json que no es eso se queda (es un ejemplo de código)
  assert.equal((await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'Y esto.' + valla('json', [objeto])})).status, 201);
  assert.equal((await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'Config:' + valla('json', {velocidad: 3})})).status, 201);
  const [m] = await (await requestJson(server, 'GET', '/messages')).json();
  assert.deepEqual(m.replies.map((r: any) => r.text), ['Listo: cubo rojo.', 'Otra.', 'Y esto.', 'Config:' + valla('json', {velocidad: 3})]);
  assert.deepEqual(m.replies[0].bloques.map((b: any) => b.tipo), ['objeto', 'comparacion']);
  assert.deepEqual(m.replies[1].bloques ?? [], []);
  assert.deepEqual(m.replies[2].bloques.map((b: any) => b.id), ['o1']);
  for (const r of m.replies.slice(0, 3)) assert.doesNotMatch(r.text, /```|"tipo"/);
});

test('contestar un bloque: guarda lo elegido, crea el mensaje con respondeA, despierta al director; dos veces da 409', async t => {
  const {server, db} = await fixture(t);
  const {messageId} = await (await requestJson(server, 'POST', '/messages', {text: 'hazme un tetris', origin: 'unity'})).json();
  db.prepare('update messages set acked_at=? where id=?').run(new Date().toISOString(), messageId);
  const bloques = [{tipo: 'pregunta', id: 'b1', pregunta: '¿Cómo se ve el tablero?', opciones: [{id: 'frente', etiqueta: 'De frente'}, {id: 'cenital', etiqueta: 'Desde arriba'}]}];
  await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'Dime la cámara.', bloques});
  const r = await requestJson(server, 'POST', `/messages/${messageId}/bloques/b1/respuesta`, {elegidas: ['cenital']});
  assert.equal(r.status, 201);
  const nuevo = await r.json();
  assert.equal(nuevo.texto, 'Desde arriba');
  const recibido = listEvents(db, 0).find(e => e.type === 'message.received' && e.messageId === nuevo.messageId)!;
  assert.deepEqual(recibido.payload.respondeA, {messageId, bloqueId: 'b1', elegidas: ['cenital'], pregunta: '¿Cómo se ve el tablero?'});
  assert.equal(recibido.payload.origin, 'unity', 'es la persona: despierta al director');
  const lista = listMessages(db);
  assert.deepEqual(lista.find(m => m.id === messageId)!.replies[0].bloques[0], {...bloques[0], respuesta: {elegidas: ['cenital'], texto: 'Desde arriba', at: (lista.find(m => m.id === messageId)!.replies[0].bloques[0] as any).respuesta.at}});
  assert.equal((await requestJson(server, 'POST', `/messages/${messageId}/bloques/b1/respuesta`, {elegidas: ['frente']})).status, 409, 'no se contesta dos veces');
  assert.equal((await requestJson(server, 'POST', `/messages/${messageId}/bloques/b9/respuesta`, {elegidas: ['frente']})).status, 404);
});

test('contestar: una sola opción salvo «varias», «Otra cosa» solo con «libre», y la opción tiene que existir', async t => {
  const {server} = await fixture(t);
  const {messageId} = await (await requestJson(server, 'POST', '/messages', {text: 'hola', origin: 'web'})).json();
  await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'Elige.', bloques: [
    {tipo: 'pregunta', id: 'una', pregunta: '¿?', opciones: [{id: 'a', etiqueta: 'A'}, {id: 'b', etiqueta: 'B'}]},
    {tipo: 'pregunta', id: 'varias', pregunta: '¿?', varias: true, libre: true, opciones: [{id: 'a', etiqueta: 'A'}, {id: 'b', etiqueta: 'B'}]},
    {tipo: 'pasos', id: 'plan', pasos: [{texto: 'a', estado: 'hecho'}, {texto: 'b', estado: 'ahora'}]}]});
  const contestar = (id: string, cuerpo: object) => requestJson(server, 'POST', `/messages/${messageId}/bloques/${id}/respuesta`, cuerpo);
  assert.equal((await contestar('una', {elegidas: ['a', 'b']})).status, 400);
  assert.equal((await contestar('una', {elegidas: ['z']})).status, 400);
  assert.equal((await contestar('una', {elegidas: [], texto: 'otra'})).status, 400);
  assert.equal((await contestar('plan', {elegidas: ['a']})).status, 400, 'un plan no se contesta');
  const r = await contestar('varias', {elegidas: ['a', 'b'], texto: 'y sonido'});
  assert.equal(r.status, 201);
  assert.equal((await r.json()).texto, 'A, B, y sonido');
});

test('la respuesta a un bloque despierta al director por evento y su brief enseña la pregunta y lo elegido', t => {
  const {db, dataDir} = base(t);
  const {messageId} = createMessage(db, 'Desde arriba', 'unity', {respondeA: {messageId: 'm0', bloqueId: 'b1', elegidas: ['cenital'], pregunta: '¿Cómo se ve el tablero?'}});
  directorTick({db, dataDir}, Date.now() + ESPERA_PERSONA_MS + 1000);
  assert.equal(db.prepare("select count(*) n from commands where type='director.wake'").get()!.n, 1);
  assert.match(renderDirectorBrief(db, dataDir), /responde a «¿Cómo se ve el tablero\?»: «Desde arriba»/);
  void messageId;
});

const ajuste = {tipo: 'ajuste', id: 'fov', rutaObjeto: '/Main Camera', parametro: 'camara.campo', etiqueta: 'Campo de visión', min: 30, max: 90, paso: 1, unidad: '°'};

test('ajuste: numérico con min < max, color sin rango, prop: libre y el catálogo en el error', t => {
  const {db} = base(t);
  assert.equal(validarBloques(db, [ajuste]).length, 1);
  assert.equal(validarBloques(db, [{...ajuste, parametro: 'prop:Jugador.velocidad', etiqueta: 'Velocidad'}]).length, 1);
  assert.equal(validarBloques(db, [{tipo: 'ajuste', id: 'c', rutaObjeto: '/Luz', parametro: 'luz.color', etiqueta: 'Color'}]).length, 1);
  const {max, ...sinMax} = ajuste; void max;
  assert.throws(() => validarBloques(db, [sinMax]), /«max»/);
  assert.throws(() => validarBloques(db, [{...ajuste, min: 90, max: 30}]), /«min» menor que «max»/);
  assert.throws(() => validarBloques(db, [{...ajuste, parametro: 'inventado'}]), /«inventado».*camara\.campo.*material\.color.*prop:/);
  assert.throws(() => validarBloques(db, [{...ajuste, parametro: 'prop:sinpunto'}]), /prop:/);
  assert.throws(() => validarBloques(db, [{tipo: 'ajuste', id: 'c', rutaObjeto: '/Luz', parametro: 'luz.color', etiqueta: 'Color', min: 0}]), /color.*«min»/);
  assert.throws(() => validarBloques(db, [{...ajuste, rutaObjeto: ''}]), /«rutaObjeto»/);
});

test('ajustar guarda el valor y no despierta', async t => {
  const {server, db} = await fixture(t), {dataDir} = base(t);
  const {messageId} = await (await requestJson(server, 'POST', '/messages', {text: 'abre un poco la cámara', origin: 'unity'})).json();
  await requestJson(server, 'POST', `/messages/${messageId}/reply`, {text: 'Hecho; ajústalo a tu gusto.', bloques: [ajuste, {tipo: 'texto', id: 't', md: 'x'}]});
  const eventos = (tipo: string) => listEvents(db, 0).filter(e => e.type === tipo).length;
  const antes = {recibidos: eventos('message.received'), despertares: Number(db.prepare("select count(*) n from commands where type='director.wake'").get()!.n)};
  const ajustar = (bloque: string, valor: unknown) => requestJson(server, 'POST', `/messages/${messageId}/bloques/${bloque}/ajuste`, {valor});
  assert.equal((await ajustar('fov', 48)).status, 201);
  const r = await ajustar('fov', 52);
  assert.equal(r.status, 201);
  assert.equal(typeof (await r.json()).seq, 'number');
  const [m] = await (await requestJson(server, 'GET', '/messages')).json();
  assert.equal(m.replies[0].bloques[0].valorActual, 52);
  assert.equal(m.replies[0].bloques[1].valorActual, undefined);
  assert.equal(eventos('message.received'), antes.recibidos, 'no crea mensaje');
  assert.equal(Number(db.prepare("select count(*) n from commands where type='director.wake'").get()!.n), antes.despertares, 'no despierta');
  assert.equal(eventos('message.block_adjusted'), 2);
  assert.equal((await ajustar('t', 3)).status, 400, 'un texto no se ajusta');
  assert.equal((await ajustar('fov', 'mucho')).status, 400, 'un número es un número');
  assert.equal((await ajustar('nada', 3)).status, 404);
  assert.match(renderDirectorBrief(db, dataDir), /La persona dejó Campo de visión en 52/);
});
