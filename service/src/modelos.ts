import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from './atomic.ts';
import { readConfig, roleModel } from './config.ts';
import { modelosPermitidos, validarModelo } from './operacion.ts';

/** Quién se elige en la ventana: el orquestador (chat principal, rol `director`) y el agente de cada tarea (`implementacion`). */
const ROLES = {orquestador: 'director', tarea: 'implementacion'} as const;
export type Modelos = {permitidos: string[]; orquestador: string; tarea: string};

/** Con qué modelo arranca el próximo turno de cada uno, y entre cuáles se puede elegir. */
export function modelosDe(dataDir: string): Modelos {
  const config = readConfig(dataDir);
  return {permitidos: modelosPermitidos(config), orquestador: roleModel(config, ROLES.orquestador), tarea: roleModel(config, ROLES.tarea)};
}

/** Guarda la elección en `config.json` (`models.director`, `models.implementacion`); vale desde el siguiente turno. */
export function ponerModelos(dataDir: string, cambio: {orquestador?: unknown; tarea?: unknown}): Modelos {
  readConfig(dataDir);   // un config.json roto se dice antes de escribir encima
  const file = join(dataDir, 'config.json');
  const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown> : {};
  const models = {...(config.models as Record<string, string> | undefined)};
  let alguno = false;
  for (const [quien, rol] of Object.entries(ROLES)) {
    const modelo = cambio[quien as keyof typeof ROLES];
    if (modelo === undefined) continue;
    validarModelo(modelo, config, quien);
    models[rol] = modelo as string;
    alguno = true;
  }
  if (!alguno) throw new Error('invalid_modelos');
  writeAtomic(file, JSON.stringify({...config, models}, null, 2) + '\n');
  return modelosDe(dataDir);
}
