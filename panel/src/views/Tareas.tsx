import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Search } from 'lucide-react'
import { Avatar } from '@/components/Avatar'
import { CabeceraTareas, FilaTarea } from '@/components/FilaTarea'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useNow } from '@/hooks/time'
import { useResource } from '@/hooks/useResource'
import { coincide, filas, niveles, ordenar, personas, presencia, type Fila } from '@/lib/filas'
import { useStore } from '@/store'
import type { Team } from './Equipo'
import { useLatestCaptures } from './Produccion'
import { TareaModal } from './TareaModal'
import { TeToca, useTeToca } from './TeToca'
import { acciones, entradasTarea } from './acciones'

/** Las filas de todas las tareas (tuyas y del equipo), ordenadas, con su nivel de prioridad y la gente. */
export function useFilas() {
  const tasks = useStore((s) => s.tasks)
  const team = useResource<Team>('/team', /^team\./)
  const toca = useTeToca()
  const now = useNow(30_000)
  const esperan = toca.esperan
  const clave = [...esperan].sort().join()
  const lista = useMemo(() => ordenar(filas(tasks, team.data, esperan, now)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, team.data, clave, now])
  return { lista, nivel: niveles(lista.filter((f) => f.abierta)), gente: personas(team.data), toca, team: team.data }
}

/** Abrir una tarea (modal), moverla delante de otra y sus acciones: lo comparten Tareas, Inicio y Equipo. */
export function useTareaAbierta(lista: Fila[], nivel: Map<number, 1 | 2 | 3>) {
  const [params, setParams] = useSearchParams()
  const thumbs = useLatestCaptures()
  const [corregir, setCorregir] = useState(false)
  const [moviendo, setMoviendo] = useState<Fila | null>(null)
  const id = params.get('tarea')
  const abierta = id ? lista.find((f) => f.id === id) ?? null : null
  const abrir = (f: Fila, conCorreccion = false) => {
    setCorregir(conCorreccion)
    const next = new URLSearchParams(params); next.set('tarea', f.id); setParams(next)
  }
  const cerrar = () => { const next = new URLSearchParams(params); next.delete('tarea'); setParams(next) }
  const a = acciones(lista)
  const entradas = (f: Fila) => entradasTarea(f, a, abrir, setMoviendo)
  const nivelDe = (f: Fila) => (f.prioridad === null ? null : nivel.get(f.prioridad) ?? null)
  const modales = <>
    {abierta && <TareaModal fila={abierta} nivel={nivelDe(abierta)} captura={thumbs.get(abierta.id)} corregir={corregir} acciones={a} onClose={cerrar} />}
    {moviendo && <Dialog open onOpenChange={(o) => { if (!o) setMoviendo(null) }}>
      <DialogContent className="dlg-po" showCloseButton={false}>
        <div className="cu">
          <header><DialogTitle render={<h2 />}>¿Delante de cuál va?</DialogTitle><Button size="sm" variant="outline" onClick={() => setMoviendo(null)}>Cerrar</Button></header>
          <DialogDescription>«{moviendo.titulo}» se hará antes que la que elijas.</DialogDescription>
          <ul className="flex flex-col gap-1">
            {lista.filter((f) => f.abierta && f.task && f.id !== moviendo.id).map((f) => <li key={f.id}>
              <button type="button" className="nav h-auto py-2" onClick={() => { a.moverAntes(moviendo, f); setMoviendo(null) }}>{f.titulo}</button>
            </li>)}
          </ul>
        </div>
      </DialogContent>
    </Dialog>}
  </>
  return { abrir, entradas, nivelDe, modales }
}

/**
 * Tareas: todas en texto, por prioridad, con la cara de quien la lleva, lo que hace ahora y cuánto lleva de lo previsto.
 * «Te toca a ti» reúne lo que espera tu decisión. Clic abre la tarea en un modal; clic derecho, sus acciones.
 */
export function Tareas() {
  const { lista, nivel, gente, toca } = useFilas()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [quien, setQuien] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const { abrir, entradas, nivelDe, modales } = useTareaAbierta(lista, nivel)
  const now = useNow(60_000)
  const pestana = params.get('ver') === 'toca' ? 'toca' : 'todas'
  const visibles = lista.filter((f) => (q.trim() ? coincide(f, q) : f.abierta) && (!quien || f.dueno.id === quien))
  return <>
    <div className="cab">
      <div><h1>Tareas</h1><p>Ordenadas por prioridad. Clic para abrir una, clic derecho para actuar sobre ella.</p></div>
      <div className="der"><Button onClick={() => void navigate('/chat')}>Nueva tarea</Button></div>
    </div>
    <Tabs value={pestana} onValueChange={(v) => { const next = new URLSearchParams(params); if (v === 'toca') next.set('ver', 'toca'); else next.delete('ver'); setParams(next) }} className="gap-6">
      <TabsList variant="line" className="w-full justify-start border-b">
        <TabsTrigger value="todas" className="flex-none px-3">Todas</TabsTrigger>
        <TabsTrigger value="toca" className="flex-none px-3">Te toca a ti ({toca.items.length})</TabsTrigger>
      </TabsList>
      <TabsContent value="todas" className="flex flex-col gap-4">
        <div className="filtros">
          <button type="button" className="quien-f todos" aria-pressed={!quien} onClick={() => setQuien(null)}>Todos</button>
          {gente.map((p) => {
            const pr = presencia(p, now)
            return <button key={p.id} type="button" className="quien-f" aria-pressed={quien === p.id} onClick={() => setQuien(p.id)} title={[pr.texto, ...(p.haciendo ?? []).map((h) => h.titulo)].join(' · ')}>
              <Avatar nombre={p.nombre} github={p.github} />{p.nombre}<i className={pr.estado === 'trabajando' ? 'pt' : pr.estado === 'conectado' ? 'pt conectado' : 'pt fuera'} aria-label={pr.texto} />
            </button>
          })}
          <label className="buscar ml-auto flex! w-[min(320px,100%)]">
            <Search className="size-4" aria-hidden />
            <input className="min-w-0 flex-1 bg-transparent text-foreground outline-none" type="search" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar en abiertas y cerradas" aria-label="Buscar tareas" />
          </label>
        </div>
        <div className="tabla" role="list" aria-label="Tareas">
          <CabeceraTareas />
          <div className="lista-filas">
            {visibles.map((f) => <div key={f.id} role="listitem"><FilaTarea fila={f} nivel={nivelDe(f)} entradas={entradas(f)} onOpen={(x) => abrir(x)} /></div>)}
          </div>
          {!visibles.length && <p className="dim px-4 py-5">{q.trim() ? 'Ninguna tarea coincide con esa búsqueda.' : 'No hay tareas abiertas. Pide algo al director desde el chat.'}</p>}
        </div>
      </TabsContent>
      <TabsContent value="toca"><TeToca items={toca.items} quien={gente[0]} onHecho={toca.recargar} /></TabsContent>
    </Tabs>
    {modales}
  </>
}
