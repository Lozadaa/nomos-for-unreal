import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { openDb } from '../../service/src/db.ts';
import { createServer } from '../../service/src/server.ts';
import { setLimits } from '../../service/src/repo/budget.ts';
import { cargar, guardar, tarjeta } from '../../service/src/talleres/modelo.ts';

/** Servicio en este proceso (sin runner: las órdenes quedan en la cola) con su service.json para la CLI. */
async function servicio() {
  const juego = mkdtempSync(join(tmpdir(), 'nomos-talleres-')), dataDir = join(juego, '.nomos');
  mkdirSync(dataDir);
  const db = openDb(join(dataDir, 'nomos.db')), server = createServer(db, 'secret', 'service/web', dataDir);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as {port: number}).port, base = `http://127.0.0.1:${port}`;
  writeFileSync(join(dataDir, 'service.json'), JSON.stringify({pid: process.pid, port, token: 'secret', startedAt: new Date().toISOString()}));
  const pedir = async (path: string, data?: unknown) => {
    const r = await fetch(base + path, {method: data === undefined ? 'GET' : 'POST', headers: {Authorization: 'Bearer secret'}, body: data === undefined ? undefined : JSON.stringify(data)});
    return {status: r.status, json: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()};
  };
  return {db, dataDir, pedir, close: async () => { await new Promise<void>(r => server.close(() => r())); db.close(); }};
}

test('rutas de talleres: crear, ver, ejecutar con coste, decidir, rehacer, pendientes, coste y archivos', async () => {
  const s = await servicio();
  try {
    setLimits(s.db, 'workspace', 'default', {meshyCredits: 100});
    assert.equal((await s.pedir('/talleres', {plantilla: 'otra', titulo: 'x'})).status, 400);
    assert.equal((await s.pedir('/talleres', {plantilla: '3d', titulo: 'x', taskId: 'no-existe'})).status, 404);
    const creado = await s.pedir('/talleres', {plantilla: '3d', titulo: 'Guantelete', conHuesos: false});
    assert.equal(creado.status, 201);
    const id = creado.json.id;
    assert.deepEqual((await s.pedir('/talleres')).json.map((t: {titulo: string}) => t.titulo), ['Guantelete']);

    const ejecutar = await s.pedir(`/talleres/${id}/tarjetas/encargo/ejecutar`, {});
    assert.equal(ejecutar.status, 202);
    assert.deepEqual([ejecutar.json.coste, ejecutar.json.quedan], [0, 100]);
    assert.ok(s.db.prepare("select 1 from commands where type='taller.ejecutar' and id=?").get(ejecutar.json.commandId));
    assert.equal((await s.pedir(`/talleres/${id}/tarjetas/encargo/decidir`, {accion: 'aprobar'})).status, 409, 'aún no hay nada que aprobar');

    // simula el resultado de las tarjetas (las ejecuta el runner, que aquí no corre)
    const hecha = (tarjetaId: string, artefactos: string[], creditos: number, extra = {}) => {
      const c = tarjeta(cargar(s.db, id), tarjetaId);
      guardar(s.db, id, {...c, ...extra, estado: 'espera decisión', versiones: [...c.versiones, {n: c.versiones.length + 1, artefactos, creditos, creada: 'hoy'}]});
    };
    hecha('encargo', [], 0, {parametros: {prompt: 'guantelete de hierro'}});
    assert.equal((await s.pedir(`/talleres/${id}/tarjetas/encargo/decidir`, {accion: 'aprobar'})).status, 200);
    const coste = await s.pedir(`/talleres/${id}/coste`);
    assert.deepEqual([coste.json.gastado, coste.json.estimadoPorTarjeta.imagen, coste.json.quedan], [0, 12, 100], 'cuatro imágenes a 3 créditos');
    const conImagen = await s.pedir(`/talleres/${id}/tarjetas/imagen/ejecutar`, {});
    assert.equal(conImagen.json.coste, 12, 'dice cuánto cuesta antes de ejecutar');

    const archivo = `talleres/${id}/imagen/v1/0-imagen.png`;
    mkdirSync(join(s.dataDir, 'artifacts', 'talleres', id, 'imagen', 'v1'), {recursive: true});
    writeFileSync(join(s.dataDir, 'artifacts', archivo), 'png');
    s.db.prepare("update taller_tarjetas set estado='pendiente' where taller_id=? and id='imagen'").run(id);
    hecha('imagen', [archivo], 12);
    const visto = await s.pedir(`/talleres/${id}`);
    const v = visto.json.tarjetas.find((c: {id: string}) => c.id === 'imagen').versiones[0];
    assert.deepEqual(v.urls, [`/talleres/archivos/talleres/${id}/imagen/v1/0-imagen.png`]);
    assert.equal((await s.pedir(v.urls[0])).json, 'png');
    assert.equal((await s.pedir('/talleres/archivos/..%2F..%2Fnomos.db')).status, 400);

    const pendientes = (await s.pedir('/talleres/pendientes')).json;
    assert.deepEqual(pendientes.map((p: {tallerId: string; tarjeta: {id: string}}) => [p.tallerId, p.tarjeta.id]), [[id, 'imagen']]);
    assert.equal((await s.pedir(`/talleres/${id}/coste`)).json.gastado, 12);

    const ajustada = await s.pedir(`/talleres/${id}/tarjetas/imagen/decidir`, {accion: 'ajustar', nota: 'sin pinchos', version: 1});
    assert.equal(ajustada.json.tarjetas.find((c: {id: string}) => c.id === 'imagen').estado, 'pendiente');
    assert.equal((await s.pedir(`/talleres/${id}/tarjetas/imagen/decidir`, {accion: 'aprobar', version: 'uno'})).status, 400);
    const rehecha = await s.pedir(`/talleres/${id}/tarjetas/encargo/rehacer`, {});
    assert.equal(rehecha.json.tarjetas[0].estado, 'pendiente');
    assert.equal((await s.pedir('/talleres/no-existe')).status, 404);
  } finally { await s.close(); }
});

test('nomos taller por la CLI de extremo a extremo: crear y pendientes', async () => {
  const s = await servicio(), cli = join(import.meta.dirname, '..', '..', 'service', 'src', 'cli.ts');
  const run = async (...args: string[]) => JSON.parse((await promisify(execFile)(process.execPath, [cli, 'taller', ...args, '--data', s.dataDir], {encoding: 'utf8'})).stdout);
  try {
    const t = await run('crear', 'Esqueleto', 'arquero', '--huesos', '--decide', 'director');
    assert.deepEqual([t.titulo, t.decide, t.tarjetas.find((c: {id: string}) => c.id === 'huesos').estado], ['Esqueleto arquero', 'director', 'pendiente']);
    assert.deepEqual(await run('pendientes'), []);
    const c = tarjeta(cargar(s.db, t.id), 'encargo');
    guardar(s.db, t.id, {...c, estado: 'espera decisión', versiones: [{n: 1, artefactos: [], creditos: 0, creada: 'hoy'}]});
    assert.deepEqual((await run('pendientes')).map((p: {taller: string}) => p.taller), ['Esqueleto arquero']);
    const decidido = await run('decidir', t.id, 'encargo', 'ajustar', '--nota', 'más hueso', '--parametros', '{"prompt":"esqueleto"}');
    assert.deepEqual(decidido.tarjetas[0].parametros, {prompt: 'esqueleto', nota: 'más hueso'});
    await assert.rejects(run('decidir', t.id), /Uso: nomos taller/);
    // --titulo y --title (sinónimo); sin argumentos o con una opción mala, el uso en español con un ejemplo
    assert.equal((await run('crear', '--plantilla', '3d', '--titulo', 'Espada de brasas')).titulo, 'Espada de brasas');
    assert.equal((await run('crear', '--plantilla', 'ui', '--title', 'Menú de pausa')).titulo, 'Menú de pausa');
    await assert.rejects(run(), /Uso: nomos taller[\s\S]*Ejemplo: nomos taller crear --plantilla 3d --titulo/);
    await assert.rejects(run('crear', '--nombre', 'X'), (e: {stderr: string}) => /No conozco la opción --nombre\.\r?\nUso: nomos taller/.test(e.stderr) && !/Unknown option/.test(e.stderr));
  } finally { await s.close(); }
});
