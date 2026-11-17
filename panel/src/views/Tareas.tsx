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
import { coincide, filas, niveles, ordenar, personas, presencia, type Fila, type Persona } from '@/lib/filas'
import { usePistaTarea, useTareaAbierta, type PistaTarea } from '@/hooks/useTareaAbierta'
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
  const loaded = useStore((s) => s.loaded)
  return { lista, nivel: niveles(lista.filter((f) => f.abierta)), gente: personas(team.data), toca, team: team.data, cargando: !loaded || team.loading }
}

/**
 * Abrir una fila (en el modal único de Layout), moverla delante de otra y sus acciones de clic derecho: lo comparten
 * Tareas, Inicio y Equipo. `modales` es solo el «¿Delante de cuál va?».
 */
export function useAccionesFila(lista: Fila[], nivel: Map<number, 1 | 2 | 3>) {
  const [, abrirId] = useTareaAbierta()
  const [moviendo, setMoviendo] = useState<Fila | null>(null)
  const abrir = (f: Fila, corregir = false) => abrirId(f.id, { corregir, titulo: f.titulo, hecha: !f.abierta })
  const a = acciones(lista)
  const entradas = (f: Fila) => entradasTarea(f, a, abrir, setMoviendo)
  const nivelDe = (f: Fila) => (f.prioridad === null ? null : nivel.get(f.prioridad) ?? null)
  const modales = <>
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

/** Una tarea que no está en la lista (de otra persona, o ya fuera de su ficha): solo lectura, con lo que dejó el enlace. */
function filaDesconocida(id: string, pista: PistaTarea, gente: Persona[]): Fila {
  const dueno = gente.find((g) => !g.yo && id.startsWith(`${g.id}:`)) ?? { id: '?', nombre: 'Otra persona', yo: false, visto: null }
  const raw = id.slice(dueno.id === '?' ? 0 : dueno.id.length + 1)
  return { id, titulo: pista.titulo ?? raw, ahora: '', categoria: '', estado: pista.hecha ? { clase: 'e-ok', texto: 'Hecha' } : { clase: 'e-cola', texto: 'Sin más datos' },
    prioridad: null, dueno, minutos: null, previstos: null, creada: '', abierta: !pista.hecha, que: '', motivo: null,
    ajena: { id: raw, title: pista.titulo ?? raw, state: pista.hecha ? 'done' : 'pendiente', area: '' } }
}

/** El modal de la tarea abierta (`?tarea=`), montado una sola vez en Layout: se abre desde cualquier sección. */
export function TareaGlobal() {
  const [id] = useTareaAbierta()
  return id ? <TareaGlobalAbierta id={id} /> : null
}
function TareaGlobalAbierta({ id }: { id: string }) {
  const { lista, nivel, gente, team, cargando } = useFilas()
  const [, , cerrar] = useTareaAbierta()
  const pista = usePistaTarea()
  const [params] = useSearchParams()
  const thumbs = useLatestCaptures()
  const fila = lista.find((f) => f.id === id) ?? (cargando || (id.includes(':') && !team) ? null : filaDesconocida(id, pista, gente))
  if (!fila) return null
  const nv = fila.prioridad === null ? null : nivel.get(fila.prioridad) ?? null
  return <TareaModal key={fila.id} fila={fila} nivel={nv} captura={thumbs.get(fila.id)} corregir={params.get('corregir') === '1'} acciones={acciones(lista)} lista={lista} onClose={cerrar} />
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
  const { abrir, entradas, nivelDe, modales } = useAccionesFila(lista, nivel)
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
