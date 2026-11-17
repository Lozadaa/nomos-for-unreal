import type { Task } from '@/lib/tasks'

/** Lo mínimo de una tarea para las cifras de Inicio; `owner` es la persona (en equipo) y `persona` la sustituye si viene. */
/** Las hechas cuentan por `closedAt` (fecha del cierre), nunca por `updatedAt`: cualquier cambio posterior lo mueve. */
export type TareaCifra = Pick<Task, 'state'> & Partial<Pick<Task, 'owner' | 'decisionId' | 'plannedMinutes' | 'startedAt' | 'createdAt' | 'updatedAt' | 'closedAt'>> & { persona?: string }

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const inicioDia = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
const quien = (t: TareaCifra) => t.persona ?? t.owner ?? 'yo'

/** Rótulo del día en hora local: «hoy», «ayer» o el día de la semana abreviado. */
export function rotuloDia(dia: Date, hoy: Date): string {
  const diff = Math.round((inicioDia(hoy).getTime() - inicioDia(dia).getTime()) / 86_400_000)
  return diff === 0 ? 'hoy' : diff === 1 ? 'ayer' : DIAS[dia.getDay()]
}

/** `YYYY-MM-DD` en hora local: la clave del día que publica cada ficha (`cerradasPorDia`). */
export const diaClave = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Tareas cerradas por día (hora local) y por persona en los últimos `dias` días; el último es hoy. `publicadas`: lo que
 * cada compañero publica en su ficha (sus cifras enteras, no solo las cinco últimas que caben en `done`).
 */
export function cerradasPorDia(tareas: TareaCifra[], dias: number, hoy: Date, publicadas: Record<string, { dia: string; n: number }[]> = {}): { dia: string; fecha: string; porPersona: Record<string, number> }[] {
  const base = inicioDia(hoy)
  const cubos = Array.from({ length: dias }, (_, i) => {
    const d = new Date(base); d.setDate(base.getDate() - (dias - 1 - i))
    const porPersona: Record<string, number> = {}
    for (const [persona, serie] of Object.entries(publicadas)) { const n = serie.find((x) => x.dia === diaClave(d))?.n; if (n) porPersona[persona] = n }
    return { desde: d.getTime(), dia: rotuloDia(d, hoy), fecha: diaClave(d), porPersona }
  })
  for (const t of tareas) {
    if (t.state !== 'done' || !t.closedAt) continue
    const cuando = new Date(t.closedAt), dia = inicioDia(cuando).getTime()
    const cubo = cubos.find((c) => c.desde === dia)
    if (cubo) cubo.porPersona[quien(t)] = (cubo.porPersona[quien(t)] ?? 0) + 1
  }
  return cubos.map(({ dia, fecha, porPersona }) => ({ dia, fecha, porPersona }))
}

const implementa = ['implementando', 'integrando', 'cerrando']
const revisa = ['revisando', 'probando']

/** Lo que tiene en marcha cada persona, por punto: implementando, en revisión y esperando tu decisión. */
export function enMarchaPorPersona(tareas: TareaCifra[]): { persona: string; implementando: number; revisando: number; esperaDecision: number }[] {
  const porPersona = new Map<string, { persona: string; implementando: number; revisando: number; esperaDecision: number }>()
  for (const t of tareas) {
    if (t.state === 'done') continue
    const punto = t.decisionId ? 'esperaDecision' : implementa.includes(t.state) ? 'implementando' : revisa.includes(t.state) ? 'revisando' : null
    if (!punto) continue
    const fila = porPersona.get(quien(t)) ?? { persona: quien(t), implementando: 0, revisando: 0, esperaDecision: 0 }
    fila[punto]++
    porPersona.set(quien(t), fila)
  }
  return [...porPersona.values()]
}

/**
 * Hora a la que termina lo abierto al ritmo actual: lo que queda de lo previsto de cada tarea abierta, repartido entre
 * las que corren a la vez. Null si ninguna tiene previsión.
 */
export function horaDeFin(tareas: TareaCifra[], ahora: Date): Date | null {
  const abiertas = tareas.filter((t) => t.state !== 'done')
  const previstas = abiertas.filter((t) => t.plannedMinutes)
  if (!previstas.length) return null
  const queda = previstas.reduce((n, t) => {
    const lleva = t.startedAt ? Math.max(0, (ahora.getTime() - Date.parse(t.startedAt)) / 60_000) : 0
    return n + Math.max(0, t.plannedMinutes! - lleva)
  }, 0)
  const aLaVez = Math.max(1, abiertas.filter((t) => implementa.includes(t.state) || revisa.includes(t.state)).length)
  return new Date(ahora.getTime() + (queda / aLaVez) * 60_000)
}

/**
 * Lo que publica cada compañero de sus cerradas (`cerradasPorDia` de su ficha) y quién no lo publica todavía (un Nomos
 * antiguo solo manda sus cinco últimas: contarlas pintaría «hizo pocas» cuando no se sabe).
 */
export function cerradasPublicadas(team: { peers: { id: string; cerradasPorDia?: { dia: string; n: number }[] }[] } | null | undefined) {
  const peers = team?.peers ?? []
  return {
    publicadas: Object.fromEntries(peers.filter((p) => Array.isArray(p.cerradasPorDia)).map((p) => [p.id, p.cerradasPorDia!])) as Record<string, { dia: string; n: number }[]>,
    sinDatos: new Set(peers.filter((p) => !Array.isArray(p.cerradasPorDia)).map((p) => p.id)),
  }
}
