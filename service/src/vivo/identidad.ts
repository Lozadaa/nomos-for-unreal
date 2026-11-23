/** Nombre y color fijos de cada agente: salen del id de su run, así el cursor de un agente no cambia entre peticiones. */
export const nombres: readonly string[] = ['Ada', 'Bruno', 'Carla', 'Dario', 'Elena', 'Fabio', 'Gala', 'Hugo', 'Irene', 'Jaime', 'Lara', 'Mateo',
  'Nora', 'Omar', 'Paula', 'Quique', 'Rita', 'Saul', 'Tania', 'Ugo', 'Vera', 'Walter', 'Ximena', 'Yago'];
/** El primero es del director; los demás se leen sobre fondo claro y oscuro. */
export const colores: readonly string[] = ['#F5A623', '#4A90E2', '#50C878', '#E05A9C', '#9B6BF2', '#2BB5B8', '#E8654A', '#8FB339'];

/** FNV-1a de 32 bits. */
function hash(texto: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
const esDirector = (run: {taskId: string; role?: string}) => run.taskId === 'director' || run.role === 'director';

export function nombreDe(run: {id: string; taskId: string; role: string}): string {
  return esDirector(run) ? 'Director' : nombres[hash(run.id) % nombres.length];
}
export function colorDe(run: {id: string; taskId: string}): string {
  return esDirector(run) ? colores[0] : colores[1 + hash(run.id) % (colores.length - 1)];
}
