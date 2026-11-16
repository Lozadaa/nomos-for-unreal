import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { opciones } from './cli-args.ts';

/**
 * Máquina y reglas: las reglas de operación que el dueño de Elsefall escribió a mano en el `CLAUDE.md` del juego (delegar
 * aprobaciones, quién juzga el arte, lo que nunca se decide solo) son configuración, en `config.json: operacion`. Todo
 * opcional: un `config.json` sin el bloque se comporta como antes.
 */
export type JuezDeArte = 'worker' | 'director' | 'nadie';
export type Operacion = {
  /** ¿Hay una persona delante mientras Nomos trabaja? */
  presente: boolean;
  /** Sin persona delante, ¿Nomos decide lo que se pueda decidir? */
  decidePorMi: boolean;
  /** Quién juzga las capturas: un worker juez de arte (como hasta ahora), el director, o nadie. */
  juezDeArte: JuezDeArte;
  /** Lo que siempre abre Decisión para la persona, diga lo que diga lo demás. */
  nuncaSin: string[];
};
export const operacionPorDefecto: Operacion = {presente: true, decidePorMi: false, juezDeArte: 'worker',
  nuncaSin: ['gastar dinero', 'borrar trabajo', 'publicar fuera del repo']};
export const juecesDeArte: JuezDeArte[] = ['worker', 'director', 'nadie'];
export const modelosPorDefecto = ['sonnet', 'opus', 'haiku'];
/** Hito 5b: más de 100 MB en total es contenido pesado (cada archivo, 10 MB, sigue fijo). */
export const pesadoMbPorDefecto = 100;

type Config = Record<string, unknown>;
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function operacion(config: Config): Operacion {
  return {...operacionPorDefecto, ...(objeto(config.operacion) ? config.operacion : {})} as Operacion;
}
/** Sin nadie delante y con permiso para decidir: lo que escribió Richard en Elsefall. */
export const delegado = (config: Config) => { const o = operacion(config); return !o.presente && o.decidePorMi; };
export const modelosPermitidos = (config: Config): string[] =>
  Array.isArray(config.modelosPermitidos) ? config.modelosPermitidos as string[] : modelosPorDefecto;
export const pesadoMb = (config: Config): number =>
  objeto(config.integracion) && typeof config.integracion.pesadoMb === 'number' ? config.integracion.pesadoMb : pesadoMbPorDefecto;

/** Palabras de cada categoría de `nuncaSin`; cualquier otra entrada casa por su texto literal en el motivo. */
const categorias: Record<string, RegExp> = {
  'gastar dinero': /presupuesto|dinero|cr[eé]ditos|gasto|pago|comprar/i,
  'borrar trabajo': /\bborrar|eliminar|descartar cambios|reset --hard/i,
  'publicar fuera del repo': /publicar|\bpush\b|subir a itch|fuera del repo/i,
};
/** La entrada de `nuncaSin` que toca este motivo, o null. */
export function nuncaSinDe(motivo: string, config: Config): string | null {
  return operacion(config).nuncaSin.find(n => (categorias[n] ?? new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')).test(motivo)) ?? null;
}

const error = (texto: string) => new Error(`config.json: ${texto}`);
const desconocida = (bloque: string, k: string, validas: string[]) =>
  error(`clave desconocida «${bloque}.${k}»; valen ${validas.join(', ')}`);

/** Valida los bloques nuevos; el error dice qué clave y qué valores valen. */
export function validarOperacion(config: Config): void {
  if (config.operacion !== undefined) {
    if (!objeto(config.operacion)) throw error('«operacion» tiene que ser un objeto {presente, decidePorMi, juezDeArte, nuncaSin}');
    const claves = Object.keys(operacionPorDefecto);
    for (const [k, v] of Object.entries(config.operacion)) {
      if (!claves.includes(k)) throw desconocida('operacion', k, claves);
      if ((k === 'presente' || k === 'decidePorMi') && typeof v !== 'boolean') throw error(`«operacion.${k}» vale true o false, no ${JSON.stringify(v)}`);
      if (k === 'juezDeArte' && !juecesDeArte.includes(v as JuezDeArte))
        throw error(`«operacion.juezDeArte» no puede ser ${JSON.stringify(v)}; valen ${juecesDeArte.join(', ')}`);
      if (k === 'nuncaSin' && (!Array.isArray(v) || v.some(x => typeof x !== 'string' || !x.trim())))
        throw error('«operacion.nuncaSin» es una lista de textos, p. ej. ["gastar dinero", "borrar trabajo", "publicar fuera del repo"]');
    }
  }
  const modelos = config.modelosPermitidos;
  if (modelos !== undefined && (!Array.isArray(modelos) || !modelos.length || modelos.some(m => typeof m !== 'string' || !/^[\w.-]+$/.test(m))))
    throw error('«modelosPermitidos» es una lista no vacía de nombres de modelo sin espacios, p. ej. ["sonnet", "opus", "haiku"]');
  if (config.integracion !== undefined) {
    if (!objeto(config.integracion)) throw error('«integracion» tiene que ser un objeto {pesadoMb}');
    for (const [k, v] of Object.entries(config.integracion)) {
      if (k !== 'pesadoMb') throw desconocida('integracion', k, ['pesadoMb']);
      if (typeof v !== 'number' || !(v > 0 && v <= 1_000_000)) throw error(`«integracion.pesadoMb» es un número de MB mayor que 0, no ${JSON.stringify(v)}`);
    }
  }
}

/** Un modelo de worker fuera de la lista da el error con la lista. */
export function validarModelo(modelo: unknown, config: Config, donde: string): void {
  const lista = modelosPermitidos(config);
  if (typeof modelo !== 'string' || !lista.includes(modelo))
    throw error(`el modelo ${JSON.stringify(modelo)} de «${donde}» no está en modelosPermitidos; valen ${lista.join(', ')}`);
}

/** El bloque en frases, para `nomos operacion` y el brief del director. */
export function frasesOperacion(config: Config): string[] {
  const o = operacion(config);
  return [
    o.presente ? 'Hay una persona delante: las Decisiones y «Por aprobar» la esperan.' : 'No hay nadie delante mientras Nomos trabaja.',
    !o.presente && o.decidePorMi
      ? 'Nomos decide lo que se pueda decidir: elige al momento la opción que sigue adelante (nunca «Descartar» ni «Cancelar») y el director abre y juzga las aprobaciones con imágenes.'
      : o.decidePorMi ? 'Puede decidir por ti, pero solo cuando no estés delante.' : 'Nomos no decide por ti: solo resuelve sola la Decisión obvia pasado su plazo.',
    o.juezDeArte === 'worker' ? 'Las capturas las juzga un worker juez de arte.'
      : o.juezDeArte === 'director' ? 'Las capturas las juzga el director (sin worker juez de arte).' : 'Nadie juzga las capturas.',
    o.nuncaSin.length ? `Nunca sin preguntarte: ${o.nuncaSin.join(', ')}.` : 'No hay nada reservado a ti.',
    `Modelos de los workers: ${modelosPermitidos(config).join(', ')}.`,
    `Contenido pesado a partir de ${pesadoMb(config)} MB.`,
  ];
}

const siNo = (v: string, opcion: string) => {
  if (/^(si|sí|s|yes|true)$/i.test(v)) return true;
  if (/^(no|n|false)$/i.test(v)) return false;
  throw new Error(`Uso: ${opcion} si|no (no «${v}»)`);
};

/** Escribe el bloque mezclado con lo que hubiera; valida antes de escribir. */
export function guardarOperacion(dataDir: string, cambio: Partial<Operacion>): Config {
  const file = join(dataDir, 'config.json'), actual: Config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const nuevo = {...actual, operacion: {...(objeto(actual.operacion) ? actual.operacion : {}), ...cambio}};
  validarOperacion(nuevo);
  mkdirSync(dataDir, {recursive: true});
  writeFileSync(file, JSON.stringify(nuevo, null, 2) + '\n');
  return nuevo;
}

/** `nomos operacion [--presente si|no] [--decide-por-mi si|no] [--juez worker|director|nadie]`: sin opciones, en frases. */
export function operacionCli(argv: string[]): boolean {
  const uso = 'Uso: nomos operacion [--presente si|no] [--decide-por-mi si|no] [--juez worker|director|nadie]\nEjemplo: nomos operacion --presente no --juez director';
  const {values, positionals} = opciones({args: argv, allowPositionals: true, options: {data: {type: 'string'},
    presente: {type: 'string'}, 'decide-por-mi': {type: 'string'}, juez: {type: 'string'}}}, uso);
  if (positionals.length !== 1 || positionals[0] !== 'operacion') throw new Error(uso);
  const dataDir = resolve(values.data ?? '.nomos'), cambio: Partial<Operacion> = {};
  if (values.presente !== undefined) cambio.presente = siNo(values.presente, '--presente');
  if (values['decide-por-mi'] !== undefined) cambio.decidePorMi = siNo(values['decide-por-mi'], '--decide-por-mi');
  if (values.juez !== undefined) {
    if (!juecesDeArte.includes(values.juez as JuezDeArte)) throw new Error(`Uso: --juez ${juecesDeArte.join('|')} (no «${values.juez}»)`);
    cambio.juezDeArte = values.juez as JuezDeArte;
  }
  const file = join(dataDir, 'config.json');
  const config = Object.keys(cambio).length ? guardarOperacion(dataDir, cambio) : existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  validarOperacion(config);
  console.log(frasesOperacion(config).join('\n'));
  return true;
}

export type Io = {entrada: NodeJS.ReadableStream; salida: NodeJS.WritableStream; interactivo: boolean};
const terminal = (): Io => ({entrada: process.stdin, salida: process.stdout, interactivo: !!process.stdin.isTTY && !!process.stdout.isTTY});

/**
 * Al crear el proyecto (`nomos nuevo`, `jam init` o el primer `start` sin config.json): «¿Vas a estar delante mientras trabaja?»
 * y, si no, «¿Decido yo lo que se pueda decidir?»; escribe el bloque. Sin terminal interactiva no pregunta (valores por defecto)
 * y tampoco si el bloque ya existe. Devuelve lo escrito o null.
 */
export async function preguntarOperacion(dataDir: string, io: Io = terminal()): Promise<Partial<Operacion> | null> {
  const file = join(dataDir, 'config.json');
  if (!io.interactivo) return null;
  try { if (existsSync(file) && objeto(JSON.parse(readFileSync(file, 'utf8')).operacion)) return null; } catch { return null; }
  const {createInterface} = await import('node:readline');
  // el iterador guarda las líneas que llegan antes de preguntar (respuestas pegadas o por tubería)
  const rl = createInterface({input: io.entrada, terminal: false}), lineas = rl[Symbol.asyncIterator]();
  const pregunta = async (texto: string): Promise<boolean> => {
    for (;;) {
      io.salida.write(`${texto} (si/no) `);
      const r = await lineas.next();
      if (r.done) throw new Error('Sin respuesta: quedan los valores por defecto (nomos operacion los cambia)');
      try { return siNo(String(r.value).trim(), texto); } catch { io.salida.write('Responde si o no.\n'); }
    }
  };
  try {
    const presente = await pregunta('¿Vas a estar delante mientras trabaja?');
    const cambio: Partial<Operacion> = presente ? {presente} : {presente, decidePorMi: await pregunta('¿Decido yo lo que se pueda decidir?')};
    guardarOperacion(dataDir, cambio);
    return cambio;
  } finally { rl.close(); }
}
