import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** El motor de un proyecto: `.uproject` en la raíz → Unreal; `ProjectSettings/ProjectVersion.txt` → Unity. */
export type Motor = 'unreal' | 'unity';

export function motorDe(proyecto: string): Motor | null {
  try { if (readdirSync(proyecto).some(f => f.toLowerCase().endsWith('.uproject'))) return 'unreal'; } catch { return null; }
  return versionUnity(proyecto) !== null ? 'unity' : null;
}

/** La línea `m_EditorVersion` de ProjectVersion.txt. */
export function versionUnity(proyecto: string): string | null {
  try { return /^m_EditorVersion:\s*(\S+)/m.exec(readFileSync(join(proyecto, 'ProjectSettings', 'ProjectVersion.txt'), 'utf8'))?.[1] ?? null; }
  catch { return null; }
}
