import { useEffect, useRef, useState } from 'react'

/** Ancho del contenedor, al día con cada cambio de tamaño (los gráficos se redibujan con él). Sin ResizeObserver, `inicial`. */
export function useAncho<T extends HTMLElement>(inicial = 400) {
  const ref = useRef<T>(null)
  const [ancho, setAncho] = useState(inicial)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.clientWidth) setAncho(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w) setAncho(w) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, ancho] as const
}

/** Colores de serie por persona: el primero es el texto (tú), después tonos que no se confunden con los de estado. */
export const COLOR_PERSONA = ['var(--fg)', 'var(--faint)', 'var(--rev)', 'var(--run)', 'var(--dim)']
