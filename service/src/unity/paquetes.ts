import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { writeAtomic } from '../atomic.ts';
import { pasoRegistrado } from '../editor/vivo.ts';
import { nomosSkills } from '../skills-install.ts';
import { slug } from './assets.ts';

/**
 * Paquetes gratis de GitHub / OpenUPM del catálogo curado (`skills/nomos/references/paquetes-unity.md`). A diferencia de la
 * Asset Store, instalarlos sí se automatiza: es una línea en `Packages/manifest.json` con una URL de git. Solo las filas
 * `instalable`, y siempre tras preguntar a la persona (`--si`).
 */
export type Paquete = {nombre: string; para: string; paquete: string | null; url: string | null; licencia: string; cambio: string; estado: string;
  instalable: boolean; instalado: boolean; requiere: string[]; propia: boolean};

export const catalogoPaquetes = (archivo = process.env.NOMOS_PAQUETES ?? join(nomosSkills, 'nomos', 'references', 'paquetes-unity.md')) => archivo;

const manifestDe = (proyecto: string) => join(proyecto, 'Packages', 'manifest.json');
function leerManifest(proyecto: string): {dependencies?: Record<string, string>} | null {
  try { return JSON.parse(readFileSync(manifestDe(proyecto), 'utf8')); } catch { return null; }
}

/**
 * Las filas de la primera tabla del catálogo (la de GitHub), con `instalado` según el manifest del proyecto. La octava
 * columna, opcional, es `Requiere`: nombres de otras filas, separados por comas, que se instalan con esta (Unity no resuelve
 * dependencias de git entre paquetes de git). Una fila cuyo «Para qué» acaba en «; propia» es una biblioteca de la casa.
 */
export function listarPaquetes(proyecto: string, archivo = catalogoPaquetes()): Paquete[] {
  const deps = leerManifest(proyecto)?.dependencies ?? {};
  const lineas = readFileSync(archivo, 'utf8').split(/\r?\n/), inicio = lineas.findIndex(l => l.startsWith('| Nombre | Para qué | Paquete |'));
  const filas: Paquete[] = [];
  for (const l of lineas.slice(inicio + 2)) {
    if (!l.startsWith('|')) break;
    const [nombre, para, paquete, url, licencia, cambio, estado, requiere] = l.split('|').slice(1, -1).map(c => c.trim());
    const vacio = (c: string) => c === '—' || c === '' ? null : c;
    const p = vacio(paquete), u = vacio(url);
    filas.push({nombre, para, paquete: p, url: u, licencia, cambio, estado, instalable: estado === 'instalable' && !!p && !!u?.startsWith('https://github.com/'),
      instalado: !!p && p in deps, requiere: (vacio(requiere ?? '') ?? '').split(',').map(c => c.trim()).filter(Boolean), propia: /;\s*propia$/.test(para)});
  }
  return filas;
}

export function buscarPaquete(lista: Paquete[], nombre: string): Paquete | undefined {
  const q = slug(nombre);
  return lista.find(p => slug(p.nombre) === q || (p.paquete && slug(p.paquete) === q));
}

/** La frase del brief sobre las bibliotecas de la casa; vacía si el catálogo no trae ninguna. */
export function lineaPropias(lista: Paquete[]): string {
  const propias = lista.filter(p => p.propia);
  return propias.length ? ` Bibliotecas propias: ${propias.map(p => `${p.nombre} (${p.instalado ? 'instalada' : 'sin instalar'})`).join(', ')}.`
    + ` Antes de elegir una fuente o escribir UI, instálalas (pregunta) y lee ${propias.map(p => `\`references/biblioteca-${slug(p.nombre)}.md\``).join(' y ')}.` : '';
}

/** `nomos unity paquetes [--json]`. */
export function paquetesCli(proyecto: string, json: boolean): void {
  const lista = listarPaquetes(proyecto);
  if (json) { console.log(JSON.stringify(lista)); return; }
  for (const p of lista) console.log(`${p.nombre} · ${p.para} · ${p.instalado ? 'instalado' : p.estado}`);
}

/**
 * `nomos unity paquete "<nombre>" [--si] [--quitar]`: añade (o quita) su línea en `Packages/manifest.json` como un paso; Unity
 * lo resuelve al volver al editor. Sin --si: pide_permiso. Deshacer es `--quitar` (el botón «Deshacer» del chat no lo cubre).
 */
export async function instalarPaquete(dataDir: string, proyecto: string, nombre: string, opts: {si?: boolean; quitar?: boolean; tarea?: string} = {}): Promise<void> {
  const fallo = (linea: object, frase: string) => { console.error(frase); console.log(JSON.stringify(linea)); process.exitCode = 1; };
  const lista = listarPaquetes(proyecto), p = buscarPaquete(lista, nombre);
  if (!p) return fallo({ok: false, error: 'paquete_desconocido'}, `«${nombre}» no está en el catálogo (\`nomos unity paquetes\`).`);
  if (!existsSync(manifestDe(proyecto))) return fallo({ok: false, error: 'sin_manifest'}, `No encuentro ${manifestDe(proyecto)}.`);
  if (!opts.quitar && !p.instalable) return fallo({ok: false, error: 'no_instalable', estado: p.estado}, `${p.nombre} no se instala desde aquí: ${p.estado}.`);
  // Lo que requiere y aún falta se instala en el mismo paso; quitar no arrastra a los requeridos (otro paquete puede usarlos).
  const faltan = opts.quitar ? [] : p.requiere.map(n => buscarPaquete(lista, n)).filter((r): r is Paquete => !!r && r.instalable && !r.instalado);
  if (!opts.quitar && p.instalado && !faltan.length) { console.log(JSON.stringify({ok: true, paquete: p.paquete, ya: true})); return; }
  if (!opts.si) return fallo({ok: false, error: 'pide_permiso'}, `Pregunta a la persona antes de ${opts.quitar ? 'quitar' : 'instalar'} ${p.nombre} (bloque \`opciones\`) y repite con --si.`);
  const texto = `${opts.quitar ? 'Quito' : 'Instalo'} el paquete ${p.nombre}`;
  await pasoRegistrado(dataDir, {texto, hash: createHash('sha256').update(`paquete:${opts.quitar ? '-' : '+'}${p.paquete}:${Date.now()}`).digest('hex'), tarea: opts.tarea, limiteMs: 60_000,
    cerrar: (r, error) => error ? {estado: 'error', registro: {error}, linea: {ok: false, error}, ok: false}
      : {estado: 'hecho', registro: {}, linea: {ok: true, paquete: p.paquete, [opts.quitar ? 'quitado' : 'instalado']: p.nombre, url: p.url,
        ...(faltan.length ? {requiere: faltan.map(r => r.nombre)} : {})}, ok: true}},
    async () => {
      const m = leerManifest(proyecto);
      if (!m) throw new Error('sin_manifest');
      m.dependencies ??= {};
      if (opts.quitar) delete m.dependencies[p.paquete!];
      else for (const x of [...faltan, p]) m.dependencies[x.paquete!] = x.url!;
      writeAtomic(manifestDe(proyecto), JSON.stringify(m, null, 2) + '\n');
      return {ok: true, salida: '', error: null} as any;
    });
}
