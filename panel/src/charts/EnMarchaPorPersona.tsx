import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import * as d3 from 'd3'
import { Avatar } from '@/components/Avatar'
import { useAncho } from './useAncho'

export interface MarchaPersona { id: string; nombre: string; github?: string | null; implementando: number; revisando: number; esperaDecision: number }

const PUNTOS = [['implementando', 'var(--run)', 'implementando'], ['revisando', 'var(--rev)', 'en revisión'], ['esperaDecision', 'var(--attn)', 'esperan tu decisión']] as const

/** Una barra apilada por punto (implementando, en revisión, espera decisión), con el número dentro. */
function Barra({ fila, max }: { fila: MarchaPersona; max: number }) {
  const [caja, ancho] = useAncho<HTMLDivElement>(240)
  const svg = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (!svg.current) return
    const x = d3.scaleLinear().domain([0, max || 1]).range([0, ancho])
    let desde = 0
    const trozos = PUNTOS.map(([k, color, nombre]) => { const v = fila[k]; const t = { v, color, nombre, x: x(desde), w: Math.max(0, x(v) - 3) }; desde += v; return t }).filter((t) => t.v)
    const s = d3.select(svg.current).attr('width', ancho).attr('height', 24)
    s.selectAll('*').remove()
    const g = s.selectAll('g').data(trozos).join('g').attr('transform', (d) => `translate(${d.x},0)`)
    g.append('rect').attr('width', (d) => d.w).attr('height', 24).attr('rx', 5).attr('fill', (d) => d.color).append('title').text((d) => `${d.v} ${d.nombre}`)
    g.append('text').attr('class', 'n').attr('x', (d) => d.w / 2).attr('y', 16).attr('text-anchor', 'middle').text((d) => d.v)
  }, [fila, max, ancho])
  return <div ref={caja} className="min-w-0"><svg ref={svg} className="chart marcha block" aria-hidden /></div>
}

/** En marcha ahora por persona: una barra apilada cada una y, debajo, la tarea más antigua señalada. */
export function EnMarchaPorPersona({ filas, masAntigua, pie }: { filas: MarchaPersona[]; masAntigua?: string | null
  /** La frase de la más antigua con su enlace: va fuera del gráfico (dentro de role=img un enlace no se alcanza). */ pie?: ReactNode }) {
  const max = d3.max(filas, (f) => f.implementando + f.revisando + f.esperaDecision) ?? 0
  const resumen = filas.map((f) => `${f.nombre}: ${f.implementando} implementando, ${f.revisando} en revisión, ${f.esperaDecision} esperan tu decisión`).join('. ')
  return <><div className="flex flex-col gap-2.5" role="img" aria-label={filas.length ? `${resumen}.${masAntigua ? ` ${masAntigua}` : ''}` : 'Nadie tiene tareas en marcha.'}>
    {filas.map((f) => <div key={f.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
      <Avatar nombre={f.nombre} github={f.github} />
      <Barra fila={f} max={max} />
      <span className="num dim text-xs">{f.implementando + f.revisando + f.esperaDecision} tareas</span>
    </div>)}
    {!filas.length && <p className="dim text-[13px]">Nadie tiene tareas en marcha.</p>}
    {masAntigua && !pie && <p className="dim text-[13px]">{masAntigua}</p>}
  </div>{pie && <p className="dim text-[13px]">{pie}</p>}</>
}
