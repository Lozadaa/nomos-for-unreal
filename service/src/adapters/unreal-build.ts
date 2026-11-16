import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { defaultUnrealCmd } from './unreal-cmd.ts';
import { quote, runLogged } from './process.ts';
import { cerrarEditorPropio } from '../editor/propio.ts';

/** `cerrarEditor`: en pruebas, el cierre del editor propio falso (por defecto `cerrarEditorPropio`). */
export type BuildOpts = {bin?: string | null; baseArgs?: string[]; engineDir?: string; timeoutMs?: number;
  cerrarEditor?: (uproject: string) => Promise<number>};
export type BuildResult = {ok: boolean; log: string; errors: string[]};

/** Máquina y reglas: con cualquier UnrealEditor del mismo motor abierto (también de otra copia) UBT dice «Unable to build
 *  while Live Coding is active»; esta bandera lo salta. Va en toda compilación de Nomos, y en RunUAT vía `-ubtargs`. */
export const sinLiveCoding = '-NoHotReloadFromIDE';

/** Carpeta `Engine` a partir de la ruta de UnrealEditor-Cmd.exe (`Engine/Binaries/Win64/...`). */
export const engineDirOf = (cmdPath: string | null | undefined) => resolve(dirname(cmdPath || defaultUnrealCmd), '..', '..');
// MSVC «x.cpp(12): error C2065», enlazador «error LNK2019» y UBT «Error: …»; nunca «0 error(s)»
// hito 7: el cook falla con «LogX: Error: …» (no el eco del resumen, «LogInit: Display: …»), «Cook failed.» y el ExitCode de UAT
export const errorLines = (log: string) => log.split(/\r?\n/).filter(line => /(: error |\berror [A-Z]+\d+|^\s*error:)/i.test(line)
  || /^Log\w+: Error: |^Cook failed\.?$|ExitCode=\d+ \(Error_/.test(line));

const binOf = (script: string, opts: BuildOpts) => {
  const bin = opts.bin || join(opts.engineDir ?? engineDirOf(null), 'Build', 'BatchFiles', script);
  if (!existsSync(bin)) throw new Error('unreal_missing');
  return bin;
};

async function run(script: string, args: string[], opts: BuildOpts, timeoutMs: number) {
  const bin = binOf(script, opts);
  const {exitCode, log} = await runLogged(bin, [...(opts.baseArgs ?? []).map(quote), ...args.map(quote)], {timeoutMs: opts.timeoutMs ?? timeoutMs});
  return {exitCode, log: `> ${script} ${args.join(' ')}\n${log}`};
}

/** Compila el target de editor del proyecto (Build.bat); 20 min por defecto. Antes cierra el editor que Nomos dejó abierto
 *  sobre esta copia (LNK1104 sobre su DLL); el de la persona y los de otras copias siguen abiertos. */
export async function buildEditorTarget(uproject: string, opts: BuildOpts = {}): Promise<BuildResult> {
  const name = basename(uproject, '.uproject');
  binOf('Build.bat', opts);  // sin motor no se cierra nada
  const cerrados = await (opts.cerrarEditor ?? cerrarEditorPropio)(uproject);
  const {exitCode, log} = await run('Build.bat',
    [`${name}Editor`, 'Win64', 'Development', `-Project=${uproject}`, '-WaitMutex', '-FromMsBuild', sinLiveCoding], opts, 20 * 60_000);
  const aviso = cerrados ? `Nomos cerró ${cerrados} editor${cerrados > 1 ? 'es' : ''} de esta copia antes de compilar\n` : '';
  return {ok: exitCode === 0, log: aviso + log, errors: errorLines(log)};
}

/** Empaqueta con RunUAT BuildCookRun en `outDir`; 40 min por defecto. UAT compila el juego: también sin Live Coding. */
export async function buildCookRun(uproject: string, outDir: string, opts: BuildOpts = {}, maps: string[] = []): Promise<BuildResult & {exePath?: string}> {
  // hito 7: el mapa del recorrido se cocina explícitamente; si no está en la lista del proyecto, el juego no puede entrar
  const {exitCode, log} = await run('RunUAT.bat', ['BuildCookRun', `-project=${uproject}`, '-platform=Win64', ...(maps.length ? [`-map=${maps.join('+')}`] : []),
    '-clientconfig=Development', '-build', '-cook', '-stage', '-pak', '-archive', `-archivedirectory=${outDir}`, '-unattended',
    `-ubtargs=${sinLiveCoding}`], opts, 40 * 60_000);
  const windows = join(outDir, 'Windows');
  const exe = existsSync(windows) ? readdirSync(windows).find(name => name.toLowerCase().endsWith('.exe')) : undefined;
  return {ok: exitCode === 0, log, errors: errorLines(log), ...(exe ? {exePath: join(windows, exe)} : {})};
}
