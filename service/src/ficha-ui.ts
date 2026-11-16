import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { writeAtomic } from './atomic.ts';

/**
 * Ficha de una pantalla de interfaz (spec post-jam, «El editor en vivo»): piezas conocidas con sus valores exactos.
 * El panel la edita, el servicio la valida y la guarda en `Content/UI/Fichas/<pantalla>.json`, y el juego la aplica
 * sin recompilar (`<Juego>FichaUI`). Una ficha rota no llega nunca al juego: se rechaza al guardar con campo y motivo.
 */
export const tipos = ['caja', 'texto', 'imagen', 'boton', 'barra', 'lista', 'casilla'] as const;
export const estadosPieza = ['encima', 'pulsado', 'apagado', 'foco'] as const;
export const curvas = ['lineal', 'suave', 'rebote'] as const;
export type Estilo = {ancho?: number; alto?: number; relleno?: [number, number, number, number]; separacion?: number; fuente?: string; tamanoLetra?: number; peso?: number;
  color?: string; fondo?: string; material?: string; radio?: number; borde?: {grosor: number; color: string}; sombra?: {x: number; y: number; desenfoque: number; color: string}; opacidad?: number};
export type Pieza = {id: string; tipo: typeof tipos[number]; hijos?: Pieza[]; estilo: Estilo;
  estados?: Partial<Record<typeof estadosPieza[number], Partial<Estilo>>>; transicion?: {ms: number; curva: typeof curvas[number]}; nota?: string};
export type Ficha = {pantalla: string; version: number; base: [number, number]; raiz: Pieza; entrada?: {ms: number; curva: string}; salida?: {ms: number; curva: string}};
export type Catalogo = {fuentes: string[]; materiales: string[]};
type Fallo = {campo: string; motivo: string};

const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const numero = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const PANTALLA = /^[A-Za-z0-9_-]{1,64}$/;
const ID = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

function estilo(e: unknown, campo: string, cat: Catalogo, errores: Fallo[]): void {
  if (!objeto(e)) { errores.push({campo, motivo: 'tiene que ser un objeto'}); return; }
  const mal = (k: string, motivo: string) => errores.push({campo: `${campo}.${k}`, motivo});
  const minimo = (k: string, v: unknown, min = 0, max = Infinity) => { if (!numero(v) || (v as number) < min || (v as number) > max) mal(k, max === Infinity ? `tiene que ser un número ≥ ${min}` : `tiene que estar entre ${min} y ${max}`); };
  const color = (k: string, v: unknown) => { if (typeof v !== 'string' || !COLOR.test(v)) mal(k, 'color mal escrito: #RGB, #RRGGBB o #RRGGBBAA'); };
  for (const [k, v] of Object.entries(e)) switch (k) {
    case 'ancho': case 'alto': case 'separacion': case 'radio': minimo(k, v); break;
    case 'tamanoLetra': minimo(k, v, 1, 400); break;
    case 'peso': minimo(k, v, 100, 900); break;
    case 'opacidad': minimo(k, v, 0, 1); break;
    case 'relleno': if (!Array.isArray(v) || v.length !== 4 || v.some(x => !numero(x) || x < 0)) mal(k, 'cuatro números ≥ 0: izquierda, arriba, derecha, abajo'); break;
    case 'color': case 'fondo': color(k, v); break;
    case 'fuente': if (typeof v !== 'string' || !cat.fuentes.includes(v)) mal(k, `la fuente «${v}» no está en Content/Fuentes`); break;
    case 'material': if (typeof v !== 'string' || !cat.materiales.includes(v)) mal(k, `el material «${v}» no es de la interfaz del juego`); break;
    case 'borde':
      if (!objeto(v)) { mal(k, 'tiene que ser {grosor, color}'); break; }
      minimo('borde.grosor', v.grosor); color('borde.color', v.color); break;
    case 'sombra':
      if (!objeto(v)) { mal(k, 'tiene que ser {x, y, desenfoque, color}'); break; }
      if (!numero(v.x)) mal('sombra.x', 'tiene que ser un número'); if (!numero(v.y)) mal('sombra.y', 'tiene que ser un número');
      minimo('sombra.desenfoque', v.desenfoque); color('sombra.color', v.color); break;
    default: mal(k, 'campo de estilo desconocido');
  }
}

function transicion(v: unknown, campo: string, errores: Fallo[]): void {
  if (!objeto(v) || !numero(v.ms) || (v.ms as number) < 0 || (v.ms as number) > 10_000) errores.push({campo: `${campo}.ms`, motivo: 'milisegundos entre 0 y 10000'});
  else if (!curvas.includes(v.curva as typeof curvas[number])) errores.push({campo: `${campo}.curva`, motivo: `curva desconocida: ${curvas.join(', ')}`});
}

function pieza(p: unknown, campo: string, cat: Catalogo, ids: Set<string>, errores: Fallo[]): void {
  if (!objeto(p)) { errores.push({campo, motivo: 'tiene que ser una pieza'}); return; }
  if (typeof p.id !== 'string' || !ID.test(p.id)) errores.push({campo: `${campo}.id`, motivo: 'el id es el nombre del widget: letras, cifras y _'});
  else if (ids.has(p.id)) errores.push({campo: `${campo}.id`, motivo: `id repetido: «${p.id}»`});
  else ids.add(p.id);
  if (!tipos.includes(p.tipo as typeof tipos[number])) errores.push({campo: `${campo}.tipo`, motivo: `tipo desconocido «${p.tipo}»: ${tipos.join(', ')}`});
  estilo(p.estilo ?? {}, `${campo}.estilo`, cat, errores);
  if (p.estados !== undefined) {
    if (!objeto(p.estados)) errores.push({campo: `${campo}.estados`, motivo: 'tiene que ser un objeto'});
    else for (const [k, v] of Object.entries(p.estados))
      if (!estadosPieza.includes(k as typeof estadosPieza[number])) errores.push({campo: `${campo}.estados.${k}`, motivo: `estado desconocido: ${estadosPieza.join(', ')}`});
      else estilo(v, `${campo}.estados.${k}`, cat, errores);
  }
  if (p.transicion !== undefined) transicion(p.transicion, `${campo}.transicion`, errores);
  if (p.nota !== undefined && typeof p.nota !== 'string') errores.push({campo: `${campo}.nota`, motivo: 'tiene que ser texto'});
  if (p.hijos !== undefined) {
    if (!Array.isArray(p.hijos)) errores.push({campo: `${campo}.hijos`, motivo: 'tiene que ser una lista'});
    else p.hijos.forEach((h, i) => pieza(h, `${campo}.hijos[${i}]`, cat, ids, errores));
  }
}

export function validar(f: unknown, catalogo: Catalogo): {ok: true; ficha: Ficha} | {ok: false; errores: Fallo[]} {
  const errores: Fallo[] = [];
  if (!objeto(f)) return {ok: false, errores: [{campo: '', motivo: 'la ficha tiene que ser un objeto'}]};
  if (typeof f.pantalla !== 'string' || !PANTALLA.test(f.pantalla)) errores.push({campo: 'pantalla', motivo: 'nombre de archivo: letras, cifras, _ y -'});
  if (f.version !== undefined && (!Number.isSafeInteger(f.version) || (f.version as number) < 0)) errores.push({campo: 'version', motivo: 'entero ≥ 0'});
  if (!Array.isArray(f.base) || f.base.length !== 2 || f.base.some(x => !numero(x) || x <= 0)) errores.push({campo: 'base', motivo: 'resolución de diseño: [ancho, alto] > 0'});
  pieza(f.raiz, 'raiz', catalogo, new Set(), errores);
  for (const k of ['entrada', 'salida'] as const) if (f[k] !== undefined) transicion(f[k], k, errores);
  return errores.length ? {ok: false, errores} : {ok: true, ficha: {...f, version: (f.version as number | undefined) ?? 0} as Ficha};
}

const carpeta = (projectDir: string) => join(projectDir, 'Content', 'UI', 'Fichas');
const archivo = (projectDir: string, pantalla: string) => {
  if (!PANTALLA.test(pantalla)) throw new Error('invalid_pantalla');
  return join(carpeta(projectDir), `${pantalla}.json`);
};

export function leer(projectDir: string, pantalla: string): Ficha | null {
  const file = archivo(projectDir, pantalla);
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')) as Ficha; } catch { return null; }
}

/** Escribe atómico (el juego vigila el archivo y nunca lee uno a medias) y sube `version` sobre la guardada. */
export function guardar(projectDir: string, f: Ficha): string {
  const file = archivo(projectDir, f.pantalla);
  mkdirSync(carpeta(projectDir), {recursive: true});
  const version = Math.max(leer(projectDir, f.pantalla)?.version ?? 0, f.version ?? 0) + 1;
  writeAtomic(file, JSON.stringify({...f, version}, null, 2) + '\n');
  return file;
}

export const listarFichas = (projectDir: string): string[] => existsSync(carpeta(projectDir))
  ? readdirSync(carpeta(projectDir)).filter(n => n.endsWith('.json')).map(n => basename(n, '.json')).sort() : [];

const assets = (dir: string, filtro: RegExp) => existsSync(dir)
  ? readdirSync(dir).filter(n => n.endsWith('.uasset')).map(n => basename(n, '.uasset')).filter(n => filtro.test(n)).sort() : [];

/** Fuentes de `Content/Fuentes` (sus FontFace, por nombre de asset; sin subcarpetas, como las carga el juego) y materiales de interfaz de `Content/UI/Materiales`, con muestra si hay en `docs/ui/muestras/`. */
export function catalogo(projectDir: string): Catalogo & {muestras: Record<string, string>} {
  const fuentes = assets(join(projectDir, 'Content', 'Fuentes'), /./), materiales = assets(join(projectDir, 'Content', 'UI', 'Materiales'), /^MI?_/);
  const muestras = Object.fromEntries(materiales.filter(m => existsSync(join(projectDir, 'docs', 'ui', 'muestras', `${m}.png`)))
    .map(m => [m, `docs/ui/muestras/${m}.png`]));
  return {fuentes, materiales, muestras};
}
