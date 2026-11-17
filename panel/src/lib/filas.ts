import type { Area, Task } from '@/lib/tasks'
import { duracion, sinIso } from '@/lib/time'
import type { Peer, PeerTask, Team } from '@/views/Equipo'

/** Lo que el product owner lee de cada tarea, sin nombres internos. */
export const categoria: Record<Area, string> = {
  gameplay: 'Jugabilidad', ui: 'Interfaz', vfx: 'Efectos', camara: 'Cámara', ia: 'IA', escenarios: 'Escenarios', assets: 'Recursos',
  animacion: 'Animación', audio: 'Sonido', qa: 'Pruebas', builds: 'Builds',
}

/** Fase 1 post-jam: la presencia la calcula el servicio (`GET /team`: `estado` y `haciendo` por persona). */
export type Estado = 'trabajando' | 'conectado' | 'ausente'
export type Haciendo = { taskId: string; titulo: string; ahora: string }

export interface Persona { id: string; nombre: string; github?: string | null; frente?: string; yo: boolean
  /** ISO de su última señal (tarjeta de equipo); sin dato, null. */ visto: string | null
  /** Lo que da el servicio; un Nomos viejo no lo manda y entonces se calcula con `visto`. */ estado?: Estado; haciendo?: Haciendo[]
  /** Su planificador está en pausa: «En pausa», nunca «Trabajando». */ pausado?: boolean }

/** Tú primero y después el resto del equipo; sin equipo, una sola persona. */
export function personas(team?: Team | null): Persona[] {
  const me = team?.me
  const yo: Persona = me ? { id: me.id, nombre: me.name, github: me.github, frente: me.frente, yo: true, visto: null, estado: me.estado, haciendo: me.haciendo, pausado: me.pausado }
    : { id: 'yo', nombre: 'Tú', yo: true, visto: null }
  return [yo, ...(team?.peers ?? []).map((p: Peer) => ({ id: p.id, nombre: p.name, github: p.github, frente: p.frente, yo: false, visto: p.updatedAt ?? null,
    estado: p.estado, haciendo: p.haciendo, pausado: p.pausado }))]
}

const hace = (iso: string, now: number) => {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000))
  if (min < 60) return `Visto hace ${min} minutos`
  const h = Math.floor(min / 60)
  return h < 24 ? `Visto hace ${h} ${h === 1 ? 'hora' : 'horas'}` : `Visto hace ${Math.floor(h / 24)} días`
}
export const estadoTexto: Record<Estado, string> = { trabajando: 'Trabajando', conectado: 'Conectado', ausente: 'Ausente' }

/**
 * El `estado` del servicio manda (trabajando, conectado o ausente). Sin él: tú estás aquí y los demás, «Trabajando» si su
 * ficha se movió hace menos de 2 minutos; si no, «Visto hace N minutos».
 */
export function presencia(p: Persona, now = Date.now()): { estado: Estado; trabajando: boolean; texto: string; chip: string } {
  const estado: Estado = p.estado ?? (p.yo || p.visto && now - Date.parse(p.visto) < 2 * 60_000 ? 'trabajando' : 'ausente')
  const texto = estado === 'ausente' ? (p.visto ? hace(p.visto, now) : p.estado ? 'Ausente' : 'Sin señal todavía') : estadoTexto[estado]
  // el chip de su tarjeta: «En pausa» manda (Elsefall: decía «Trabajando» con el planificador parado y nada corriendo)
  const chip = p.pausado && estado !== 'ausente' ? 'En pausa' : texto
  return { estado: p.pausado && estado === 'trabajando' ? 'conectado' : estado, trabajando: !p.pausado && estado === 'trabajando', texto: chip, chip }
}

export type ClaseEstado = 'e-run' | 'e-rev' | 'e-toca' | 'e-cola' | 'e-ok' | 'e-mal'
export interface Fila {
  id: string; titulo: string; ahora: string; categoria: string; estado: { clase: ClaseEstado; texto: string }
  prioridad: number | null; dueno: Persona; minutos: number | null; previstos: number | null
  creada: string; abierta: boolean; que: string; task?: Task; ajena?: PeerTask
  /** Atascada: por qué, en una frase («No pudo preparar su copia de trabajo»); si no, null. */
  motivo: string | null
}

/** Estado de persona: lo que espera tu decisión primero; después atascos; después la etapa. */
export function estadoDe(t: { state: string; decisionId?: string | null; blockedReason?: string | null; failure?: unknown }, espera: boolean): Fila['estado'] {
  if (espera || t.decisionId) return { clase: 'e-toca', texto: 'Espera tu decisión' }
  if (t.failure || (t.blockedReason && t.state !== 'cerrando')) return { clase: 'e-mal', texto: 'Atascada' }
  switch (t.state) {
    case 'implementando': return { clase: 'e-run', texto: 'Implementando' }
    case 'revisando': return { clase: 'e-rev', texto: 'En revisión' }
    case 'probando': return { clase: 'e-rev', texto: 'Probando' }
    case 'integrando': return { clase: 'e-run', texto: 'Integrando' }
    case 'cerrando': return { clase: 'e-run', texto: 'Cerrando' }
    case 'done': return { clase: 'e-ok', texto: 'Hecha' }
    default: return { clase: 'e-cola', texto: 'En cola' }
  }
}

/** La sección «Qué» de la spec; si no la tiene, su primer párrafo. */
export function queSePidio(spec: string): string {
  const que = /^## Qué\s*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(spec)?.[1]?.trim()
  const texto = que || spec.replace(/^#.*$/gm, '').trim().split(/\n\s*\n/)[0]?.trim() || ''
  return texto.replace(/\s+/g, ' ')
}

const minutosEntre = (desde: string, hasta: number) => Math.max(0, Math.floor((hasta - Date.parse(desde)) / 60_000))

/** Las tareas de este Nomos (tuyas) y las de los demás del equipo, ya en filas. */
export function filas(tasks: Task[], team: Team | null | undefined, esperan: ReadonlySet<string>, now = Date.now()): Fila[] {
  const gente = personas(team)
  const yo = gente[0]
  const propias = tasks.filter((t) => !t.id.startsWith('tmp-')).map((t): Fila => {
    const minutos = t.startedAt ? minutosEntre(t.startedAt, t.state === 'done' ? Date.parse(t.closedAt ?? t.updatedAt) : now) : null
    return {
      id: t.id, titulo: t.title, ahora: sinIso(t.ahora ?? '', now), categoria: categoria[t.area] ?? t.area, estado: estadoDe(t, esperan.has(t.id)),
      prioridad: t.priority ? t.priority : null, dueno: yo, minutos, previstos: t.plannedMinutes ?? null,
      creada: t.createdAt, abierta: t.state !== 'done', que: queSePidio(t.spec), task: t,
      motivo: t.blockedReason && !t.decisionId ? t.motivo ?? 'Se quedó parada' : null,
    }
  })
  const ajenas = (team?.peers ?? []).flatMap((p) => p.tasks.map((t): Fila => ({
    id: `${p.id}:${t.id}`, titulo: t.title, ahora: sinIso(t.ahora ?? '', now), categoria: categoria[t.area as Area] ?? t.area, estado: estadoDe(t, false),
    prioridad: null, dueno: { ...gente.find((g) => g.id === p.id)!, github: t.ownerGithub ?? p.github }, minutos: null, previstos: null, creada: '', abierta: t.state !== 'done', que: '', ajena: t, motivo: null,
  })))
  return [...propias, ...ajenas]
}

/** Por prioridad (mayor primero, como arranca el planificador) y, a igual prioridad, la más antigua antes; sin prioridad al final. */
export function ordenar(lista: Fila[]): Fila[] {
  const clave = (f: Fila) => f.prioridad ?? -Infinity
  return [...lista].sort((a, b) => clave(b) - clave(a) || (a.creada || '￿').localeCompare(b.creada || '￿'))
}

/** P1, P2, P3 según el puesto de su prioridad entre las que hay (P1 la más alta); sin prioridad, null. */
export function niveles(lista: Fila[]): Map<number, 1 | 2 | 3> {
  const distintas = [...new Set(lista.map((f) => f.prioridad).filter((p): p is number => p !== null))].sort((a, b) => b - a)
  return new Map(distintas.map((p, i) => [p, Math.min(3, i + 1) as 1 | 2 | 3]))
}

/**
 * «40 de 90 min», «130 de 90 min» (pasada) o, pasadas tres horas, «26 h» (la barra y el color dicen que se pasó);
 * sin previsión, «40 min», «2 h 10 min», «3 días». La barra en proporción.
 */
export function tiempo(f: Pick<Fila, 'minutos' | 'previstos'>): { texto: string; largo: string; pasa: boolean; pct: number } {
  const min = f.minutos ?? 0
  if (!f.previstos) return { texto: duracion(min), largo: `${duracion(min)}, sin tiempo previsto`, pasa: false, pct: 0 }
  const corto = min < 180
  return { texto: corto ? `${min} de ${f.previstos} min` : duracion(min), largo: corto ? `${min} de ${f.previstos} minutos previstos` : `${duracion(min)} de ${duracion(f.previstos)} previstos`,
    pasa: min > f.previstos, pct: Math.min(100, (min / f.previstos) * 100) }
}

/** Filtro del buscador: título, qué se pidió, frase de ahora, categoría e identificador. */
export const coincide = (f: Fila, q: string) => {
  const t = q.trim().toLowerCase()
  return !t || [f.titulo, f.que, f.ahora, f.categoria, f.id, f.task?.spec ?? ''].some((v) => v.toLowerCase().includes(t))
}
