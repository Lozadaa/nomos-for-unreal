import { dirname, resolve } from 'node:path';
import { json } from '../http.ts';
import { catalogo, guardar, leer, listarFichas, validar } from '../ficha-ui.ts';
import { appendEvent } from '../store.ts';
import { id, type Context } from './context.ts';

/** Fichas de interfaz del juego (`Content/UI/Fichas`): el editor del panel las lee y las guarda; el juego las aplica. */
async function cuerpo(req: Context['req']): Promise<unknown> {
  const trozos: Buffer[] = []; let n = 0;
  for await (const t of req) { n += t.length; if (n > 1_048_576) throw new Error('body_too_large'); trozos.push(t); }
  try { return JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch { throw new Error('invalid_json'); }
}

export async function fichaUi(ctx: Context): Promise<boolean> {
  const {req, res, url} = ctx, m = req.method;
  if (!url.pathname.startsWith('/ui/') || !ctx.dataDir) return false;
  const juego = dirname(resolve(ctx.dataDir)), partes = url.pathname.split('/').slice(2);
  if (partes[0] === 'catalogo' && partes.length === 1 && m === 'GET') { json(res, 200, catalogo(juego)); return true; }
  if (partes[0] !== 'fichas') return false;
  if (partes.length === 1 && m === 'GET') { json(res, 200, listarFichas(juego)); return true; }
  if (partes.length !== 2) return false;
  const pantalla = id(partes[1]);
  if (m === 'GET') {
    const f = leer(juego, pantalla);
    if (!f) throw new Error('unknown_ficha');
    json(res, 200, f);
    return true;
  }
  if (m === 'PUT') {
    // las fichas de una pantalla grande pasan de los 64 KB del cuerpo común
    const datos = await cuerpo(req), r = validar(datos, catalogo(juego));
    if (!r.ok) { json(res, 400, {error: 'invalid_ficha', errores: r.errores}); return true; }
    if (r.ficha.pantalla !== pantalla) { json(res, 400, {error: 'invalid_ficha', errores: [{campo: 'pantalla', motivo: `no coincide con la ruta (${pantalla})`}]}); return true; }
    guardar(juego, r.ficha);
    const guardada = leer(juego, pantalla)!;
    appendEvent(ctx.db, 'ui.ficha.guardada', null, {pantalla, version: guardada.version});
    json(res, 200, guardada);
    return true;
  }
  return false;
}
