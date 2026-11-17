import { useEffect, useState } from 'react'
import { api, type Status } from '@/api'
import { useStore } from '@/store'

/**
 * Estado del servicio cada 3 s. `undefined` = aún no ha contestado la primera vez; `null` = sin respuesta, y solo tras
 * tres fallos seguidos: una respuesta lenta suelta no es una caída (Elsefall 2026-11-16).
 */
export function useStatus(intervalMs = 3000): Status | null | undefined {
  const [status, setStatus] = useState<Status | null | undefined>(undefined)
  const directorSeq = useStore((s) => s.events.findLast((e) => e.type.startsWith('director.'))?.seq) // pausar/reanudar se ve al instante
  useEffect(() => {
    let alive = true, fallos = 0
    const tick = () => api<Status>('/status').then((s) => { fallos = 0; if (alive) setStatus(s) }, () => { if (alive && ++fallos >= 3) setStatus(null) })
    void tick()
    const id = setInterval(tick, intervalMs)
    return () => { alive = false; clearInterval(id) }
  }, [intervalMs, directorSeq])
  return status
}
