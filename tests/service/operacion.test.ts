import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { openDb } from '../../service/src/db.ts';
import { createTask, requireTask } from '../../service/src/repo/tasks.ts';
import { listDecisions, openDecision } from '../../service/src/repo/decisions.ts';
import { sweepAutoDecisions } from '../../service/src/decisiones-auto.ts';
import { reconcileOptions } from '../../service/src/handlers/reconcile.ts';
import { limits, readConfig, roleModel } from '../../service/src/config.ts';
import { needsApproval } from '../../service/src/approvals.ts';
import { delegado, frasesOperacion, operacion, operacionPorDefecto, preguntarOperacion } from '../../service/src/operacion.ts';
import { removeDir } from '../remove-dir.ts';
import { cli } from '../cli-helpers.ts';
import { doctor } from '../../service/src/doctor.ts';

const fuera = {operacion: {presente: false, decidePorMi: true}};
const descartar = [{id: 'descartar', label: 'Descartar', description: 'Tirar lo hecho'}, {id: 'cancelar', label: 'Cancelar', description: 'Parar'}];
const conConfig = (config: unknown, fn: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-operacion-'));
  try { writeFileSync(join(dir, 'config.json'), JSON.stringify(config)); fn(dir); } finally { removeDir(dir); }
};

test('operación: sin el bloque todo sigue como hoy', () => {
  assert.deepEqual(operacion({}), operacionPorDefecto);
  assert.equal(delegado({}), false);
  assert.equal(limits({}).arte, 2);
  assert.equal(needsApproval({title: 'Salto', spec: '', area: 'gameplay', assigneeRole: null}, {}), true);
  const db = openDb(':memory:'), task = createTask(db, {title: 'R1', area: 'gameplay'});
  const d = openDecision(db, {taskId: task.id, reason: 'Reconciliar worker existente', options: reconcileOptions});
  assert.equal(sweepAutoDecisions(db, {}, Date.parse(d.createdAt)), 0, 'al momento no: espera su plazo');
  db.close();
});

test('operación: sin nadie delante y decidiendo por mí, la opción que sigue adelante se elige al momento', () => {
  const db = openDb(':memory:'), task = createTask(db, {title: 'R1', area: 'gameplay'}), otra = createTask(db, {title: 'R2', area: 'gameplay'});
  const reconciliar = openDecision(db, {taskId: task.id, reason: 'Reconciliar worker existente', options: reconcileOptions});
  const soloTirar = openDecision(db, {taskId: otra.id, reason: '¿Qué hago con R2?', options: descartar});
  assert.equal(sweepAutoDecisions(db, fuera, Date.parse(reconciliar.createdAt)), 1);
  assert.equal(listDecisions(db, 'resolved')[0].chosenOptionId, 'leave');
  assert.equal(requireTask(db, task.id).decisionId, null);
  assert.equal(listDecisions(db, 'open')[0].id, soloTirar.id, 'con solo «Descartar» o «Cancelar» queda abierta');
  // genérica: la recomendada que sigue adelante
  const t3 = createTask(db, {title: 'R3', area: 'gameplay'});
  openDecision(db, {taskId: t3.id, reason: 'Revisar el conflicto de R3', options: [{id: 'resolver', label: 'Resolver en el worktree', description: '', recommended: true}, ...descartar]});
  assert.equal(sweepAutoDecisions(db, fuera), 1);
  assert.equal(listDecisions(db, 'resolved').find(d => d.taskId === t3.id)!.chosenOptionId, 'resolver');
  assert.equal(needsApproval({title: 'Salto', spec: '', area: 'gameplay', assigneeRole: null}, fuera), false, 'approval.areas = []');
  db.close();
});

test('operación: lo de nuncaSin (presupuesto agotado) queda siempre abierto', () => {
  const db = openDb(':memory:'), task = createTask(db, {title: 'R1', area: 'gameplay'});
  const d = openDecision(db, {taskId: task.id, reason: 'Presupuesto agotado: tokens', options: [
    {id: 'increase', label: 'Ampliar presupuesto', description: '', recommended: true}, {id: 'stop', label: 'Detener', description: ''}]});
  assert.equal(sweepAutoDecisions(db, {...fuera, decisiones: {autonomo: true}}, Date.parse(d.createdAt) + 24 * 3_600_000), 0);
  assert.equal(listDecisions(db, 'open').length, 1);
  db.close();
});

test('operación: juezDeArte director o nadie apaga el worker juez de arte (limits.arte = 0)', () => {
  assert.equal(limits({operacion: {juezDeArte: 'director'}} as never).arte, 0);
  assert.equal(limits({operacion: {juezDeArte: 'nadie'}, limits: {arte: 3}} as never).arte, 0);
  assert.equal(limits({operacion: {juezDeArte: 'worker'}, limits: {arte: 3}} as never).arte, 3);
});

test('operación: una clave desconocida o un valor imposible da un error que dice cuál y qué vale', () => {
  conConfig({operacion: {presnte: false}}, dir =>
    assert.throws(() => readConfig(dir), /clave desconocida «operacion\.presnte»; valen presente, decidePorMi, juezDeArte, nuncaSin/));
  conConfig({operacion: {juezDeArte: 'yo'}}, dir => assert.throws(() => readConfig(dir), /«operacion\.juezDeArte».*valen worker, director, nadie/));
  conConfig({integracion: {pesado: 5}}, dir => assert.throws(() => readConfig(dir), /clave desconocida «integracion\.pesado»; valen pesadoMb/));
  conConfig({...fuera, integracion: {pesadoMb: 250}}, dir => assert.equal(readConfig(dir).operacion?.presente, false));
});

test('operación: los modelos de los workers salen de modelosPermitidos', () => {
  conConfig({workerModel: 'fable'}, dir => assert.throws(() => readConfig(dir), /"fable".*valen sonnet, opus, haiku/));
  conConfig({modelosPermitidos: ['sonnet', 'fable'], workerModel: 'fable', models: {revisor: 'sonnet'}}, dir => {
    const config = readConfig(dir);
    assert.equal(roleModel(config, 'implementacion'), 'fable');
  });
  conConfig({modelosPermitidos: ['sonnet'], models: {revisor: 'opus'}}, dir => assert.throws(() => readConfig(dir), /"opus".*valen sonnet/));
});

test('operación: frases, no JSON', () => {
  const frases = frasesOperacion({...fuera, operacion: {...fuera.operacion, juezDeArte: 'director'}}).join('\n');
  assert.match(frases, /No hay nadie delante/);
  assert.match(frases, /nunca «Descartar» ni «Cancelar»/);
  assert.match(frases, /las juzga el director/);
  assert.match(frases, /Nunca sin preguntarte: gastar dinero, borrar trabajo, publicar fuera del repo\./);
  assert.ok(!frases.includes('{'));
});

test('operación: al crear el proyecto pregunta si estarás delante y si decide por ti; sin terminal no pregunta', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-pregunta-'));
  try {
    assert.equal(await preguntarOperacion(dir, {entrada: new PassThrough(), salida: new PassThrough(), interactivo: false}), null);
    const entrada = new PassThrough(), salida = new PassThrough();
    let dicho = ''; salida.on('data', d => { dicho += d; });
    entrada.end('no\nquizá\nsi\n');
    assert.deepEqual(await preguntarOperacion(dir, {entrada, salida, interactivo: true}), {presente: false, decidePorMi: true});
    assert.match(dicho, /¿Vas a estar delante mientras trabaja\?/);
    assert.match(dicho, /¿Decido yo lo que se pueda decidir\?/);
    assert.match(dicho, /Responde si o no/);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).operacion, {presente: false, decidePorMi: true});
    assert.equal(await preguntarOperacion(dir, {entrada: new PassThrough(), salida, interactivo: true}), null, 'con el bloque ya escrito no repite');
  } finally { removeDir(dir); }
});

test('operación: nomos operacion imprime frases y con opciones cambia el bloque; doctor lo resume', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-operacion-cli-'));
  try {
    const antes = cli(dir, 'operacion');
    assert.equal(antes.status, 0, antes.stderr);
    assert.match(antes.stdout, /^Hay una persona delante/);
    assert.throws(() => JSON.parse(antes.stdout), 'frases, no JSON');
    const cambio = cli(dir, 'operacion', '--presente', 'no', '--decide-por-mi', 'si', '--juez', 'director');
    assert.equal(cambio.status, 0, cambio.stderr);
    assert.match(cambio.stdout, /No hay nadie delante[\s\S]*las juzga el director/);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).operacion, {presente: false, decidePorMi: true, juezDeArte: 'director'});
    const mal = cli(dir, 'operacion', '--juez', 'yo');
    assert.equal(mal.status, 1); assert.match(mal.stderr, /worker\|director\|nadie/);
    const db = openDb(':memory:');
    try { assert.match((await doctor(dir, db, {orca: {isRunning: async () => true}} as never)).find(r => r.id === 'operacion')!.detail, /No hay nadie delante/); }
    finally { db.close(); }
    writeFileSync(join(dir, 'config.json'), JSON.stringify({operacion: {juez: 'director'}}));
    const roto = cli(dir, 'operacion');
    assert.equal(roto.status, 1); assert.match(roto.stderr, /clave desconocida «operacion\.juez»/);
  } finally { removeDir(dir); }
});
