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
