import { json } from '../http.ts';
import { agentes } from '../vivo/agentes.ts';
import type { Context } from './context.ts';

/** Rutas `/vivo/*`: lo que leen los plugins de motor para pintar a los agentes (docs/vivo-protocolo.md). */
export async function vivo({db, req, res, url}: Context): Promise<boolean> {
  if (!url.pathname.startsWith('/vivo/')) return false;
  if (req.method === 'GET' && url.pathname === '/vivo/agentes') { json(res, 200, agentes(db)); return true; }
  return false;
}
