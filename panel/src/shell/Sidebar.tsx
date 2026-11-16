import { Link, useLocation } from 'react-router'
import { CircleDollarSign, House, ListChecks, PanelLeft, Play, Shapes, SlidersHorizontal, Users } from 'lucide-react'
import { Sidebar as Barra, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'
import { Juego } from './ProjectSwitcher'
import { seccionDe, secciones } from './rutas'

const iconos = { '/': House, '/tareas': ListChecks, '/equipo': Users, '/estudio': Shapes } as const

/** Cuatro entradas y ninguna más; abajo Builds, Gasto, Ajustes y Plegar. En móvil pasa abajo (theme.css). */
export function Sidebar({ juego, cuenta }: { juego: string; cuenta: number }) {
  const { pathname } = useLocation()
  const { plegada, alternar } = useSidebar()
  const actual = seccionDe(pathname)
  const mini = (to: string, label: string, Icon: typeof Play) =>
    <Link to={to} className="mini" aria-label={label} title={label} aria-current={pathname === to ? 'page' : undefined}><Icon className="size-4" aria-hidden /></Link>
  return (
    <Barra aria-label="Secciones">
      <SidebarHeader><Juego nombre={juego} /></SidebarHeader>
      <SidebarMenu>
        {secciones.map(({ to, label }) => {
          const Icon = iconos[to]
          return <SidebarMenuItem key={to}>
            <SidebarMenuButton isActive={actual === to} render={<Link to={to} viewTransition title={plegada ? label : undefined} />}>
              <Icon className="size-4 shrink-0" aria-hidden /><span className="txt">{label}</span>
              {to === '/tareas' && cuenta > 0 && <SidebarMenuBadge aria-label={`${cuenta} esperan tu decisión`}>{cuenta}</SidebarMenuBadge>}
            </SidebarMenuButton>
          </SidebarMenuItem>
        })}
      </SidebarMenu>
      <SidebarFooter>
        {mini('/produccion', 'Builds', Play)}
        {mini('/presupuesto', 'Gasto', CircleDollarSign)}
        {mini('/ajustes', 'Ajustes', SlidersHorizontal)}
        <button type="button" className="mini" onClick={alternar} aria-label={plegada ? 'Desplegar la barra' : 'Plegar la barra'} title={plegada ? 'Desplegar la barra' : 'Plegar la barra'} aria-pressed={plegada}>
          <PanelLeft className="size-4" aria-hidden />
        </button>
      </SidebarFooter>
    </Barra>
  )
}
