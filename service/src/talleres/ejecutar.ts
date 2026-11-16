import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Handler, WorkerContext } from '../runner.ts';
import type { Artifact, Budget, Task } from '../model.ts';
import { enqueue } from '../commands.ts';
import { readConfig } from '../config.ts';
import { budgetSummary, ensureBudget } from '../repo/budget.ts';
import { filtered, insert, read } from '../repo/rows.ts';
import { addArtifact } from '../repo/artifacts.ts';
import { upsertEntry } from '../repo/catalog.ts';
import { appendEvent, createMessage, getMessage } from '../store.ts';
import { budgetFor } from '../handlers/asset-meshy.ts';
import { cargar, guardar, tarjeta, versionDe, type Tanda, type Taller, type Tarjeta, type Version } from './modelo.ts';
import { crearMeshyProveedor } from './meshy.ts';
import { proveedorPara, talleresConfig, type Operacion, type Proveedor } from './proveedor.ts';
import { ejecutarBlender, type Correr } from './blender.ts';

/**
 * Ejecutar una tarjeta: `taller.ejecutar` lanza (o reutiliza) los trabajos y `taller.sondear` espera a que acaben.
 * Al terminar, la tarjeta queda en «espera decisión» con una versión nueva y sus créditos; nunca sigue sola.
 * Todo fallo deja la tarjeta en «falló» con una frase y los ids remotos ya pagados, para reintentar sin pagar dos veces.
 */
export type TallerDeps = {proveedores?: Proveedor[]; config?: unknown; correrBlender?: Correr;
  descargar?: (url: string, archivo: string) => Promise<void>; esperaMs?: number};

export const POSES = ['brazos arriba', 'agachado', 'golpe'];
const runnable = ['pendiente', 'por rehacer', 'falló'];
const texto = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim() : undefined;

/** Encola la ejecución; dos clics seguidos sobre el mismo estado dan la misma orden. */
export function encolar(db: DatabaseSync, tallerId: string, tarjetaId: string) {
  const c = tarjeta(cargar(db, tallerId), tarjetaId);
  if (!runnable.includes(c.estado)) throw new Error('tarjeta_no_ejecutable');
  return enqueue(db, 'taller.ejecutar', {tallerId, tarjetaId}, `taller:${tallerId}:${tarjetaId}:${c.actualizada}`);
}

const configDe = (deps: TallerDeps, ctx: WorkerContext) => { if (deps.config !== undefined) return deps.config; try { return readConfig(ctx.dataDir); } catch { return {}; } };
const raiz = (ctx: WorkerContext) => join(ctx.dataDir, 'artifacts');
const absoluto = (ctx: WorkerContext, ruta: string) => join(raiz(ctx), ruta);

function falla(db: DatabaseSync, t: Taller, c: Tarjeta, error: string) {
  guardar(db, t.id, {...c, estado: 'falló', error});
  appendEvent(db, 'taller.fallo', null, {tallerId: t.id, tarjetaId: c.id, error});
  return {estado: 'falló', error};
}

/** Presupuesto: el de la tarea del taller, o el del workspace (sin ninguno, 0 créditos, como Meshy). */
function presupuesto(db: DatabaseSync, t: Taller): Budget {
  if (t.taskId) return budgetFor(db, t.taskId);
  return filtered<Budget>(db, 'budgets', {scope: 'workspace'})[0] ?? ensureBudget(db, 'workspace', 'default', {meshyCredits: 0});
}

/** Versión que cuenta de una tarjeta ya hecha: la elegida si está aprobada, si no ninguna. */
const aprobada = (t: Taller, id: string): Version | undefined => { const c = tarjeta(t, id); return c.estado === 'aprobada' ? versionDe(c) : undefined; };

/** La imagen elegida: archivo `parametros.archivo` de la versión elegida de «imagen», con su trabajo remoto. */
function imagenElegida(t: Taller) {
  const c = tarjeta(t, 'imagen'), v = versionDe(c)!, i = Number(c.parametros.archivo ?? 0);
  return {archivo: v.artefactos[i] ?? v.artefactos[0], origen: v.remotos?.[i]};
}

/** El modelo sobre el que se trabaja: la última versión de `propia` (retoques encadenados) o la aprobada del primero de `orden`. */
function modeloDe(t: Taller, orden: string[], propia?: string) {
  for (const id of propia ? [propia, ...orden] : orden) {
    const v = id === propia ? tarjeta(t, id).versiones.at(-1) : aprobada(t, id);
    const i = v?.artefactos.findIndex(a => /\.(glb|fbx)$/i.test(a)) ?? -1;
    if (v && i >= 0) return {archivo: v.artefactos[i], origen: v.remotos?.[0]};
  }
  throw new Error('Falta un modelo aprobado');
}

type Plan = {tipo: 'remoto'; op: Operacion; lanzamientos: Record<string, unknown>[]}
  | {tipo: 'local'; hacer: (dir: string) => Promise<{artefactos: string[]; parametros?: Record<string, unknown>}>}
  | {tipo: 'director'; texto: string} | {tipo: 'importar'};

function planear(ctx: WorkerContext, deps: TallerDeps, t: Taller, c: Tarjeta, config: unknown): Plan {
  const p = c.parametros, nota = texto(p.nota), prompt = texto(tarjeta(t, 'encargo').parametros.prompt);
  const abs = (r: string) => absoluto(ctx, r);
  switch (c.tipo) {
    case 'encargo':
      if (prompt && !nota) return {tipo: 'local', hacer: async () => ({artefactos: []})};
      return {tipo: 'director', texto: [`Taller ${t.plantilla === 'ui' ? 'de UI' : '3D'} «${t.titulo}» (${t.id}), tarjeta Encargo: propón el ${t.plantilla === 'ui' ? 'encargo de la pantalla' : 'prompt base para su imagen'}`,
        `a partir de su título, docs/direccion.md y docs/gdd.md del juego${t.plantilla === 'ui' ? ', docs/ui-direction.md y docs/concepto/' : ''}.`,
        ...(prompt ? [`Prompt actual: «${prompt}».`] : []), ...(nota ? [`Lo que pide la persona: «${nota}».`] : []),
        'Contesta a este mensaje solo con el texto propuesto (nomos reply <id> "…").'].join(' ')};
    case 'imagen': {
      if (!prompt) throw new Error('Falta el prompt del encargo');
      if (nota && c.versiones.length) {
        const v = c.versiones.find(x => x.n === (p.base ?? c.elegida)) ?? c.versiones.at(-1)!, i = Number(p.archivo ?? 0);
        return {tipo: 'remoto', op: 'imagen-a-imagen', lanzamientos: [{prompt: nota, modelo: p.modelo, origen: v.remotos?.[i], archivos: [abs(v.artefactos[i] ?? v.artefactos[0])]}]};
      }
      return {tipo: 'remoto', op: 'texto-a-imagen', lanzamientos: Array.from({length: Number(p.cantidad ?? 4)}, () => ({prompt, modelo: p.modelo}))};
    }
    case 'vistas': {
      const img = imagenElegida(t);
      return {tipo: 'remoto', op: 'imagen-a-imagen', lanzamientos: [{prompt: `${nota ?? prompt ?? t.titulo}. Vistas de frente, lado y espalda, fondo liso`,
        modelo: p.modelo, multivista: true, origen: img.origen, archivos: [abs(img.archivo)]}]};
    }
    case 'modelo': {
      const vistas = aprobada(t, 'vistas'), extra = {modelo: p.modelo, textura: p.textura, resolucion: p.resolucion, geometria: p.geometria};
      if (vistas?.artefactos.length) return {tipo: 'remoto', op: 'imagenes-a-3d', lanzamientos: [{...extra, origen: vistas.remotos?.[0], archivos: vistas.artefactos.map(abs)}]};
      const img = imagenElegida(t);
      return {tipo: 'remoto', op: 'imagen-a-3d', lanzamientos: [{...extra, origen: img.origen, archivos: [abs(img.archivo)]}]};
    }
    case 'ajustes': {
      const base = modeloDe(t, ['modelo'], 'ajustes'), op = texto(p.operacion);
      if (op === 'blender') return {tipo: 'local', hacer: async dir => {
        const salida = join(dir, 'modelo.glb');
        await ejecutarBlender({script: p.script, numeros: p.numeros as Record<string, unknown>, entrada: abs(base.archivo), salida: abs(salida),
          blender: talleresConfig(config).blender, correr: deps.correrBlender});
        return {artefactos: [salida]};
      }};
      if (!op || !['retexturizar', 'remallar', 'redimensionar'].includes(op)) throw new Error('Elige la operación de ajustes: retexturizar, remallar, redimensionar o blender');
      const {operacion: _, nota: __, base: ___, ...resto} = p;
      return {tipo: 'remoto', op: op as Operacion, lanzamientos: [{...resto, ...(op === 'retexturizar' ? {prompt: nota ?? p.prompt} : {}), origen: base.origen, archivos: [abs(base.archivo)]}]};
    }
    case 'huesos': {
      const base = modeloDe(t, ['ajustes', 'modelo']);
      return {tipo: 'remoto', op: 'huesos', lanzamientos: [{alto: p.alto, origen: base.origen, archivos: [abs(base.archivo)]}]};
    }
    case 'poses': {
      const poses = Array.isArray(p.poses) ? p.poses : talleresConfig(config).poses ?? POSES;
      return {tipo: 'local', hacer: async () => ({artefactos: [], parametros: {poses}})};
    }
    case 'animacion': {
      const rig = aprobada(t, 'huesos');
      if (!Array.isArray(p.acciones) || !p.acciones.length) throw new Error('Elige al menos una animación de la biblioteca (parametros.acciones)');
      return {tipo: 'remoto', op: 'animacion', lanzamientos: [{acciones: p.acciones, origen: rig?.remotos?.[0]}]};
    }
    case 'en-el-juego': return {tipo: 'importar'};
    case 'aprobar': return {tipo: 'local', hacer: async () => {
      const final = modeloDe(t, ['animacion', 'ajustes', 'modelo']);
      const objeto = tarjeta(t, 'huesos').estado === 'omitida';
      if (objeto) createMessage(ctx.db, `Taller «${t.titulo}» aprobado: falta su fila de botín en docs/loot.md (fuentes, profundidad, tema, categoría, rarezas). Sin fila, el objeto no entra.`, 'taller');
      appendEvent(ctx.db, 'taller.aprobado', null, {tallerId: t.id, modelo: final.archivo, objeto});
      return {artefactos: [final.archivo]};
    }};
    default: throw new Error(`La tarjeta «${c.titulo}» del taller de UI se hace desde el editor del panel (aún sin conectar)`);
  }
}

function sumarGasto(db: DatabaseSync, t: Taller, tanda: Tanda, cantidad: number, nota: string) {
  if (tanda.gastoId) db.prepare('update spends set amount=amount+?, updated_at=? where id=?').run(cantidad, new Date().toISOString(), tanda.gastoId);
  else tanda.gastoId = insert<{id: string}>(db, 'spends', {budgetId: presupuesto(db, t).id, runId: null, kind: 'meshyCredits', amount: cantidad, note: nota}).id;
}

/** Fin de una tarjeta: versión nueva con sus créditos, «espera decisión» y aviso (al director si decide él). */
function terminar(ctx: WorkerContext, t: Taller, c: Tarjeta, v: {artefactos: string[]; creditos: number; remotos?: string[]; parametros?: Record<string, unknown>}) {
  const n = (c.versiones.at(-1)?.n ?? 0) + 1, nota = texto(c.parametros.nota);
  const parametros = {...c.parametros, ...v.parametros};
  delete parametros.nota; delete parametros.base;
  const version: Version = {n, artefactos: v.artefactos.map(a => a.replaceAll('\\', '/')), creditos: v.creditos, creada: new Date().toISOString(), ...(nota ? {nota} : {}), ...(v.remotos?.length ? {remotos: v.remotos} : {})};
  guardar(ctx.db, t.id, {...c, estado: 'espera decisión', parametros, versiones: [...c.versiones, version], trabajo: undefined, error: undefined});
  // con tarea, cada archivo es también un artefacto suyo (Entregas lo enseña)
  if (t.taskId) for (const ruta of v.artefactos) try {
    const kind: Artifact['kind'] = /\.(glb|fbx)$/i.test(ruta) ? 'model' : /-(base_color|metallic|normal|roughness|emission)\.png$/.test(ruta) ? 'texture' : 'screenshot';
    const path = absoluto(ctx, ruta);
    addArtifact(ctx.db, {taskId: t.taskId, kind, path, previewPath: kind === 'model' ? null : path,
      provenance: {taller: t.id, tarjeta: c.id, version: n, label: `Taller · ${c.titulo} v${n}`}}, ctx.dataDir);
  } catch { /* la tarea pudo borrarse: la versión sigue en el taller */ }
  const miniatura = v.artefactos.find(a => /\.(png|jpe?g|webp)$/i.test(a)) ?? null;
  appendEvent(ctx.db, 'taller.espera', null, {tallerId: t.id, tarjetaId: c.id, titulo: `${t.titulo} · ${c.titulo}`, version: n, miniatura, decide: t.decide});
  if (t.decide === 'director')
    createMessage(ctx.db, `Taller «${t.titulo}», tarjeta «${c.titulo}» espera decisión (versión ${n}). Abre antes la imagen`
      + `${miniatura ? ` ${absoluto(ctx, miniatura)}` : ' o el modelo de la versión'} y júzgala contra docs/direccion.md, docs/gdd.md y docs/concepto/;`
      + ` luego: nomos taller decidir ${t.id} ${c.id} aprobar|ajustar|otra [--nota "…"].`, 'taller');
  return {estado: 'espera decisión', version: n};
}

async function descargar(deps: TallerDeps, url: string, archivo: string) {
  mkdirSync(dirname(archivo), {recursive: true});
  if (deps.descargar) return deps.descargar(url, archivo);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`descarga ${res.status}`);
  writeFileSync(archivo, Buffer.from(await res.arrayBuffer()));
}

const disponibles = (deps: TallerDeps, config: unknown) => deps.proveedores ?? [crearMeshyProveedor({config})];
const ext = {imagen: '.png', glb: '.glb', fbx: '.fbx', textura: '.png'} as const;

export function createTallerHandlers(deps: TallerDeps = {}): Record<string, Handler> {
  // una espera por ejecución: un reintento que reutiliza la tanda vuelve a sondear
  const esperar = (ctx: WorkerContext, t: Taller, c: Tarjeta, tanda: Tanda, desde: string) =>
    enqueue(ctx.db, 'taller.sondear', {tallerId: t.id, tarjetaId: c.id, trabajoId: tanda.id}, `taller_sondear:${tanda.id}:${desde}`,
      deps.esperaMs ? {notBefore: new Date(Date.now() + deps.esperaMs).toISOString()} : {});

  const ejecutar: Handler = async (command, ctx) => {
    const {tallerId, tarjetaId} = command.payload as {tallerId: string; tarjetaId: string};
    const t = cargar(ctx.db, tallerId), c = tarjeta(t, tarjetaId);
    if (!runnable.includes(c.estado)) return {omitida: c.estado};
    const falta = c.dependeDe.filter(d => !['aprobada', 'omitida'].includes(tarjeta(t, d).estado));
    if (falta.length) return falla(ctx.db, t, c, `Falta aprobar: ${falta.map(d => tarjeta(t, d).titulo).join(', ')}`);
    const config = configDe(deps, ctx), dir = join('talleres', t.id, c.id, `v${(c.versiones.at(-1)?.n ?? 0) + 1}`);
    try {
      const plan = planear(ctx, deps, t, c, config);
      if (plan.tipo === 'local') {
        guardar(ctx.db, t.id, {...c, estado: 'ejecutando', error: undefined});
        mkdirSync(absoluto(ctx, dir), {recursive: true});
        const hecho = await plan.hacer(dir);
        return terminar(ctx, t, c, {...hecho, creditos: 0});
      }
      if (plan.tipo === 'director') {
        const {messageId} = createMessage(ctx.db, plan.texto, 'taller');
        const tanda: Tanda = {id: randomUUID(), op: 'director', proveedor: 'director', trabajos: [{id: messageId}], coste: 0};
        guardar(ctx.db, t.id, {...c, estado: 'ejecutando', trabajo: tanda, error: undefined});
        esperar(ctx, t, c, tanda, command.id);
        return {estado: 'ejecutando', mensaje: messageId};
      }
      if (plan.tipo === 'importar') {
        const modelo = modeloDe(t, ['animacion', 'ajustes', 'modelo']);
        const archivo = absoluto(ctx, modelo.archivo);
        const entry = upsertEntry(ctx.db, {source: 'meshy', name: t.titulo.slice(0, 80), category: tarjeta(t, 'huesos').estado === 'omitida' ? 'hard surface' : 'personaje',
          description: `Del taller ${t.id}: importar con la cámara y el sombreado del juego, captura y render de icono del modelo`, state: 'downloaded',
          localPath: dirname(archivo), thumbnailPath: null, license: 'Meshy (según plan)', formats: [extname(archivo).slice(1)], tags: ['taller', t.id]});
        const orden = enqueue(ctx.db, 'asset.prepare', {entryId: entry.id}, `taller_importar:${t.id}:${c.actualizada}`);
        const tanda: Tanda = {id: randomUUID(), op: 'importar', proveedor: 'nomos', trabajos: [{id: orden.id}], coste: 0, entryId: entry.id, modelo: modelo.archivo};
        guardar(ctx.db, t.id, {...c, estado: 'ejecutando', trabajo: tanda, error: undefined});
        esperar(ctx, t, c, tanda, command.id);
        return {estado: 'ejecutando', orden: orden.id};
      }
      // remoto: se reutilizan los trabajos ya lanzados que no fallaron; solo se paga lo que falta
      const prov = proveedorPara(plan.op, config, disponibles(deps, config));
      const previa = c.trabajo?.op === plan.op && c.trabajo.proveedor === prov.id ? c.trabajo : undefined;
      const tanda: Tanda = previa ? {...previa, trabajos: previa.trabajos.filter(x => x.estado !== 'falló')}
        : {id: randomUUID(), op: plan.op, proveedor: prov.id, trabajos: [], coste: 0};
      const nuevos = plan.lanzamientos.slice(tanda.trabajos.length);
      const coste = nuevos.reduce((s, p) => s + prov.coste(plan.op, p), 0);
      if (coste > 0) {
        const saldo = await prov.saldo();
        const resta = budgetSummary(ctx.db, presupuesto(ctx.db, t).scope, presupuesto(ctx.db, t).scopeId).remaining.meshyCredits;
        const quedan = [saldo, resta].filter((x): x is number => x !== null).reduce((a, b) => Math.min(a, b), Infinity);
        if (coste > quedan) return falla(ctx.db, t, c, `Cuesta ${coste} créditos y quedan ${quedan}`);
      }
      guardar(ctx.db, t.id, {...c, estado: 'ejecutando', trabajo: tanda, error: undefined});
      for (const p of nuevos) {
        const {id} = await prov.lanzar(plan.op, p);
        const precio = prov.coste(plan.op, p);
        tanda.trabajos.push({id});
        tanda.coste += precio;
        sumarGasto(ctx.db, t, tanda, precio, `Taller ${t.titulo} · ${c.titulo}`);
        guardar(ctx.db, t.id, {...tarjeta(cargar(ctx.db, t.id), c.id), trabajo: tanda});
      }
      esperar(ctx, t, c, tanda, command.id);
      return {estado: 'ejecutando', trabajos: tanda.trabajos.map(x => x.id), coste};
    } catch (error) {
      return falla(ctx.db, t, tarjeta(cargar(ctx.db, t.id), c.id), (error as Error).message.split(/\r?\n/)[0]);
    }
  };

  const sondear: Handler = async (command, ctx) => {
    const {tallerId, tarjetaId, trabajoId} = command.payload as {tallerId: string; tarjetaId: string; trabajoId: string};
    const t = cargar(ctx.db, tallerId), c = tarjeta(t, tarjetaId), tanda = c.trabajo;
    if (c.estado !== 'ejecutando' || tanda?.id !== trabajoId) return {obsoleta: true};
    const espera = (reason: string) => ({deferred: true, reason, delayMs: deps.esperaMs ?? 10_000});
    if (tanda.op === 'director') {
      const respuesta = texto(getMessage(ctx.db, tanda.trabajos[0].id)?.replyText);
      if (!respuesta) return espera('El director aún no propone el encargo');
      return terminar(ctx, t, c, {artefactos: [], creditos: 0, parametros: {prompt: respuesta}});
    }
    if (tanda.op === 'importar') {
      const orden = ctx.db.prepare('select state, error from commands where id=?').get(tanda.trabajos[0].id);
      if (orden?.state === 'failed') return falla(ctx.db, t, c, `La importación falló: ${orden.error ?? 'sin detalle'}`);
      const ev = ctx.db.prepare("select payload from events where type='asset.prepared' and json_extract(payload,'$.entryId')=? order by seq desc limit 1").get(String(tanda.entryId));
      const taskId = ev ? String(JSON.parse(ev.payload as string).taskId) : undefined, task = taskId ? read<Task>(ctx.db, 'tasks', taskId) : undefined;
      if (!task || task.state !== 'done') return espera(task ? `Importando en la tarea «${task.title}» (${task.state})` : 'Esperando la importación');
      const capturas = filtered<Artifact>(ctx.db, 'artifacts', {taskId: task.id}).filter(a => ['screenshot', 'video'].includes(a.kind)).map(a => a.path);
      return terminar(ctx, t, c, {artefactos: [String(tanda.modelo), ...capturas], creditos: 0, parametros: {importacion: task.id}});
    }
    const config = configDe(deps, ctx), prov = disponibles(deps, config).find(p => p.id === tanda.proveedor);
    if (!prov) return falla(ctx.db, t, c, `El proveedor «${tanda.proveedor}» ya no está disponible`);
    let estados;
    try { estados = await Promise.all(tanda.trabajos.map(x => prov.consultar(tanda.op as Operacion, x.id))); }
    catch (error) { return falla(ctx.db, t, c, `${prov.nombre} no responde: ${(error as Error).message.split(/\r?\n/)[0]}`); }
    estados.forEach((e, i) => { tanda.trabajos[i] = {...tanda.trabajos[i], estado: e.estado, creditos: e.creditos}; });
    const malo = estados.find(e => e.estado === 'falló');
    if (malo) return falla(ctx.db, t, {...c, trabajo: tanda}, `${prov.nombre}: ${malo.error ?? 'el trabajo falló'}`);
    if (estados.some(e => e.estado !== 'hecho')) {
      guardar(ctx.db, t.id, {...c, trabajo: tanda});
      return espera(`${prov.nombre}: ${Math.round(estados.reduce((s, e) => s + e.avance, 0) / estados.length)} %`);
    }
    const dir = join('talleres', t.id, c.id, `v${(c.versiones.at(-1)?.n ?? 0) + 1}`), artefactos: string[] = [];
    try {
      for (const [i, e] of estados.entries()) for (const [j, a] of e.archivos.entries()) {
        const mapa = a.tipo === 'textura' ? (a.url.split('#')[1] ?? `textura${j}`) : '';
        const nombre = a.tipo === 'textura' ? `${i}-${mapa}${ext.textura}` : `${i}-${a.tipo}${j ? `-${j}` : ''}${ext[a.tipo]}`;
        await descargar(deps, a.url.replace(/#.*$/, ''), absoluto(ctx, join(dir, nombre)));
        artefactos.push(join(dir, nombre).replaceAll('\\', '/'));
      }
    } catch (error) { return falla(ctx.db, t, {...c, trabajo: tanda}, `No se pudo copiar el resultado: ${(error as Error).message}`); }
    // lo que Meshy dice que cobró; si no lo dice, lo estimado
    const creditos = tanda.trabajos.reduce((s, x) => s + (x.creditos ?? tanda.coste / tanda.trabajos.length), 0);
    if (tanda.gastoId) ctx.db.prepare('update spends set amount=?, updated_at=? where id=?').run(creditos, new Date().toISOString(), tanda.gastoId);
    return terminar(ctx, t, c, {artefactos, creditos, remotos: tanda.trabajos.map(x => x.id)});
  };

  return {'taller.ejecutar': ejecutar, 'taller.sondear': sondear};
}

/** Créditos de un taller: lo gastado (versiones) y lo estimado de lo que falta por ejecutar. */
export function costeTaller(t: Taller, estimar: (c: Tarjeta) => number = () => 0) {
  const gastado = t.tarjetas.reduce((s, c) => s + c.versiones.reduce((a, v) => a + v.creditos, 0), 0);
  const pendientes = t.tarjetas.filter(c => runnable.includes(c.estado));
  return {gastado, estimado: pendientes.reduce((s, c) => s + estimar(c), 0), porTarjeta: Object.fromEntries(t.tarjetas.map(c => [c.id, c.versiones.reduce((a, v) => a + v.creditos, 0)]))};
}

/** Créditos que costaría ejecutar ahora la tarjeta, sin llamar a nadie (0 si no paga o si aún no se puede planear). */
export function estimar(db: DatabaseSync, dataDir: string, t: Taller, c: Tarjeta, config: unknown, proveedores?: Proveedor[]): number {
  if (!runnable.includes(c.estado)) return 0;
  try {
    const plan = planear({db, dataDir} as WorkerContext, {}, t, c, config);
    if (plan.tipo !== 'remoto') return 0;
    const prov = proveedorPara(plan.op, config, proveedores ?? [crearMeshyProveedor({config})]);
    const hechos = c.trabajo?.op === plan.op ? c.trabajo.trabajos.filter(x => x.estado !== 'falló').length : 0;
    return plan.lanzamientos.slice(hechos).reduce((s, p) => s + prov.coste(plan.op, p), 0);
  } catch { return 0; }
}
