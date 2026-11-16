import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ChevronsUpDown } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useResource } from '@/hooks/useResource'
import { projectHref, type Project } from '@/views/Proyectos'

/** Arriba, el juego en el que estás; se cambia ahí mismo (los demás juegos de este PC y la portada). */
export function Juego({ nombre }: { nombre: string }) {
  const { data } = useResource<Project[]>('/projects')
  const otros = (data ?? []).filter((p) => !p.current)
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  // con varios proyectos, la primera vez de la sesión el panel abre la portada para elegir el juego correcto
  useEffect(() => {
    if (!otros.length || pathname !== '/' || search) return
    try {
      if (sessionStorage.getItem('nomos.portada')) return
      sessionStorage.setItem('nomos.portada', '1')
    } catch { return }
    void navigate('/proyectos')
  }, [otros.length, pathname, search, navigate])
  return <DropdownMenu>
    <DropdownMenuTrigger render={<button type="button" className="juego" aria-label={`Juego: ${nombre}. Cambiar de juego`} />}>
      <i aria-hidden>{nombre.trim()[0]?.toUpperCase() ?? 'N'}</i><b className="txt">{nombre}</b><ChevronsUpDown className="size-4" aria-hidden />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="min-w-56">
      {otros.map((p) => <DropdownMenuItem key={`${p.port}-${p.name}`} disabled={!p.alive} render={<a href={projectHref(p)} />}>
        {p.name}{!p.alive && <span className="text-xs text-muted-foreground"> parado</span>}
      </DropdownMenuItem>)}
      {otros.length > 0 && <DropdownMenuSeparator />}
      <DropdownMenuItem render={<Link to="/proyectos" />}>Todos los proyectos</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

