import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorDe, colores, nombreDe, nombres } from '../service/src/vivo/identidad.ts';
import { agentes } from '../service/src/vivo/agentes.ts';
import { desde, ESPERA_MAX_MS, MAX_ACTORES, MAX_TEXTO, MEMORIA, publicar, soltarEsperas } from '../service/src/vivo/toques.ts';
import { esperaDe } from '../service/src/routes/vivo.ts';
import { createTask } from '../service/src/repo/tasks.ts';
import { finishRun, startRun } from '../service/src/repo/runs.ts';
import { acquire } from '../service/src/leases.ts';
import { fixture, requestJson } from './helpers.ts';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { editorDePersona, encolar, runVivo, vivoDir } from '../service/src/editor/vivo.ts';
import { ueCli } from '../service/src/editor/caliente.ts';
import { removeDir } from './remove-dir.ts';

test('el nombre y el color de una run no cambian', () => {
  const run = {id: 'a1b2', taskId: 't1', role: 'implementacion'};
  assert.equal(nombreDe(run), nombreDe({...run}));
  assert.equal(colorDe(run), colorDe({...run}));
  assert.ok(nombres.includes(nombreDe(run)));
  assert.match(colorDe(run), /^#[0-9A-F]{6}$/);
});
test('el director se llama Director y lleva siempre el primer color', () => {
  const d = {id: 'x', taskId: 'director', role: 'director'};
  assert.equal(nombreDe(d), 'Director');
  assert.equal(colorDe(d), colores[0]);
});
test('100 runs seguidas usan al menos 20 nombres distintos', () => {
  const vistos = new Set(Array.from({length: 100}, (_, i) => nombreDe({id: `run-${i}`, taskId: 't', role: 'qa'})));
  assert.ok(vistos.size >= 20);
});
test('24 nombres sin repetir, 8 colores, y ninguna run de tarea usa el color del director', () => {
  assert.equal(new Set(nombres).size, 24);
  assert.equal(colores.length, 8);
  for (let i = 0; i < 200; i++) assert.notEqual(colorDe({id: `r${i}`, taskId: 't'}), colores[0]);
});

test('agentes: las runs en marcha con su tarea y sus reservas; la terminada no sale; sin token 401', async t => {
  const {server, db} = await fixture(t);
  const tarea = createTask(db, {title: 'Bajar la cámara', area: 'camara', state: 'implementando'});
  const obrero = startRun(db, {taskId: tarea.id, role: 'implementacion', provider: 'claude', startedAt: '2026-11-23T10:00:00.000Z'});
  const director = startRun(db, {taskId: 'director', role: 'director', provider: 'claude', startedAt: '2026-11-23T11:00:00.000Z'});
  const vieja = startRun(db, {taskId: tarea.id, role: 'revisor', provider: 'claude'});
  finishRun(db, vieja.id, 'done', 'ok');
  acquire(db, obrero.id, tarea.id, ['Content/Maps/L_Ring.umap', 'Source/Juego/Camara.cpp']);
  const lista = agentes(db);
  assert.deepEqual(lista.map(a => a.runId), [director.id, obrero.id], 'la más reciente primero');
  const [d, o] = lista;
  assert.deepEqual([d.nombre, d.color, d.taskId, d.titulo], ['Director', colores[0], 'director', '']);
  assert.equal(o.titulo, 'Bajar la cámara');
  assert.equal(o.nombre, nombreDe({id: obrero.id, taskId: tarea.id, role: 'implementacion'}));
  assert.deepEqual(o.archivos, ['Content/Maps/L_Ring.umap', 'Source/Juego/Camara.cpp']);
  assert.equal(o.desde, '2026-11-23T10:00:00.000Z');
  assert.equal(o.ahora, 'Implementando');
  const http = await requestJson(server, 'GET', '/vivo/agentes');
  assert.equal(http.status, 200);
  assert.deepEqual(await http.json(), lista);
  assert.equal((await requestJson(server, 'GET', '/vivo/agentes', undefined, 'x')).status, 401);
});

test('quien espera recibe el toque en cuanto se publica', async () => {
  const espera = desde(1e9, 5_000);
  publicar({runId: 'r1', nivel: '/Game/L_Uno', texto: 'mueve la cámara', actores: [], mas: 0});
  const {toques} = await espera;
  assert.equal(toques.length, 1);
  assert.equal(toques[0].texto, 'mueve la cámara');
});
test('desde n devuelve al momento lo publicado después de n', async () => {
  const n = publicar({runId: 'r1', nivel: '/Game/L_Uno', texto: 'uno', actores: [], mas: 0});
  publicar({runId: 'r1', nivel: '/Game/L_Uno', texto: 'dos', actores: [], mas: 0});
  const t0 = Date.now(), r = await desde(n, 5_000);
  assert.ok(Date.now() - t0 < 100);
  assert.deepEqual(r.toques.map(x => x.texto), ['dos']);
  assert.equal(r.n, n + 1);
});
test('sin toques, la espera vuelve vacía al cumplirse', async () => {
  const {n, toques} = await desde(999_999, 50);
  assert.deepEqual(toques, []);
  assert.ok(n >= 0);
});
test('un toque con 1000 actores guarda 50 y cuenta el resto', async () => {
  const actor = (i: number) => ({ruta: `/Game/L.L:A_${i}`, etiqueta: `A_${i}`, centro: [0, 0, 0] as [number, number, number], extension: [1, 1, 1] as [number, number, number]});
  const n = publicar({runId: 'r1', nivel: '/Game/L', texto: 'muchos', actores: Array.from({length: 1000}, (_, i) => actor(i)), mas: 0});
  const [t] = (await desde(n - 1, 0)).toques;
  assert.equal(t.actores.length, MAX_ACTORES);
  assert.equal(t.mas, 950);
});
test('un «desde» más viejo que la memoria devuelve lo que queda, sin fallar', async () => {
  const primero = publicar({runId: 'r', nivel: 'L', texto: '0', actores: [], mas: 0});
  for (let i = 1; i < 250; i++) publicar({runId: 'r', nivel: 'L', texto: String(i), actores: [], mas: 0});
  const {toques} = await desde(primero - 1, 0);
  assert.equal(toques.length, MEMORIA);
  assert.equal(toques.at(-1)!.texto, '249');
});
test('parar el servicio suelta las esperas abiertas', async () => {
  const t0 = Date.now(), espera = desde(1e9, 20_000);
  soltarEsperas();
  assert.deepEqual((await espera).toques, []);
  assert.ok(Date.now() - t0 < 100);
});
test('POST /vivo/toque recorta el texto, valida runId; GET /vivo/toques acota la espera', async t => {
  const {server} = await fixture(t);
  const ok = await requestJson(server, 'POST', '/vivo/toque', {runId: 'r9', nivel: '/Game/L', texto: 'x'.repeat(500), actores: []});
  assert.equal(ok.status, 201);
  const {n} = await ok.json();
  const leido = await (await requestJson(server, 'GET', `/vivo/toques?desde=${n - 1}&espera=0`)).json();
  assert.equal(leido.toques[0].texto.length, MAX_TEXTO);
  assert.equal(leido.toques[0].runId, 'r9');
  const malo = await requestJson(server, 'POST', '/vivo/toque', {runId: 7, nivel: 'L', texto: 'x', actores: []});
  assert.equal(malo.status, 400);
  assert.deepEqual(await malo.json(), {error: 'invalid_run'});
  assert.equal(esperaDe('600'), ESPERA_MAX_MS);
  assert.equal(esperaDe(null), 0);
  assert.equal((await requestJson(server, 'GET', '/vivo/toques?desde=0', undefined, 'x')).status, 401);
});

function juegoVivo() {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-vivo-')), uproject = join(dir, 'Juego.uproject');
  writeFileSync(uproject, '{}'); writeFileSync(join(dir, 'mover.py'), 'print(1)');
  return {dir, uproject, cola: vivoDir(uproject)};
}
const late = (cola: string, pid = process.pid) => { mkdirSync(cola, {recursive: true}); writeFileSync(join(cola, 'latido.json'), JSON.stringify({pid, en: Date.now() / 1000})); };

test('sin latido: editor_cerrado en menos de 5 s y nada en entrada/', async () => {
  const {dir, uproject, cola} = juegoVivo();
  try {
    const t0 = Date.now();
    await assert.rejects(runVivo(uproject, join(dir, 'mover.py'), {runId: 'r1', texto: 'prueba'}), /editor_cerrado/);
    assert.ok(Date.now() - t0 < 5000);
    assert.equal(editorDePersona(uproject), false);
    assert.ok(!existsSync(join(cola, 'entrada')) || readdirSync(join(cola, 'entrada')).length === 0);
  } finally { removeDir(dir); }
});

test('con latido: el trabajo lleva el run y el texto del paso, y vuelve el resultado', async () => {
  const {dir, uproject, cola} = juegoVivo();
  try {
    late(cola);
    assert.equal(editorDePersona(uproject), true);
    let visto: any = null;
    const consumidor = (async () => {
      for (let i = 0; i < 100 && !visto; i++, await sleep(20)) {
        const [f] = existsSync(join(cola, 'entrada')) ? readdirSync(join(cola, 'entrada')).filter(n => n.endsWith('.json')) : [];
        if (!f) continue;
        visto = JSON.parse(readFileSync(join(cola, 'entrada', f), 'utf8'));
        rmSync(join(cola, 'entrada', f));
        mkdirSync(join(cola, 'salida'), {recursive: true});
        writeFileSync(join(cola, 'salida', `${visto.id}.json`), JSON.stringify({ok: true, salida: 'hola', error: null, ms: 3}));
      }
    })();
    const r = await runVivo(uproject, join(dir, 'mover.py'), {runId: 'r1', texto: 'x'.repeat(300)});
    await consumidor;
    assert.deepEqual(r, {ok: true, salida: 'hola', error: null, ms: 3, arranque: null});
    assert.equal(visto.env.NOMOS_PASO_RUN, 'r1');
    assert.equal(visto.env.NOMOS_PASO_TEXTO.length, MAX_TEXTO);
    assert.equal(visto.script, join(dir, 'mover.py').replace(/\\/g, '/'));
  } finally { removeDir(dir); }
});

test('lupa 1: el editor se cierra a mitad del paso → editor_cerrado en menos de 5 s', async () => {
  const {dir, uproject, cola} = juegoVivo();
  try {
    const hijo = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 600)']);
    await once(hijo, 'spawn');
    late(cola, hijo.pid);
    const t0 = Date.now();
    await assert.rejects(encolar(cola, {script: 'x'}, 60_000), /editor_cerrado/);
    assert.ok(Date.now() - t0 < 5000);
    assert.deepEqual(readdirSync(join(cola, 'entrada')), [], 'no deja el trabajo para el siguiente editor');
  } finally { removeDir(dir); }
});

test('--vivo sin --texto: error de uso que nombra --texto', async () => {
  await assert.rejects(ueCli(['ue', 'py', 'mover.py', '--vivo']), /--texto/);
  await assert.rejects(ueCli(['ue', 'test', 'Nomos', '--vivo', '--texto', 'x']), /--vivo/);
});

test('nomos_caliente.py en modo persona: abre y cierra el paso (también si falla) y nunca cierra el editor', t => {
  if (spawnSync('python', ['--version']).status !== 0) return t.skip('sin python');
  const dir = mkdtempSync(join(tmpdir(), 'nomos-persona-'));
  try {
    mkdirSync(join(dir, 'stub'));
    // un `unreal` de mentira: guarda el tick y anota las llamadas
    writeFileSync(join(dir, 'stub', 'unreal.py'), [
      'llamadas = []',
      'def register_slate_post_tick_callback(fn):', '    global tick; tick = fn; return 1',
      'def unregister_slate_post_tick_callback(h): llamadas.append("unregister")',
      'def log_error(m): llamadas.append("error")',
      'class SystemLibrary:', '    @staticmethod', '    def quit_editor(): llamadas.append("quit")',
      'class NomosPasoLibrary:', '    @staticmethod', '    def begin_paso(run, texto): llamadas.append(("begin", run, texto))',
      '    @staticmethod', '    def end_paso(): llamadas.append("end")'].join('\n'));
    writeFileSync(join(dir, 'bien.py'), 'print("hecho")');
    writeFileSync(join(dir, 'mal.py'), 'raise ValueError("roto")');
    const cola = join(dir, 'cola').replace(/\\/g, '/'), script = join(import.meta.dirname, '..', 'service', 'unreal', 'nomos_caliente.py').replace(/\\/g, '/');
    const job = (id: string, extra: object) => `json.dump(dict(id="${id}", **json.loads('${JSON.stringify(extra)}')), open("${cola}/entrada/${id}.json", "w"))`;
    const prueba = [
      'import json, os, sys, time', 'import unreal',
      `exec(open("${script}", encoding="utf-8").read())`,
      job('a', {script: join(dir, 'bien.py').replace(/\\/g, '/'), env: {NOMOS_PASO_RUN: 'r1', NOMOS_PASO_TEXTO: 'mueve'}}),
      job('b', {script: join(dir, 'mal.py').replace(/\\/g, '/'), env: {NOMOS_PASO_RUN: 'r1', NOMOS_PASO_TEXTO: 'rompe'}}),
      job('c', {salir: true}),
      'unreal.tick(0)', 'estado["ultimo"] = time.time() - 10_000', 'unreal.tick(0)',
      'print(json.dumps([list(x) if isinstance(x, tuple) else x for x in unreal.llamadas]))',
      `print(json.dumps([json.load(open("${cola}/salida/" + i + ".json"))["ok"] for i in "abc"]))`].join('\n');
    writeFileSync(join(dir, 'prueba.py'), prueba);
    const r = spawnSync('python', [join(dir, 'prueba.py')], {encoding: 'utf8',
      env: {...process.env, PYTHONPATH: join(dir, 'stub'), NOMOS_CALIENTE: cola, NOMOS_CALIENTE_PERSONA: '1', NOMOS_CALIENTE_INACTIVO: '1'}});
    assert.equal(r.status, 0, r.stderr);
    const [llamadas, oks] = r.stdout.trim().split(/\r?\n/).map(l => JSON.parse(l));
    assert.deepEqual(llamadas, [['begin', 'r1', 'mueve'], 'end', ['begin', 'r1', 'rompe'], 'end']);
    assert.deepEqual(oks, [true, false, true]);
  } finally { removeDir(dir); }
});

test('puertoLibre salta un puerto ocupado y devuelve el siguiente libre', async () => {
  const { createServer } = await import('node:net');
  const { puertoLibre } = await import('../service/src/puerto.ts');
  const ocupado = createServer();
  await new Promise<void>(r => ocupado.listen(0, '127.0.0.1', () => r()));
  const p = (ocupado.address() as { port: number }).port;
  try {
    const elegido = await puertoLibre(p);
    assert.ok(elegido > p && elegido < p + 20);
  } finally { await new Promise(r => ocupado.close(r)); }
});
