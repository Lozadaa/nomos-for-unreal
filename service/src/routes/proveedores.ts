import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { json } from '../http.ts';
import { meshyReal, type Meshy } from '../resumen.ts';
import type { Context } from './context.ts';

/**
 * Panel de product owner: `GET /proveedores`, lo que queda de cada proveedor sobre lo que había. Meshy sale del saldo
 * que ya se consulta (por cuenta, sin claves); el resto, de `config.json → providers.<id>` y de lo gastado que conste.
 * Lo que no se sabe va `null`: el panel dice «sin dato», nunca se inventa una cifra.
 */
export type Proveedor = {id: string; nombre: string; para: string; queda: number | null; total: number | null; unidad: string;
  renueva: string | null; apagado?: boolean};
type Declarado = {nombre?: string; para?: string; total?: number; queda?: number; unidad?: string; renueva?: string; apagado?: boolean};

/** Lo gastado que consta en `spends` para cada proveedor que tiene métrica propia. */
const metrica: Record<string, string> = {meshy: 'meshy_credits', elevenlabs: 'elevenlabs_credits'};
const conocidos: Record<string, {nombre: string; para: string; unidad: string}> = {
  meshy: {nombre: 'Meshy', para: 'Modelos 3D', unidad: 'créditos'},
  elevenlabs: {nombre: 'ElevenLabs', para: 'Sonido y voz', unidad: 'caracteres'},
  claude: {nombre: 'Claude', para: 'Workers y director', unidad: '% de la semana'},
  codex: {nombre: 'Codex', para: 'Revisiones y arte', unidad: '% de la semana'},
  fal: {nombre: 'fal.ai', para: 'Imágenes', unidad: 'imágenes'},
};

/** `providers` de config.json; ilegible o ausente, vacío (config.ts no valida esta clave). */
function declarados(dataDir: string | undefined): Record<string, Declarado> {
  if (!dataDir) return {};
  const file = join(dataDir, 'config.json');
  try {
    const providers = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).providers : undefined;
    return providers && typeof providers === 'object' && !Array.isArray(providers) ? providers : {};
  } catch { return {}; }
}
const numero = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
const gastado = (db: DatabaseSync, kind: string) => Number(db.prepare('select coalesce(sum(amount),0) n from spends where kind=?').get(kind)!.n);

export function listarProveedores(db: DatabaseSync, dataDir: string | undefined, meshy: Meshy): Proveedor[] {
  const config = declarados(dataDir);
  const ids = ['meshy', ...Object.keys(config).filter(id => id !== 'meshy')];
  return ids.map(id => {
    const d = config[id] ?? {}, base = conocidos[id] ?? {nombre: id, para: '', unidad: ''};
    const total = numero(d.total);
    // una cifra solo si es de verdad: el saldo que respondió la cuenta, o lo declarado junto con su total; un `queda`
    // suelto sin total parece un saldo y no lo es
    let queda = total !== null ? numero(d.queda) : null;
    if (id === 'meshy' && meshy.some(c => c.creditos !== null)) queda = meshy.reduce((n, c) => n + (c.creditos ?? 0), 0);
    else if (queda === null && total !== null && metrica[id]) queda = Math.max(0, total - gastado(db, metrica[id]));
    const apagado = d.apagado === true || (id === 'meshy' && !meshy.length && d.queda === undefined);
    return {id, nombre: typeof d.nombre === 'string' ? d.nombre : base.nombre, para: typeof d.para === 'string' ? d.para : base.para,
      queda: apagado ? null : queda, total, unidad: typeof d.unidad === 'string' ? d.unidad : base.unidad,
      renueva: typeof d.renueva === 'string' ? d.renueva : null, ...(apagado ? {apagado: true} : {})};
  });
}

/** Meshy es una API de pago con límite: su saldo se guarda 5 minutos. */
let cache: {at: number; value: Promise<Meshy>} | null = null;
export const olvidarProveedores = () => { cache = null; };

export async function proveedores({db, req, res, url, dataDir}: Context, meshy: () => Promise<Meshy> = meshyReal, now = Date.now()): Promise<boolean> {
  if (url.pathname !== '/proveedores' || req.method !== 'GET') return false;
  if (!cache || now - cache.at > 5 * 60_000) cache = {at: now, value: meshy().catch(() => [])};
  json(res, 200, listarProveedores(db, dataDir, await cache.value));
  return true;
}
