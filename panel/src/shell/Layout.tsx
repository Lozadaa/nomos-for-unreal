import { useCallback, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { SidebarProvider } from '@/components/ui/sidebar'
import { api } from '@/api'
import { useAction } from '@/feel/useAction'
import { useCatalogIndexedToast } from '@/hooks/assetCommands'
import { useResource } from '@/hooks/useResource'
import type { Approvals } from '@/lib/approvals'
import type { Decision } from '@/lib/tasks'
import { startLive, useStore } from '@/store'
import type { Team } from '@/views/Equipo'
import { CommandMenu, type TaskRef } from './CommandMenu'
import { Header } from './Header'
import { Pedidos } from './Pedidos'
import { Salud } from './Salud'
import { Sidebar } from './Sidebar'
import { useStatus } from './useStatus'
import { usePlay } from './usePlay'
import { LegendSheet } from '@/visual/LegendSheet'
import { needsTour, Tour } from '@/visual/Tour'
import { BRAND } from '@/lib/brand'

/** Cuántas cosas esperan tu decisión: Decisiones abiertas y aprobaciones pendientes (el número de «Tareas»). */
export function useEsperan(): number {
  const decisions = useResource<Decision[]>('/decisions', /^decision\./)
  const approvals = useResource<Approvals>('/approvals', /^approval\.|^artifact\./)
  const abiertas = Array.isArray(decisions.data) ? decisions.data.filter((d) => d.state === 'open').length : 0
  return abiertas + (approvals.data?.pending ?? 0)
}

/** Unreal lo tiene la tarea que compila o captura ahora (lo dice su frase `ahora`). */
const usaUnreal = /^(Compilando|Capturando)/

/**
 * Carcasa del panel: barra lateral de cuatro entradas, barra superior con buscador y la sección elegida a todo el ancho,
 * con la franja de salud debajo. Todo lo demás (paleta, leyenda, guía, avisos) cuelga de aquí.
 */
export function Layout({ project }: { project?: string }) {
  const status = useStatus()
  const play = usePlay()
  const [open, setOpen] = useState(false)
  const [guide, setGuide] = useState(needsTour)
  const [legend, setLegend] = useState(false)
  const returnTo = useRef<HTMLElement | null>(null)
  const commandOpener = useRef<HTMLElement | null>(null)
  const showLegend = useCallback((from: HTMLElement | null) => { returnTo.current = from; setLegend(true) }, [])
  const paused = status?.paused ?? false
  const togglePause = useAction(() => api(paused ? '/director/resume' : '/director/pause', { method: 'POST', body: {} }), { success: () => ({ title: paused ? `${BRAND.short} sigue trabajando` : `${BRAND.short} en pausa` }) })
  const all = useStore((s) => s.tasks)
  const tasks: TaskRef[] = all.filter((t) => !t.id.startsWith('tmp-'))
  const esperan = useEsperan()
  const team = useResource<Team>('/team', /^team\./)
  const tableros = useResource<{ id: string; titulo: string }[]>('/tableros', /^tablero\./)
  const { pathname } = useLocation()
  const tablero = pathname.startsWith('/estudio/') && Array.isArray(tableros.data)
    ? tableros.data.find((t) => t.id === decodeURIComponent(pathname.slice('/estudio/'.length)))?.titulo : undefined
  const unreal = all.find((t) => t.state !== 'done' && usaUnreal.test(t.ahora ?? ''))?.title
  const onCommand = useCallback((from: HTMLElement | null) => { commandOpener.current = from; setOpen(true) }, [])

  useCatalogIndexedToast()
  // un único canal de eventos para todas las vistas
  useEffect(() => startLive(), [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      const editing = (element: Element | null) => element?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')
      if (editing(event.target instanceof Element ? event.target : null) || editing(document.activeElement)) return
      if (guide || legend || open || document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      showLegend(document.activeElement as HTMLElement | null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [guide, legend, open, showLegend])

  const juego = project ?? status?.project?.name ?? 'Proyecto de Unreal'
  const me = team.data?.me
  return (
    <TooltipProvider>
      <a href="#contenido" className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-2 focus-visible:left-2 focus-visible:z-50 focus-visible:rounded-md focus-visible:border focus-visible:bg-background focus-visible:px-3 focus-visible:py-1.5 focus-visible:text-sm">Saltar al contenido</a>
      <SidebarProvider>
        <Sidebar juego={juego} cuenta={esperan} />
        <div className="principal">
          <Header juego={juego} tablero={tablero} status={status} yo={me ? { nombre: me.name, github: me.github } : null} onCommand={onCommand} />
          <main id="contenido" tabIndex={-1} className="cuerpo px-4 sm:px-6">
            <Pedidos items={status?.pedidos ?? []} />
            <Outlet />
          </main>
          <Salud status={status} build={play.play?.build} unreal={unreal} />
        </div>
      </SidebarProvider>
      <CommandMenu tasks={tasks} open={open} opener={commandOpener.current} onOpenChange={(next) => { if (!next) commandOpener.current = null; setOpen(next) }} paused={status ? paused : undefined} onTogglePause={() => void togglePause.fire()}
        onLegend={showLegend} onGuide={() => setGuide(true)} />
      <LegendSheet open={legend} onOpenChange={setLegend} returnTo={returnTo.current} />
      {guide && <Tour onClose={() => setGuide(false)} />}
      <Toaster position="bottom-right" />
    </TooltipProvider>
  )
}
