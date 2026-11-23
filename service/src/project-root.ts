import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { motorDe, versionUnity } from './motor.ts';

const fold=(value: string)=>process.platform==='win32' ? value.toLowerCase() : value;
async function commonDir(dir: string): Promise<string | undefined> {
  return new Promise(accept=>execFile('git',['-C',dir,'rev-parse','--git-common-dir'],{windowsHide:true},(error,stdout)=>{
    if (error) return accept(undefined);
    try {accept(fold(realpathSync(resolve(dir,stdout.trim()))));} catch {accept(undefined);}
  }));
}
export async function requireGameProject(projectDir: string): Promise<void> {
  const own=resolve(import.meta.dirname,'../..');
  const target=realpathSync(projectDir);
  if (fold(target)===fold(realpathSync(own))) throw new Error('invalid_nomos_project');
  const [projectGit,ownGit]=await Promise.all([commonDir(target),commonDir(own)]);
  // hito 30: Nomos embebido (`<juego>/Tools/Nomos`) comparte Git con el juego y es válido
  const inside=relative(target,realpathSync(own)), embedded=!!inside && !inside.startsWith('..') && !isAbsolute(inside);
  if (projectGit && projectGit===ownGit && !embedded) throw new Error('invalid_nomos_project');
  // vivo: en Unity este plan solo cubre trabajar en vivo con el director; los workers en worktree son de Unreal
  if (motorDe(target)==='unity') throw new Error('solo_unreal');
  if (!readdirSync(target,{withFileTypes:true}).some(e=>e.isFile() && e.name.toLowerCase().endsWith('.uproject')))
    throw new Error('invalid_unreal_project');
}

export type ProjectInfo = { name: string; uproject: string; motor: 'unreal'; version: string | null }
  | { name: string; uproject: null; motor: 'unity'; version: string } | null;

/** Busca un .uproject en la carpeta de datos y, si no hay, en su padre; sin él, un proyecto de Unity en el padre. */
export function projectInfo(dataDir: string | undefined): ProjectInfo {
  if (!dataDir) return null;
  for (const dir of [dataDir, dirname(dataDir)]) {
    try {
      const file = readdirSync(dir).filter(name => name.endsWith('.uproject')).sort()[0];
      if (file) {
        let version: string | null = null;
        try { version = JSON.parse(readFileSync(resolve(dir, file), 'utf8')).EngineAssociation ?? null; } catch { /* .uproject ilegible */ }
        return { name: file.slice(0, -'.uproject'.length), uproject: file, motor: 'unreal', version };
      }
    } catch { /* carpeta ilegible: se prueba la siguiente */ }
  }
  const unity = versionUnity(dirname(dataDir));
  return unity ? { name: basename(resolve(dirname(dataDir))), uproject: null, motor: 'unity', version: unity } : null;
}
