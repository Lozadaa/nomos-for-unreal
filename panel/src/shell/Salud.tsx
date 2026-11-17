import type { Status } from '@/api'
import type { PlayBuild } from './usePlay'

const GB = 2 ** 30
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
const dia = (iso: string, now: Date) => {
  const d = new Date(iso)
  return d.toDateString() === now.toDateString() ? 'hoy' : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

type Dato = { clave: string; texto: string; mal?: boolean }

/** Las piezas de la franja a partir de lo que hay; lo que no se sabe no sale (nunca «undefined»). */
export function datosSalud({ status, build, unreal, now = new Date() }: { status: Status | null | undefined; build?: PlayBuild | null; unreal?: string | null; now?: Date }): Dato[] {
  if (status === undefined) return [{ clave: 'Servicio', texto: 'conectando…' }]
  if (!status) return [{ clave: 'Servicio', texto: 'sin respuesta: el panel no recibe datos', mal: true }]
  const datos: Dato[] = []
  const escucha = status.listener ? 'el director escucha' : status.director ? 'el director no escucha' : null
  datos.push({ clave: 'Servicio', texto: ['levantado', status.paused ? 'en pausa' : null, escucha].filter(Boolean).join(', '), mal: !!status.director && !status.listener })
  if (status.workers) datos.push({ clave: 'Workers', texto: `${status.workers.alive} en marcha`, mal: !!status.workers.warning })
  if (unreal) datos.push({ clave: 'Unreal', texto: `lo usa ${unreal}` })
  // siempre levantado: `disco` dice si el servicio frena arranques por falta de espacio; sin medida, el aviso de antes
  const { disco } = status
  if (disco?.libreGb != null) datos.push({ clave: 'Disco', texto: `${Math.floor(disco.libreGb)} GB libres${disco.frena ? `: no arranca tareas por debajo de ${disco.minimoGb} GB` : ''}`, mal: disco.frena })
  else if (status.disk) datos.push({ clave: 'Disco', texto: `${Math.floor(status.disk.free / GB)} GB libres`, mal: status.disk.low })
  if (status.guardian != null) datos.push({ clave: 'Guardián', texto: status.guardian ? 'vigilando' : 'no está: si el servicio cae no vuelve solo', mal: !status.guardian })
  if (build) datos.push({ clave: 'Build', texto: `${dia(build.builtAt, now)} ${hora(build.builtAt)}${build.origin ? (build.stale ? ', anterior a main' : ', al día con main') : ''}`, mal: !!build.stale })
  return datos
}

/** Franja de salud siempre visible: servicio, workers, quién tiene Unreal, disco, guardián y build. Lo que está mal, en rojo. */
export function Salud(props: Parameters<typeof datosSalud>[0]) {
  return <footer className="salud" aria-label="Salud">
    {datosSalud(props).map((d) => <span key={d.clave} className={d.mal ? 'mal' : undefined}><b>{d.clave}</b> {d.texto}</span>)}
  </footer>
}
