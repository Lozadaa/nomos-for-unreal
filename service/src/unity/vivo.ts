import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { WarmResult } from '../editor/caliente.ts';
import { encolar, latidoVivo, pasoRegistrado, runEnMarcha } from '../editor/vivo.ts';
import { motorDe } from '../motor.ts';
import { MAX_TEXTO } from '../vivo/toques.ts';
import { assetsCli, importarAsset } from './assets.ts';
import { instalarPaquete, paquetesCli } from './paquetes.ts';

/**
 * Un paso en vivo en el editor de Unity de la persona. Unity no tiene Python: el paso es un script de editor en C#
 * (`public static class Paso` con `public static void Ejecutar()`) que se copia a `Assets/Editor/NomosPasos/` con la
 * clase renombrada a `Paso_<id>`; el paquete com.nomos.live lo compila, lo ejecuta dentro de un grupo de Undo y lo borra.
 */
export const vivoDirUnity = (proyecto: string) => join(proyecto, 'Library', 'NomosVivo');
const clasePaso = /\bclass\s+Paso\b/;

export async function pasoUnity(proyecto: string, script: string, paso: {runId: string; texto: string},
  opts: {timeoutMs?: number} = {}): Promise<WarmResult> {
  const dir = vivoDirUnity(proyecto);
  if (!latidoVivo(dir)) throw new Error('editor_cerrado');
  const codigo = readFileSync(script, 'utf8');
  if (!clasePaso.test(codigo) || !/\bstatic\s+void\s+Ejecutar\s*\(\s*\)/.test(codigo))
    throw new Error('El paso tiene que declarar `public static class Paso` con `public static void Ejecutar()`');
  const id = randomUUID().replace(/-/g, ''), clase = `Paso_${id}`, carpeta = join(proyecto, 'Assets', 'Editor', 'NomosPasos');
  const cs = join(carpeta, `${clase}.cs`);
  mkdirSync(carpeta, {recursive: true});
  writeFileSync(cs, codigo.replace(clasePaso, `class ${clase}`));
  try {
    return await encolar(dir, {id, clase, runId: paso.runId, texto: paso.texto.slice(0, MAX_TEXTO)}, opts.timeoutMs ?? 10 * 60_000);
  } catch (error) {
    // editor cerrado o sin respuesta: el .cs no se queda rompiendo el proyecto (con éxito o error lo borra el paquete)
    for (const f of [cs, `${cs}.meta`]) rmSync(f, {force: true});
    throw error;
  }
}

/** Lo que la persona lee de cada error de una prueba. */
const PRUEBA_ERRORES: Record<string, string> = {
  ya_en_play: 'Unity ya está en Play: no te saco de ahí. Prueba cuando salgas.',
  no_compila: 'El proyecto no compila: arregla los errores de la consola antes de probar.',
  editor_cerrado: 'Unity está cerrado: ábrelo con el proyecto y vuelve a probar.',
  vivo_timeout: 'Unity no terminó la prueba a tiempo.',
};

/**
 * `nomos unity probar`: el editor entra en Play unos segundos, recoge los errores de consola, mira si están los objetos,
 * captura y sale (NomosProbar). Se registra como un paso (`prueba: true`) cuyo hash es el de «prueba:<id>», así nunca
 * da paso_repetido. Termina con una línea JSON; exit 1 si no es ok.
 */
export async function probarUnity(dataDir: string, proyecto: string, opts: {segundos: number; objetos: string[]; tarea?: string}): Promise<void> {
  const id = randomUUID().replace(/-/g, ''), texto = `Pruebo el juego ${opts.segundos} s`, limiteMs = opts.segundos * 1000 + 3 * 60_000;
  await pasoRegistrado(dataDir, {texto, hash: createHash('sha256').update(`prueba:${id}`).digest('hex'), tarea: opts.tarea, limiteMs, extra: {prueba: true},
    cerrar: (r, error) => {
      const fallo = error ?? (r && typeof r.error === 'string' ? r.error : r ? null : 'error');
      if (fallo) { console.error(PRUEBA_ERRORES[fallo] ?? fallo); return {estado: 'error', registro: {error: fallo}, linea: {ok: false, error: fallo}, ok: false}; }
      const errores = Array.isArray(r!.errores) ? (r!.errores as unknown[]).map(String) : [];
      const objetos = (r!.objetos && typeof r!.objetos === 'object' ? r!.objetos : {}) as Record<string, boolean>;
      const ok = errores.length === 0 && Object.values(objetos).every(v => v === true);
      const captura = typeof r!.captura === 'string' ? {captura: r!.captura} : {};
      return {estado: 'hecho', registro: {ok, errores, objetos, ...captura},
        linea: {ok, prueba: true, ms: typeof r!.ms === 'number' ? r!.ms : 0, errores, objetos, ...captura}, ok};
    }},
    () => encolar(vivoDirUnity(proyecto), {id, tipo: 'prueba', segundos: opts.segundos, objetos: opts.objetos,
      runId: runEnMarcha(dataDir, opts.tarea), texto}, limiteMs));
}

/** `nomos unity paso ARCHIVO.cs --texto "…" [--proyecto CARPETA] [--timeout S] [--tarea ID]`
 *  y `nomos unity probar [--segundos N] [--objeto RUTA]… [--tarea ID] [--proyecto CARPETA]`. */
export async function unityCli(argv: string[]): Promise<boolean> {
  const conValor = ['--data', '--texto', '--proyecto', '--timeout', '--tarea', '--segundos', '--objeto'];
  if (argv.find((arg, i) => !arg.startsWith('--') && !conValor.includes(argv[i - 1] ?? '')) !== 'unity') return false;
  const {values, positionals} = parseArgs({args: argv, allowPositionals: true, options: {data: {type: 'string'}, texto: {type: 'string'},
    proyecto: {type: 'string'}, timeout: {type: 'string'}, tarea: {type: 'string'}, repetir: {type: 'boolean'},
    segundos: {type: 'string'}, objeto: {type: 'string', multiple: true}, json: {type: 'boolean'}, si: {type: 'boolean'}, quitar: {type: 'boolean'}}});
  const [, action, file, ...extra] = positionals;
  // paquetes gratis de GitHub del catálogo curado (unity/paquetes.ts)
  if (action === 'paquetes' || action === 'paquete') {
    if (action === 'paquetes' ? file !== undefined : !file || extra.length)
      throw new Error('Uso: nomos unity paquetes [--json] | nomos unity paquete "<nombre>" [--si] [--quitar] [--tarea ID] [--proyecto CARPETA]');
    const proyecto = resolve(values.proyecto ?? process.cwd());
    if (action === 'paquetes') paquetesCli(proyecto, !!values.json);
    else await instalarPaquete(resolve(values.data ?? '.nomos'), proyecto, file!, {si: values.si, quitar: values.quitar, tarea: values.tarea});
    return true;
  }
  // los assets de la Asset Store que ya están en la caché de Unity (unity/assets.ts)
  if (action === 'assets' || action === 'importar') {
    if (action === 'assets' ? file !== undefined : !file || extra.length)
      throw new Error('Uso: nomos unity assets [--json] | nomos unity importar "<nombre>" [--si] [--tarea ID] [--proyecto CARPETA]');
    const proyecto = resolve(values.proyecto ?? process.cwd()), dataDir = resolve(values.data ?? '.nomos');
    if (action === 'assets') assetsCli(dataDir, proyecto, !!values.json);
    else await importarAsset(dataDir, proyecto, file!, {si: values.si, tarea: values.tarea, repetir: values.repetir});
    return true;
  }
  if (action === 'probar') {
    const segundos = values.segundos === undefined ? 5 : Number(values.segundos);
    if (file || !Number.isInteger(segundos) || segundos < 2 || segundos > 30)
      throw new Error('Uso: nomos unity probar [--segundos N (2 a 30, 5 por defecto)] [--objeto RUTA]… [--tarea ID] [--proyecto CARPETA]');
    const proyecto = resolve(values.proyecto ?? process.cwd());
    if (motorDe(proyecto) !== 'unity') throw new Error(`${proyecto} no es un proyecto de Unity (falta ProjectSettings/ProjectVersion.txt); usa --proyecto`);
    await probarUnity(resolve(values.data ?? '.nomos'), proyecto, {segundos, objetos: values.objeto ?? [], tarea: values.tarea});
    return true;
  }
  if (action !== 'paso' || !file || extra.length || !values.texto?.trim())
    throw new Error('Uso: nomos unity paso ARCHIVO.cs --texto "<qué hace, 120 caracteres como mucho>" [--proyecto CARPETA] [--timeout S]'
      + ' (--texto es obligatorio: la persona lo lee en el cursor)');
  const proyecto = resolve(values.proyecto ?? process.cwd());
  if (motorDe(proyecto) !== 'unity') throw new Error(`${proyecto} no es un proyecto de Unity (falta ProjectSettings/ProjectVersion.txt); usa --proyecto`);
  // un paso nunca termina en silencio ni se repite a ciegas (pasoRegistrado)
  const dataDir = resolve(values.data ?? '.nomos'), texto = values.texto.trim(), limiteMs = values.timeout ? Number(values.timeout) * 1000 : 10 * 60_000;
  await pasoRegistrado(dataDir, {texto, script: resolve(file), tarea: values.tarea, repetir: values.repetir, limiteMs},
    () => pasoUnity(proyecto, resolve(file), {runId: runEnMarcha(dataDir, values.tarea), texto}, {timeoutMs: limiteMs}));
  return true;
}
