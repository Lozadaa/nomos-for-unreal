import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { WarmResult } from '../editor/caliente.ts';
import { encolar, latidoVivo, pasoRegistrado, runEnMarcha } from '../editor/vivo.ts';
import { motorDe } from '../motor.ts';
import { MAX_TEXTO } from '../vivo/toques.ts';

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

/** `nomos unity paso ARCHIVO.cs --texto "…" [--proyecto CARPETA] [--timeout S] [--tarea ID]`. */
export async function unityCli(argv: string[]): Promise<boolean> {
  const conValor = ['--data', '--texto', '--proyecto', '--timeout', '--tarea'];
  if (argv.find((arg, i) => !arg.startsWith('--') && !conValor.includes(argv[i - 1] ?? '')) !== 'unity') return false;
  const {values, positionals} = parseArgs({args: argv, allowPositionals: true, options: {data: {type: 'string'}, texto: {type: 'string'},
    proyecto: {type: 'string'}, timeout: {type: 'string'}, tarea: {type: 'string'}, repetir: {type: 'boolean'}}});
  const [, action, file, ...extra] = positionals;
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
