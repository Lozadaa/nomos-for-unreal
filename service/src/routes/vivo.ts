import { body, json } from '../http.ts';
import { agentes } from '../vivo/agentes.ts';
import { desde, ESPERA_MAX_MS, publicar, type ActorTocado } from '../vivo/toques.ts';
import type { Context } from './context.ts';
import { registrarDeshecho, registrarPaso } from '../vivo/pasos.ts';
import { modelosDe, ponerModelos } from '../modelos.ts';

/** `?espera=<s>` en milisegundos, acotada a 25 s; sin valor o ilegible, 0 (responde al momento). */
export function esperaDe(valor: string | null): number {
  const s = Number(valor ?? 0);
  return Number.isFinite(s) && s > 0 ? Math.min(s * 1000, ESPERA_MAX_MS) : 0;
}

const tres = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(x => typeof x === 'number' && Number.isFinite(x));
function actores(v: unknown): ActorTocado[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new Error('invalid_actores');
  return v.map(a => {
    if (!a || typeof a.ruta !== 'string' || !tres(a.centro) || !tres(a.extension)) throw new Error('invalid_actores');
    return {ruta: a.ruta, etiqueta: typeof a.etiqueta === 'string' ? a.etiqueta : a.ruta, centro: a.centro, extension: a.extension};
  });
}

/** Rutas `/vivo/*`: lo que leen y publican los plugins de motor (docs/vivo-protocolo.md). */
export async function vivo({db, req, res, url, dataDir}: Context): Promise<boolean> {
  if (!url.pathname.startsWith('/vivo/')) return false;
  // el selector de modelo de la ventana: con cuál arranca el próximo turno del orquestador y el de cada tarea
  if (url.pathname === '/vivo/modelos' && dataDir) {
    if (req.method === 'GET') { json(res, 200, modelosDe(dataDir)); return true; }
    if (req.method === 'POST') { json(res, 200, ponerModelos(dataDir, await body(req))); return true; }
  }
  if (req.method === 'GET' && url.pathname === '/vivo/agentes') { json(res, 200, agentes(db)); return true; }
  if (req.method === 'GET' && url.pathname === '/vivo/toques') {
    const n = Number(url.searchParams.get('desde') ?? 0);
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('invalid_desde');
    json(res, 200, await desde(n, esperaDe(url.searchParams.get('espera'))));
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/vivo/paso') {
    const r = registrarPaso(db, await body(req));
    json(res, 'repetido' in r ? 200 : 201, r);
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/vivo/deshecho') { json(res, 201, registrarDeshecho(db, await body(req))); return true; }
  if (req.method === 'POST' && url.pathname === '/vivo/toque') {
    const data = await body(req);
    if (typeof data.runId !== 'string' || !data.runId.trim()) throw new Error('invalid_run');
    const mas = typeof data.mas === 'number' && data.mas > 0 ? Math.floor(data.mas) : 0;
    json(res, 201, {n: publicar({runId: data.runId, nivel: typeof data.nivel === 'string' ? data.nivel : '',
      texto: typeof data.texto === 'string' ? data.texto : '', actores: actores(data.actores), mas})});
    return true;
  }
  return false;
}
