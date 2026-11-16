import { join } from 'node:path';
import { body, json } from '../http.ts';
import { requireTask } from '../repo/tasks.ts';
import { budgetSummary } from '../repo/budget.ts';
import { filtered } from '../repo/rows.ts';
import type { Budget } from '../model.ts';
import { cargar, crear, decidir, listar, rehacer, type Decision, type Taller, type Tarjeta } from '../talleres/modelo.ts';
import { costeTaller, encolar, estimar } from '../talleres/ejecutar.ts';
import { readConfig } from '../config.ts';
import { file } from './artifacts.ts';
import { id, type Context } from './context.ts';

/** API de talleres para el lienzo y la bandeja «Te toca a ti» del panel (ejemplos en docs/api-talleres.md). */
const conUrls = (c: Tarjeta) => ({...c, versiones: c.versiones.map(v => ({...v, urls: v.artefactos.map(a => `/talleres/archivos/${a.split('/').map(encodeURIComponent).join('/')}`)}))});
const completo = (t: Taller) => ({...t, tarjetas: t.tarjetas.map(conUrls)});
const resumen = (t: Taller) => ({id: t.id, plantilla: t.plantilla, titulo: t.titulo, taskId: t.taskId ?? null, decide: t.decide, creado: t.creado,
  tarjetas: t.tarjetas.map(c => ({id: c.id, titulo: c.titulo, estado: c.estado})), esperan: t.tarjetas.filter(c => c.estado === 'espera decisión').length});

const configDe = (ctx: Context) => { try { return ctx.dataDir ? readConfig(ctx.dataDir) : {}; } catch { return {}; } };
function quedan(ctx: Context, t: Taller): number | null {
  const b = t.taskId ? filtered<Budget>(ctx.db, 'budgets', {scope: 'task', scopeId: t.taskId})[0] : undefined;
  const fuente = b ?? filtered<Budget>(ctx.db, 'budgets', {scope: 'workspace'})[0];
  return fuente ? budgetSummary(ctx.db, fuente.scope, fuente.scopeId).remaining.meshyCredits : null;
}

const tarjetaInexistente = (): never => { throw new Error('unknown_tarjeta'); };

async function rutas(ctx: Context): Promise<boolean> {
  const {db, req, res, url} = ctx, m = req.method, partes = url.pathname.split('/').slice(1);
  if (partes[0] !== 'talleres') return false;
  if (m === 'GET' && partes[1] === 'archivos' && partes.length > 2) {
    if (!ctx.dataDir) throw new Error('unknown_file');
    // los artefactos van relativos a <datos>/artifacts (los del taller y las capturas de la importación)
    await file(res, join(ctx.dataDir, 'artifacts'), partes.slice(2).map(id).join('/'));
    return true;
  }
  if (partes.length === 1 && m === 'GET') { json(res, 200, listar(db).map(resumen)); return true; }
  if (partes.length === 1 && m === 'POST') {
    const d = await body(req);
    if (!['3d', 'ui'].includes(d.plantilla as string)) throw new Error('invalid_plantilla');
    if (d.taskId !== undefined) requireTask(db, String(d.taskId));
    if (d.decide !== undefined && !['persona', 'director'].includes(d.decide as string)) throw new Error('invalid_decide');
    json(res, 201, completo(crear(db, {plantilla: d.plantilla as '3d', titulo: String(d.titulo ?? ''), taskId: d.taskId as string | undefined,
      conHuesos: d.conHuesos === true, decide: d.decide as 'persona' | undefined})));
    return true;
  }
  if (partes.length === 2 && partes[1] === 'pendientes' && m === 'GET') {
    json(res, 200, listar(db).flatMap(t => t.tarjetas.filter(c => c.estado === 'espera decisión')
      .map(c => ({tallerId: t.id, taller: t.titulo, plantilla: t.plantilla, decide: t.decide, desde: c.actualizada, tarjeta: conUrls(c)})))
      .sort((a, b) => String(a.desde).localeCompare(String(b.desde))));
    return true;
  }
  const tallerId = partes[1] ? id(partes[1]) : '';
  if (partes.length === 2 && m === 'GET') { json(res, 200, completo(cargar(db, tallerId))); return true; }
  if (partes.length === 3 && partes[2] === 'coste' && m === 'GET') {
    const t = cargar(db, tallerId), config = configDe(ctx);
    const porEjecutar = Object.fromEntries(t.tarjetas.map(c => [c.id, estimar(db, ctx.dataDir ?? '.', t, c, config)]));
    json(res, 200, {...costeTaller(t, c => porEjecutar[c.id]), estimadoPorTarjeta: porEjecutar, quedan: quedan(ctx, t)});
    return true;
  }
  if (partes.length === 5 && partes[2] === 'tarjetas' && m === 'POST') {
    const tarjetaId = id(partes[3]), accion = partes[4];
    if (accion === 'ejecutar') {
      // lo que cuesta se dice antes de que corra; si no llega, la tarjeta falla con «Cuesta N créditos y quedan M»
      const t = cargar(db, tallerId), coste = estimar(db, ctx.dataDir ?? '.', t, t.tarjetas.find(c => c.id === tarjetaId) ?? tarjetaInexistente(), configDe(ctx));
      json(res, 202, {commandId: encolar(db, tallerId, tarjetaId).id, coste, quedan: quedan(ctx, t)});
      return true;
    }
    if (accion === 'decidir') {
      const d = await body(req);
      if (d.version !== undefined && !Number.isSafeInteger(d.version)) throw new Error('invalid_version');
      if (d.parametros !== undefined && (!d.parametros || typeof d.parametros !== 'object' || Array.isArray(d.parametros))) throw new Error('invalid_parametros');
      json(res, 200, completo(decidir(db, tallerId, tarjetaId, d as unknown as Decision)));
      return true;
    }
    if (accion === 'rehacer') { json(res, 200, completo(rehacer(db, tallerId, tarjetaId))); return true; }
  }
  return false;
}

/** Errores propios: tarjeta en un estado que no admite eso → 409 con el código. */
export async function talleres(ctx: Context): Promise<boolean> {
  try { return await rutas(ctx); }
  catch (error) {
    const message = (error as Error).message;
    if (/^tarjeta_/.test(message)) { json(ctx.res, 409, {error: message}); return true; }
    throw error;
  }
}
