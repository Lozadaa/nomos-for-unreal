/**
 * Toques: lo que cada agente acaba de tocar en un editor. Son efímeros (cientos por minuto) y no van a la tabla
 * `events`: viven en memoria del proceso y el editor de la persona los recoge con una petición larga.
 */
export type ActorTocado = {ruta: string; etiqueta: string; centro: [number, number, number]; extension: [number, number, number]};
export type Toque = {n: number; runId: string; nivel: string; texto: string; actores: ActorTocado[]; mas: number; en: string};
export const MAX_ACTORES = 50, MAX_TEXTO = 120, MEMORIA = 200, ESPERA_MAX_MS = 25_000;

const memoria: Toque[] = [];
let ultimo = 0;
const esperas = new Set<() => void>();

export function publicar(t: Omit<Toque, 'n' | 'en'>): number {
  const toque: Toque = {...t, n: ++ultimo, texto: t.texto.slice(0, MAX_TEXTO), actores: t.actores.slice(0, MAX_ACTORES),
    mas: t.mas + Math.max(0, t.actores.length - MAX_ACTORES), en: new Date().toISOString()};
  memoria.push(toque);
  if (memoria.length > MEMORIA) memoria.splice(0, memoria.length - MEMORIA);
  for (const avisa of esperas) avisa();
  return toque.n;
}

/** Los toques posteriores a `n`; si no hay, espera hasta el siguiente `publicar` o `esperaMs`. Un `n` mayor que el último
 *  (el servicio se reinició y la cuenta volvió a 0) cuenta como «desde ahora»: devuelve el `n` actual para resincronizar. */
export function desde(n: number, esperaMs: number): Promise<{n: number; toques: Toque[]}> {
  const base = Math.min(n, ultimo);
  const lote = () => ({n: ultimo, toques: memoria.filter(t => t.n > base)});
  if (ultimo > base || esperaMs <= 0) return Promise.resolve(lote());
  return new Promise(resolve => {
    const fin = () => { clearTimeout(plazo); esperas.delete(fin); resolve(lote()); };
    const plazo = setTimeout(fin, Math.min(esperaMs, ESPERA_MAX_MS));
    plazo.unref();
    esperas.add(fin);
  });
}

/** Al parar el servicio: nadie se queda colgado 25 s. */
export function soltarEsperas(): void {
  for (const fin of [...esperas]) fin();
}
