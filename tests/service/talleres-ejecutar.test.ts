import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../service/src/db.ts';
import { claim, complete, defer } from '../../service/src/commands.ts';
import { setLimits, budgetSummary } from '../../service/src/repo/budget.ts';
import { assetPrepare } from '../../service/src/handlers/asset-prepare.ts';
import { addArtifact } from '../../service/src/repo/artifacts.ts';
import type { WorkerContext } from '../../service/src/runner.ts';
import { cargar, crear, decidir, rehacer, tarjeta } from '../../service/src/talleres/modelo.ts';
import { costeTaller, createTallerHandlers, encolar, type TallerDeps } from '../../service/src/talleres/ejecutar.ts';
import type { Operacion, Proveedor, Trabajo } from '../../service/src/talleres/proveedor.ts';

/** Proveedor falso: cada trabajo acaba al primer sondeo salvo que se diga otra cosa. Nunca toca la red. */
function falso(o: {saldo?: number; fallaLanzarEn?: number; consultaFalla?: () => boolean} = {}) {
  const lanzados: {op: Operacion; params: Record<string, unknown>; id: string}[] = [];
  let n = 0;
  const p: Proveedor = {
    id: 'falso', nombre: 'Falso', sabe: ['texto-a-imagen', 'imagen-a-imagen', 'imagen-a-3d', 'imagenes-a-3d', 'retexturizar', 'remallar', 'redimensionar', 'huesos', 'animacion'],
    coste: op => op === 'texto-a-imagen' || op === 'imagen-a-imagen' ? 3 : op.endsWith('3d') ? 30 : 5,
    async lanzar(op, params) {
      if (++n === o.fallaLanzarEn) throw new Error('Meshy no contesta');
      const id = `t${n}`; lanzados.push({op, params, id}); return {id};
    },
    async consultar(op, id): Promise<Trabajo> {
      if (o.consultaFalla?.()) throw new Error('fetch failed');
      const archivos: Trabajo['archivos'] = op.includes('imagen') && !op.endsWith('3d') ? [{tipo: 'imagen', url: `https://f/${id}.png`}]
        : [{tipo: 'glb', url: `https://f/${id}.glb`}, ...(op.endsWith('3d') ? [{tipo: 'textura' as const, url: `https://f/${id}-bc.png#base_color`}] : [])];
      return {id, estado: 'hecho', avance: 100, archivos, creditos: null};
    },
    saldo: async () => o.saldo ?? 1000,
  };
  return {p, lanzados};
}

function entorno(proveedor: Proveedor, extra: Partial<TallerDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'nomos-taller-')), dataDir = join(dir, '.nomos');
  writeFileSync(join(dir, 'Juego.uproject'), '{}');
  const db = openDb(':memory:');
  setLimits(db, 'workspace', 'default', {meshyCredits: 500});
  const ctx = {db, dataDir, projectDir: dir} as WorkerContext;
  const blender: string[][] = [];
  const handlers = {...createTallerHandlers({proveedores: [proveedor], config: {talleres: {poses: ['brazos arriba', 'agachado']}},
    descargar: async (url, archivo) => writeFileSync(archivo, url),
    correrBlender: async (_bin, args) => { blender.push(args); writeFileSync(JSON.parse(args.at(-1)!).salida, 'glb ajustado'); }, ...extra}),
    'asset.prepare': assetPrepare};
  /** Procesa la cola hasta vaciarla o hasta una orden que espera (devuelve su motivo). */
  async function procesar(): Promise<string | undefined> {
    for (let i = 0; i < 50; i++) {
      const c = claim(db, 'prueba');
      if (!c) return;
      const r = await (handlers as any)[c.type](c, ctx) as any;
      if (r?.deferred) { defer(db, c.id, r.reason, 0); return r.reason; }
      complete(db, c.id, r ?? undefined);
    }
  }
  const correr = async (tallerId: string, tarjetaId: string) => { encolar(db, tallerId, tarjetaId); return procesar(); };
  const contestar = (texto: string) => db.prepare("update messages set reply_text=?, replied_at=? where origin='taller' and reply_text is null").run(texto, new Date().toISOString());
  return {db, ctx, dataDir, dir, procesar, correr, contestar, blender};
}

test('objeto sin huesos: de encargo a aprobar decidiendo en cada paso, con créditos por versión', async () => {
  const {p, lanzados} = falso(), e = entorno(p);
  let t = crear(e.db, {plantilla: '3d', titulo: 'Espada de brasas'});
  assert.match(await e.correr(t.id, 'encargo') ?? '', /director/);
  const pedido = e.db.prepare("select text from messages where origin='taller'").get()!.text as string;
  assert.match(pedido, /Espada de brasas.*docs\/direccion\.md y docs\/gdd\.md/);
  e.contestar('espada corta de hoja ennegrecida con brasas, anime oscuro');
  await e.procesar();
  t = cargar(e.db, t.id);
  assert.equal(tarjeta(t, 'encargo').estado, 'espera decisión');
  assert.equal(tarjeta(t, 'encargo').parametros.prompt, 'espada corta de hoja ennegrecida con brasas, anime oscuro');
  decidir(e.db, t.id, 'encargo', {accion: 'aprobar'});

  await e.correr(t.id, 'imagen');
  t = cargar(e.db, t.id);
  const imagen = tarjeta(t, 'imagen');
  assert.equal(imagen.estado, 'espera decisión');
  assert.deepEqual(lanzados.map(l => l.op), Array(4).fill('texto-a-imagen'));
  assert.equal(imagen.versiones[0].artefactos.length, 4);
  assert.equal(imagen.versiones[0].creditos, 12);
  assert.ok(existsSync(join(e.dataDir, 'artifacts', imagen.versiones[0].artefactos[2])));
  decidir(e.db, t.id, 'imagen', {accion: 'aprobar', parametros: {archivo: 2}});
  decidir(e.db, t.id, 'vistas', {accion: 'aprobar'});   // sin vistas

  await e.correr(t.id, 'modelo');
  assert.deepEqual([lanzados[4].op, lanzados[4].params.origen], ['imagen-a-3d', 't3'], 'usa el trabajo remoto de la imagen elegida');
  t = cargar(e.db, t.id);
  assert.deepEqual(tarjeta(t, 'modelo').versiones[0].artefactos.map(a => a.split('/').at(-1)), ['0-glb.glb', '0-base_color.png']);
  decidir(e.db, t.id, 'modelo', {accion: 'aprobar'});

  decidir(e.db, t.id, 'ajustes', {accion: 'ajustar', parametros: {operacion: 'blender', script: 'escalar', numeros: {factor: 0.5}}});
  await e.correr(t.id, 'ajustes');
  const args = JSON.parse(e.blender[0].at(-1)!);
  assert.deepEqual([args.script, args.numeros.factor, args.entrada.endsWith('0-glb.glb')], ['escalar', 0.5, true]);
  assert.ok(e.blender[0].includes('--background'));
  t = cargar(e.db, t.id);
  assert.equal(tarjeta(t, 'ajustes').versiones[0].creditos, 0);
  decidir(e.db, t.id, 'ajustes', {accion: 'aprobar'});

  // en el juego: importación por la orden que ya existe; la versión llega con las capturas de esa tarea
  assert.match(await e.correr(t.id, 'en-el-juego') ?? '', /Importando/);
  const tarea = e.db.prepare("select id from tasks where area='assets'").get()!.id as string;
  const captura = join(e.dataDir, 'artifacts', 'captura.png'); writeFileSync(captura, 'png');
  addArtifact(e.db, {taskId: tarea, kind: 'screenshot', path: captura}, e.dataDir);
  e.db.prepare("update tasks set state='done' where id=?").run(tarea);
  await e.procesar();
  t = cargar(e.db, t.id);
  const juego = tarjeta(t, 'en-el-juego').versiones[0];
  assert.match(juego.artefactos[0], /ajustes\/v1\/modelo\.glb$/);
  assert.equal(juego.artefactos.length, 2);
  decidir(e.db, t.id, 'en-el-juego', {accion: 'aprobar'});

  await e.correr(t.id, 'aprobar');
  assert.ok(e.db.prepare("select 1 from messages where text like '%docs/loot.md%'").get(), 'deja dicho que falta su fila de botín');
  t = decidir(e.db, t.id, 'aprobar', {accion: 'aprobar'});
  const coste = costeTaller(t);
  assert.equal(coste.gastado, 12 + 30);
  assert.equal(budgetSummary(e.db, 'workspace', 'default').spent.meshyCredits, coste.gastado, 'la suma del taller coincide con el gasto');
  const eventos = e.db.prepare("select payload from events where type='taller.espera'").all().map(r => JSON.parse(r.payload as string));
  assert.ok(eventos.some(ev => ev.tarjetaId === 'imagen' && /\.png$/.test(ev.miniatura)));
});

test('personaje con huesos: huesos, poses de prueba y animación; con decide director, el aviso pide abrir la imagen', async () => {
  const {p, lanzados} = falso(), e = entorno(p);
  let t = crear(e.db, {plantilla: '3d', titulo: 'Esqueleto', conHuesos: true, decide: 'director'});
  decidir(e.db, t.id, 'encargo', {accion: 'ajustar', parametros: {prompt: 'esqueleto con capa'}});
  await e.correr(t.id, 'encargo');   // con prompt ya escrito no pregunta al director
  decidir(e.db, t.id, 'encargo', {accion: 'aprobar'});
  decidir(e.db, t.id, 'imagen', {accion: 'ajustar', parametros: {cantidad: 1}});
  await e.correr(t.id, 'imagen');
  assert.ok(e.db.prepare("select 1 from messages where text like '%Abre antes la imagen%.png%'").get());
  decidir(e.db, t.id, 'imagen', {accion: 'aprobar'});
  decidir(e.db, t.id, 'vistas', {accion: 'aprobar'});
  await e.correr(t.id, 'modelo'); decidir(e.db, t.id, 'modelo', {accion: 'aprobar'});
  decidir(e.db, t.id, 'ajustes', {accion: 'aprobar'});
  await e.correr(t.id, 'huesos');
  assert.deepEqual([lanzados.at(-1)!.op, lanzados.at(-1)!.params.origen], ['huesos', 't2']);
  decidir(e.db, t.id, 'huesos', {accion: 'aprobar'});
  await e.correr(t.id, 'poses');
  t = cargar(e.db, t.id);
  assert.deepEqual(tarjeta(t, 'poses').parametros.poses, ['brazos arriba', 'agachado']);
  assert.equal(tarjeta(t, 'poses').estado, 'espera decisión');
  decidir(e.db, t.id, 'poses', {accion: 'aprobar'});
  await e.correr(t.id, 'animacion');
  assert.match(tarjeta(cargar(e.db, t.id), 'animacion').error ?? '', /al menos una animación/);
  decidir(e.db, t.id, 'animacion', {accion: 'ajustar', parametros: {acciones: [1, 4]}});
  await e.correr(t.id, 'animacion');
  assert.deepEqual(lanzados.at(-1)!.params, {acciones: [1, 4], origen: 't3'});
  assert.equal(tarjeta(cargar(e.db, t.id), 'animacion').estado, 'espera decisión');
});

test('ajustar la imagen marca el modelo por rehacer y no lo regenera', async () => {
  const {p, lanzados} = falso(), e = entorno(p);
  const t = crear(e.db, {plantilla: '3d', titulo: 'Cofre'});
  decidir(e.db, t.id, 'encargo', {accion: 'ajustar', parametros: {prompt: 'cofre'}});
  await e.correr(t.id, 'encargo'); decidir(e.db, t.id, 'encargo', {accion: 'aprobar'});
  await e.correr(t.id, 'imagen'); decidir(e.db, t.id, 'imagen', {accion: 'aprobar'});
  decidir(e.db, t.id, 'vistas', {accion: 'aprobar'});
  await e.correr(t.id, 'modelo'); decidir(e.db, t.id, 'modelo', {accion: 'aprobar'});
  decidir(e.db, t.id, 'imagen', {accion: 'ajustar', nota: 'sin cerradura'});
  await e.correr(t.id, 'imagen');
  const antes = lanzados.length;
  await e.procesar();
  const ahora = cargar(e.db, t.id);
  assert.equal(tarjeta(ahora, 'modelo').estado, 'por rehacer');
  assert.equal(tarjeta(ahora, 'modelo').versiones.length, 1);
  assert.deepEqual([lanzados.at(-1)!.op, lanzados.at(-1)!.params.prompt, lanzados.at(-1)!.params.origen], ['imagen-a-imagen', 'sin cerradura', 't1']);
  assert.equal(lanzados.length, antes, 'nada se ejecuta solo');
  assert.equal(tarjeta(ahora, 'imagen').versiones[1].nota, 'sin cerradura');
});

test('coste mayor que el saldo o que el presupuesto: falla con cuánto cuesta y cuánto queda, sin lanzar nada', async () => {
  const {p, lanzados} = falso({saldo: 5}), e = entorno(p);
  const t = crear(e.db, {plantilla: '3d', titulo: 'Anillo'});
  decidir(e.db, t.id, 'encargo', {accion: 'ajustar', parametros: {prompt: 'anillo'}});
  await e.correr(t.id, 'encargo'); decidir(e.db, t.id, 'encargo', {accion: 'aprobar'});
  await e.correr(t.id, 'imagen');
  const c = tarjeta(cargar(e.db, t.id), 'imagen');
  assert.deepEqual([c.estado, c.error], ['falló', 'Cuesta 12 créditos y quedan 5']);
  assert.equal(lanzados.length, 0);
  const otro = falso({saldo: 1000}), e2 = entorno(otro.p);
  setLimits(e2.db, 'workspace', 'default', {meshyCredits: 3});
  const t2 = crear(e2.db, {plantilla: '3d', titulo: 'Anillo'});
  decidir(e2.db, t2.id, 'encargo', {accion: 'ajustar', parametros: {prompt: 'anillo'}});
  await e2.correr(t2.id, 'encargo'); decidir(e2.db, t2.id, 'encargo', {accion: 'aprobar'});
  await e2.correr(t2.id, 'imagen');
  assert.equal(tarjeta(cargar(e2.db, t2.id), 'imagen').error, 'Cuesta 12 créditos y quedan 3');
});

test('proveedor que falla a mitad: el reintento reutiliza lo ya lanzado y no paga dos veces', async () => {
  let caido = false;
  const {p, lanzados} = falso({fallaLanzarEn: 3, consultaFalla: () => caido}), e = entorno(p);
  const t = crear(e.db, {plantilla: '3d', titulo: 'Yelmo'});
  decidir(e.db, t.id, 'encargo', {accion: 'ajustar', parametros: {prompt: 'yelmo'}});
  await e.correr(t.id, 'encargo'); decidir(e.db, t.id, 'encargo', {accion: 'aprobar'});
  await e.correr(t.id, 'imagen');
  let c = tarjeta(cargar(e.db, t.id), 'imagen');
  assert.deepEqual([c.estado, c.error, c.trabajo?.trabajos.map(x => x.id)], ['falló', 'Meshy no contesta', ['t1', 't2']]);
  assert.equal(budgetSummary(e.db, 'workspace', 'default').spent.meshyCredits, 6, 'solo lo lanzado');
  caido = true;
  await e.correr(t.id, 'imagen');
  c = tarjeta(cargar(e.db, t.id), 'imagen');
  assert.match(c.error ?? '', /Falso no responde: fetch failed/);
  assert.deepEqual(lanzados.map(l => l.id), ['t1', 't2', 't4', 't5'], 'lanzó solo los dos que faltaban');
  caido = false;
  await e.correr(t.id, 'imagen');
  c = tarjeta(cargar(e.db, t.id), 'imagen');
  assert.equal(c.estado, 'espera decisión');
  assert.equal(lanzados.length, 4, 'el reintento tras un sondeo caído no relanza nada');
  assert.deepEqual(c.versiones[0].remotos, ['t1', 't2', 't4', 't5']);
  assert.equal(c.versiones[0].creditos, 12);
  assert.equal(budgetSummary(e.db, 'workspace', 'default').spent.meshyCredits, 12);
});

test('dos talleres a la vez no se estorban y una tarjeta en espera no bloquea a otro taller', async () => {
  const {p} = falso(), e = entorno(p);
  const a = crear(e.db, {plantilla: '3d', titulo: 'Arco'}), b = crear(e.db, {plantilla: '3d', titulo: 'Hacha'});
  for (const t of [a, b]) decidir(e.db, t.id, 'encargo', {accion: 'ajustar', parametros: {prompt: t.titulo}});
  encolar(e.db, a.id, 'encargo'); encolar(e.db, b.id, 'encargo');
  await e.procesar();
  decidir(e.db, a.id, 'encargo', {accion: 'aprobar'});
  encolar(e.db, a.id, 'imagen');
  await e.procesar();
  assert.equal(tarjeta(cargar(e.db, b.id), 'encargo').estado, 'espera decisión');
  assert.equal(tarjeta(cargar(e.db, a.id), 'imagen').estado, 'espera decisión');
  assert.equal(tarjeta(cargar(e.db, b.id), 'imagen').estado, 'pendiente');
  decidir(e.db, b.id, 'encargo', {accion: 'aprobar'});
  await e.correr(b.id, 'imagen');
  const va = tarjeta(cargar(e.db, a.id), 'imagen').versiones[0], vb = tarjeta(cargar(e.db, b.id), 'imagen').versiones[0];
  assert.equal(readFileSync(join(e.dataDir, 'artifacts', va.artefactos[0]), 'utf8'), 'https://f/t1.png');
  assert.ok(vb.artefactos.every(x => x.includes(b.id)) && va.artefactos.every(x => x.includes(a.id)));
  assert.throws(() => encolar(e.db, a.id, 'imagen'), /tarjeta_no_ejecutable/);
  rehacer(e.db, a.id, 'imagen');
  assert.equal(encolar(e.db, a.id, 'imagen').id, encolar(e.db, a.id, 'imagen').id, 'dos clics, una orden');
});
