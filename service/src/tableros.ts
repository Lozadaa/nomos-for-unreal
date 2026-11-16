import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { leerCsv } from './csv.ts';
export { parseCsv } from './csv.ts';

/**
 * Tableros del juego: una cosa del juego que el product owner quiere tener a la vista (armas, rarezas, animaciones…).
 * Cada tablero es una definición en `docs/tableros/<id>.json` del juego que dice qué vista usar y de qué archivo leer.
 * Los tableros leen los datos del juego, no los copian: si el juego cambia, el tablero cambia solo.
 */
export type Vista = 'red' | 'calor' | 'galeria' | 'lienzo' | 'fichas';

/** El catálogo que conoce la IA: qué vista hay, para qué sirve y qué datos necesita. */
export const VISTAS: {id: Vista; nombre: string; sirvePara: string; datos: string}[] = [
  {id: 'fichas', nombre: 'Catálogo de fichas', sirvePara: 'muchas cosas del mismo tipo para comparar: armas con sus ataques, rarezas y peso',
    datos: 'csv con columnas {grupo?: columna, <id>: columna…} o json {columnas: {id, nombre}[], grupos: {titulo, filas: Record<id, texto>[]}[]}'},
  {id: 'calor', nombre: 'Tabla de calor', sirvePara: 'números que dependen de dos ejes: rareza por fuente y profundidad',
    datos: 'csv con columnas {titulo, sub?, valores: "ColA,ColB…", unidad?} o json {columnas: string[], filas: {titulo, sub?, valores: number[]}[], unidad}'},
  {id: 'red', nombre: 'Red', sirvePara: 'qué está conectado con qué: armas y ataques, recetas y materiales',
    datos: 'csv con columnas {titulo, sub?, imagen?, enlaces} (enlaces «LMB:X|RMB:Y|Q:Z») o json {izquierda, derecha, enlaces: {de, a, clase}[], clases: {id, nombre}[]}'},
  {id: 'galeria', nombre: 'Galería en movimiento', sirvePara: 'cada cosa moviéndose, una al lado de otra: animaciones, efectos',
    datos: 'json {filas: {id, titulo, sub?, celdas: {id, titulo, media: {tipo: video|tira|imagen, url, cuadros?}}[]}[]}'},
  {id: 'lienzo', nombre: 'Lienzo de pasos', sirvePara: 'algo que se hace por etapas y pide decisiones: un modelo 3D, una pantalla',
    datos: 'json {nodos: {id, titulo, nota?, estado: hecho|toca|pendiente, imagen?}[], aristas: [de, a][]}'},
];
const ids = VISTAS.map(v => v.id);

export type Fuente =
  /** `cabecera`: nombres de las columnas a mano cuando la primera línea del CSV no los trae todos; manda sobre ella. */
  | {tipo: 'csv'; archivo: string; filtro?: Record<string, string[]>; columnas: Record<string, string>; cabecera?: string[]}
  | {tipo: 'json'; archivo: string};
export type Definicion = {id: string; titulo: string; vista: Vista; descripcion?: string; fuente: Fuente};
export type Tablero = {id: string; titulo: string; vista: Vista; descripcion?: string; datos: unknown; fuente: string; leidoEn: string; aviso?: string};

const vacio: Record<Vista, () => unknown> = {
  red: () => ({izquierda: [], derecha: [], enlaces: [], clases: []}),
  calor: () => ({columnas: [], filas: [], unidad: ''}),
  fichas: () => ({columnas: [], grupos: []}),
  galeria: () => ({filas: []}),
  lienzo: () => ({nodos: [], aristas: []}),
};

/** Los botones que el juego escribe en `Acciones`, dichos como los dice una persona. */
const BOTONES: Record<string, string> = {LMB: 'Clic izquierdo', RMB: 'Clic derecho', Q: 'Tecla Q', E: 'Tecla E', R: 'Tecla R', F: 'Tecla F', ESPACIO: 'Espacio'};

/** Una definición válida o el motivo, en una frase, por el que no lo es. */
export function validar(def: unknown): {ok: true; def: Definicion} | {ok: false; motivo: string} {
  const d = def as Partial<Definicion> | null;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return {ok: false, motivo: 'La definición no es un objeto JSON'};
  if (typeof d.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(d.id)) return {ok: false, motivo: 'El id va en minúsculas, números y guiones'};
  if (typeof d.titulo !== 'string' || !d.titulo.trim()) return {ok: false, motivo: 'Falta el título'};
  if (!ids.includes(d.vista as Vista)) return {ok: false, motivo: `Vista desconocida «${String(d.vista)}»; las válidas son ${ids.join(', ')}`};
  const f = d.fuente as Partial<Fuente> | undefined;
  if (!f || (f.tipo !== 'csv' && f.tipo !== 'json') || typeof f.archivo !== 'string' || !f.archivo.trim()) return {ok: false, motivo: 'La fuente necesita tipo csv o json y un archivo'};
  if (isAbsolute(f.archivo) || f.archivo.split(/[\\/]/).includes('..')) return {ok: false, motivo: 'El archivo va relativo a la carpeta del juego y sin «..»'};
  if (f.tipo === 'csv' && (!f.columnas || typeof f.columnas !== 'object')) return {ok: false, motivo: 'Una fuente csv dice qué columnas usar'};
  if (f.tipo === 'csv' && f.cabecera !== undefined && (!Array.isArray(f.cabecera) || !f.cabecera.length || f.cabecera.some(c => typeof c !== 'string')))
    return {ok: false, motivo: 'La cabecera es una lista de nombres de columna'};
  if (f.tipo === 'csv' && (d.vista === 'galeria' || d.vista === 'lienzo')) return {ok: false, motivo: `La vista ${d.vista} se rellena con un archivo json`};
  return {ok: true, def: d as Definicion};
}

/** `docs/tableros/*.json` del juego; las que no se leen o no valen se saltan (el panel no se cae por una). */
export function leerDefiniciones(projectDir: string): Definicion[] {
  const dir = join(projectDir, 'docs', 'tableros');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(n => n.endsWith('.json')).sort().flatMap(n => {
    try { const v = validar(JSON.parse(readFileSync(join(dir, n), 'utf8'))); return v.ok ? [v.def] : []; } catch { return []; }
  });
}

/** Ruta de un archivo del juego, o null si sale de su carpeta. */
export function dentroDelJuego(projectDir: string, ruta: string): string | null {
  const abs = resolve(projectDir, ruta), rel = relative(resolve(projectDir), abs);
  return rel === '' || rel.startsWith('..') || isAbsolute(rel) ? null : abs;
}

const lista = (v: string | undefined) => (v ?? '').split(',').map(s => s.trim()).filter(Boolean);
const num = (v: string) => { const n = Number(v.replace('%', '').replace(',', '.').trim()); return Number.isFinite(n) ? n : 0; };
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Datos de la vista a partir de las filas del CSV y del mapa de columnas. */
function desdeCsv(vista: Vista, filas: Record<string, string>[], col: Record<string, string>): unknown {
  if (vista === 'red') {
    const enlaces: {de: string; a: string; clase: string}[] = [], derecha = new Map<string, {id: string; titulo: string}>(), clases = new Map<string, string>();
    const izquierda = filas.map(f => {
      const id = slug(f[col.titulo]);
      for (const parte of (f[col.enlaces] ?? '').split('|').map(s => s.trim()).filter(Boolean)) {
        const [boton, ...resto] = parte.split(':'), destino = resto.join(':').trim() || boton.trim(), clase = resto.length ? boton.trim() : 'enlace';
        const a = slug(destino);
        if (!derecha.has(a)) derecha.set(a, {id: a, titulo: destino});
        clases.set(clase, BOTONES[clase.toUpperCase()] ?? clase);
        enlaces.push({de: id, a, clase});
      }
      return {id, titulo: f[col.titulo], ...(col.sub && f[col.sub] ? {sub: f[col.sub]} : {}), ...(col.imagen && f[col.imagen] ? {imagen: f[col.imagen]} : {})};
    });
    return {izquierda, derecha: [...derecha.values()], enlaces, clases: [...clases].map(([id, nombre]) => ({id, nombre}))};
  }
  if (vista === 'calor') {
    const columnas = lista(col.valores);
    return {columnas, unidad: col.unidad ?? '', filas: filas.map(f => ({titulo: f[col.titulo], ...(col.sub ? {sub: f[col.sub]} : {}), valores: columnas.map(c => num(f[c] ?? ''))}))};
  }
  // fichas: una columna por clave salvo `grupo`, que agrupa
  const claves = Object.keys(col).filter(k => k !== 'grupo');
  const grupos = new Map<string, Record<string, string>[]>();
  for (const f of filas) {
    const g = col.grupo ? f[col.grupo] || 'Sin grupo' : '';
    grupos.set(g, [...(grupos.get(g) ?? []), Object.fromEntries(claves.map(k => [k, f[col[k]] ?? '']))]);
  }
  return {columnas: claves.map(k => ({id: k, nombre: col[k]})), grupos: [...grupos].map(([titulo, filas]) => ({titulo, filas}))};
}

/** Columnas que la definición pide y el CSV no tiene. */
function faltan(vista: Vista, cabecera: string[], col: Record<string, string>, filtro: Record<string, string[]> = {}): string[] {
  const pedidas = Object.entries(col).flatMap(([k, v]) => k === 'unidad' ? [] : vista === 'calor' && k === 'valores' ? lista(v) : [v]);
  return [...new Set([...pedidas, ...Object.keys(filtro)])].filter(c => !cabecera.includes(c));
}

/** El tablero ya resuelto. Nunca lanza: si falta el archivo o una columna, datos vacíos y un aviso en una frase. */
export function resolver(projectDir: string, def: Definicion): Tablero {
  const base = {id: def.id, titulo: def.titulo, vista: def.vista, ...(def.descripcion ? {descripcion: def.descripcion} : {}), fuente: def.fuente.archivo,
    leidoEn: new Date().toISOString()};
  const conAviso = (aviso: string): Tablero => ({...base, datos: vacio[def.vista](), aviso});
  const ruta = dentroDelJuego(projectDir, def.fuente.archivo);
  if (!ruta) return conAviso(`El archivo ${def.fuente.archivo} está fuera de la carpeta del juego`);
  if (!existsSync(ruta)) return conAviso(`No encuentro ${def.fuente.archivo}`);
  try {
    const texto = readFileSync(ruta, 'utf8');
    if (def.fuente.tipo === 'json') return {...base, datos: JSON.parse(texto)};
    const {columnas, filtro, cabecera} = def.fuente;
    const leido = leerCsv(texto, cabecera);
    let filas = leido.filas;
    const falta = faltan(def.vista, leido.cabecera, columnas, filtro);
    if (falta.length) return conAviso(`A ${def.fuente.archivo} le faltan las columnas ${falta.join(', ')}`);
    for (const [c, valores] of Object.entries(filtro ?? {})) filas = filas.filter(f => valores.includes(f[c]));
    // más campos que nombres: se sigue, pero se dice (una columna sin nombre desplaza las que vienen detrás)
    const desfase = leido.campos > leido.cabecera.length ? {aviso: `Las filas tienen ${leido.campos} campos y la cabecera ${leido.cabecera.length}: revisa las columnas`} : {};
    return {...base, datos: desdeCsv(def.vista, filas, columnas), ...desfase};
  } catch (e) {
    return conAviso(`No pude leer ${def.fuente.archivo}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Lo que enseña la tarjeta del Estudio: una imagen, vídeo o tira del propio tablero, o una franja de su tabla de calor. */
export type VistaPrevia = {tipo: 'imagen' | 'video' | 'tira'; url: string; cuadros?: number} | {tipo: 'calor'; filas: number[][]} | null;
const esImagen = (v: unknown): v is string => typeof v === 'string' && /\.(png|jpe?g|webp|gif)$/i.test(v);

export function vistaPrevia(t: Tablero): VistaPrevia {
  const d = t.datos as any;
  try {
    if (t.vista === 'galeria') { const m = d?.filas?.[0]?.celdas?.[0]?.media; return m?.url ? {tipo: m.tipo, url: m.url, ...(m.cuadros ? {cuadros: m.cuadros} : {})} : null; }
    if (t.vista === 'red') { const n = (d?.izquierda ?? []).find((x: any) => esImagen(x?.imagen)); return n ? {tipo: 'imagen', url: n.imagen} : null; }
    if (t.vista === 'fichas') {
      for (const g of d?.grupos ?? []) for (const f of g?.filas ?? []) { const v = Object.values(f ?? {}).find(esImagen); if (v) return {tipo: 'imagen', url: v}; }
      return null;
    }
    if (t.vista === 'lienzo') {
      const nodos = (d?.nodos ?? []).filter((n: any) => esImagen(n?.imagen));
      const n = nodos.find((x: any) => x.estado === 'toca') ?? nodos[0];
      return n ? {tipo: 'imagen', url: n.imagen} : null;
    }
    if (t.vista === 'calor') {
      const filas: number[][] = (d?.filas ?? []).slice(0, 5).map((f: any) => (f?.valores ?? []).map(Number));
      const max = Math.max(0, ...filas.flat());
      return filas.length && max > 0 ? {tipo: 'calor', filas: filas.map(f => f.map(v => Math.round((v / max) * 100) / 100))} : null;
    }
  } catch { /* datos con otra forma: sin vista previa */ }
  return null;
}
