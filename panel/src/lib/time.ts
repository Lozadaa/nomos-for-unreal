/** «hace 12 s», «hace 2 min», «hace 3 h», «hace 2 d». */
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never'
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 5) return 'just now'
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

/** Duración para personas: «40 min», «2 h 10 min», «26 h» (hasta dos días) y «3 días»; nunca «1561 min». */
export function duracion(min: number): string {
  const m = Math.max(0, Math.floor(min))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60), r = m % 60
  if (h < 24) return r ? `${h} h ${r} min` : `${h} h`
  if (h < 48) return `${h} h`
  return `${Math.floor(h / 24)} días`
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']
const hhmm = (d: Date) => d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
/** Una fecha para personas, nunca en ISO: «hace 5 min», «hoy 14:02», «ayer 22:42», «sáb 15 nov». */
export function cuando(iso: string | null | undefined, now = Date.now()): string {
  const d = new Date(iso ?? '')
  if (Number.isNaN(d.getTime())) return ''
  const min = Math.floor((now - d.getTime()) / 60_000)
  if (min >= 0 && min < 60) return min < 1 ? 'ahora mismo' : `hace ${min} min`
  const dia = (x: Date | number) => { const y = new Date(x); y.setHours(0, 0, 0, 0); return y.getTime() }
  const dias = Math.round((dia(now) - dia(d)) / 86_400_000)
  if (dias === 0) return `hoy ${hhmm(d)}`
  if (dias === 1) return `ayer ${hhmm(d)}`
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`
}

/** Un texto del servicio con alguna fecha ISO dentro: cada fecha pasa a «hace 5 min», «ayer 22:42»… */
export const sinIso = (texto: string, now = Date.now()) => texto.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g, (iso) => cuando(iso, now))
