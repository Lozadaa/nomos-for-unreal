import { dirname, resolve } from 'node:path';
import { body, json } from '../http.ts';
import { anotarCorreccion, listarReglas, quitarRegla, resolverRegla } from '../reglas.ts';
import { id, type Context } from './context.ts';

/** Rutas `/reglas`: anotar correcciones (el director), contestar y quitar (la persona). Ninguna despierta al director. */
export async function reglas({db, req, res, url, dataDir}: Context): Promise<boolean> {
  const path = url.pathname, parts = path.split('/');
  if (path !== '/reglas' && !path.startsWith('/reglas/')) return false;
  const juego = () => { if (!dataDir) throw new Error('invalid_data'); return dirname(resolve(dataDir)); };
  if (req.method === 'GET' && path === '/reglas') { json(res, 200, listarReglas(db)); return true; }
  if (req.method === 'POST' && path === '/reglas/correccion') { json(res, 201, anotarCorreccion(db, dataDir, await body(req) as any)); return true; }
  if (parts.length !== 3) return false;
  if (req.method === 'POST') { json(res, 200, resolverRegla(db, dataDir, juego(), id(parts[2]), (await body(req)).estado as any)); return true; }
  if (req.method === 'DELETE') { json(res, 200, quitarRegla(db, dataDir, juego(), id(parts[2]))); return true; }
  return false;
}
