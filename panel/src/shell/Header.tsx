import { useEffect, useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router'
import { MessageCircle, Search } from 'lucide-react'
import type { Status } from '@/api'
import { Avatar } from '@/components/Avatar'
import { BRAND } from '@/lib/brand'
import { onSession, sessionState } from '@/session'
import { useStore } from '@/store'
import { seccionDe, secciones, vistas } from './rutas'

/** Escribiendo en un campo, «/» se escribe; fuera de un campo abre el buscador. */
const escribiendo = (el: Element | null) => !!el?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')

/** «Elsefall / Estudio / Armas»: dónde estás, con la sección enlazada cuando hay un nivel más. */
function Miga({ juego, tablero }: { juego: string; tablero?: string }) {
  const { pathname } = useLocation()
  const seccion = secciones.find((s) => s.to === seccionDe(pathname))
  const suelta = vistas.find((v) => v.to === pathname)
  const sub = pathname.startsWith('/estudio/') ? tablero ?? decodeURIComponent(pathname.slice('/estudio/'.length)) : null
  return <nav className="miga" aria-label="Estás en">
    <span className="raiz">{juego}</span><span className="raiz" aria-hidden>/</span>
    {sub && seccion ? <><Link to={seccion.to}>{seccion.label}</Link><span aria-hidden>/</span><b aria-current="page">{sub}</b></>
      : <b aria-current="page">{suelta?.label ?? seccion?.label ?? 'Inicio'}</b>}
  </nav>
}

/** Barra superior: miga, buscador (también con «/»), chat con el director, si llegan datos en vivo y quién eres. */
export function Header({ juego, tablero, status, yo, onCommand }: {
  juego: string; tablero?: string; status: Status | null; yo?: { nombre: string; github?: string | null } | null
  onCommand: (from: HTMLElement | null) => void
}) {
  const live = useStore((s) => s.live)
  const session = useSyncExternalStore(onSession, sessionState)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      if (escribiendo(e.target instanceof Element ? e.target : null) || escribiendo(document.activeElement)) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      onCommand(document.activeElement as HTMLElement | null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCommand])
  // el servicio contesta a /status (status) y el canal en vivo llega aparte (live): sin ninguno de los dos, en rojo
  const caido = session !== 'ok' || (!status && !live)
  const estado = session === 'sinToken' ? `Sin sesión: ábrelo desde ${BRAND.short}` : session === 'caducada' ? 'Sesión caducada' : caido ? 'Sin conexión'
    : status?.paused ? 'En pausa' : live ? 'En vivo' : 'Conectando'
  return (
    <header className="barra-sup">
      <Miga juego={juego} tablero={tablero} />
      <button type="button" className="buscar" aria-label="Buscar tareas y tableros" onClick={(e) => onCommand(e.currentTarget)}>
        <Search className="size-4" aria-hidden /><span>Buscar tareas y tableros</span><kbd aria-hidden>/</kbd>
      </button>
      <Link to="/chat" className="mini" aria-label="Hablar con el director" title="Hablar con el director"><MessageCircle className="size-4" aria-hidden /></Link>
      <span className={caido ? 'vivo caido' : 'vivo'} role="status" data-tour-anchor="director"><i aria-hidden />{estado}</span>
      {yo && <Avatar nombre={yo.nombre} github={yo.github} />}
    </header>
  )
}
