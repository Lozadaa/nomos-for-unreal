import { useState } from 'react'
import { avatarUrl, iniciales } from '@/lib/avatar'
import { cn } from '@/lib/utils'

/**
 * La cara de una persona: su foto de GitHub, o sus iniciales sobre fondo neutro si no tiene usuario o la foto no carga
 * (sin red). Mismo tamaño en los dos casos, para que la fila no salte.
 */
const px: Record<string, number> = { '': 24, m: 20, g: 40 }

export function Avatar({ nombre, github, size, className }: { nombre: string; github?: string | null; size?: 'm' | 'g'; className?: string }) {
  const url = avatarUrl(github)
  const [rota, setRota] = useState<string | null>(null)
  const cls = cn('av', size, className)
  // sin referer (GitHub no necesita saber desde dónde se mira) y con tamaño fijo: si falla, la inicial ocupa lo mismo
  if (url && rota !== url) return <img className={cls} src={url} alt={nombre} title={nombre} loading="lazy" referrerPolicy="no-referrer" width={px[size ?? '']} height={px[size ?? '']}
    onError={() => setRota(url)} />
  return <span className={cls} role="img" aria-label={nombre} title={nombre}>{iniciales(nombre)}</span>
}
