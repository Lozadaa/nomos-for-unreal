import { useEffect, useRef } from 'react'
import * as d3 from 'd3'
import { COLOR_PERSONA, useAncho } from './useAncho'

export interface SeriePersona { id: string; nombre: string }

/** Conclusión en una frase para lectores de pantalla: lo de la semana y lo de hoy por persona. */
export function conclusionCerradas(datos: { dia: string; porPersona: Record<string, number> }[], gente: SeriePersona[]): string {
  const semana = gente.map((p) => `${p.nombre} ${d3.sum(datos, (d) => d.porPersona[p.id] ?? 0)}`).join(', ')
  const hoy = datos.at(-1)
  return `Cerradas en los últimos ${datos.length} días: ${semana}. Hoy: ${gente.map((p) => `${p.nombre} ${hoy?.porPersona[p.id] ?? 0}`).join(', ')}.`
}

/** Barras agrupadas por día, una serie por persona, con la cifra encima (maqueta: «Cerradas por día»). */
export function CerradasPorDia({ datos, gente }: { datos: { dia: string; porPersona: Record<string, number> }[]; gente: SeriePersona[] }) {
  const [caja, ancho] = useAncho<HTMLDivElement>()
  const svg = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (!svg.current) return
    const H = 170, m = { t: 16, b: 22 }
    const ids = gente.map((p) => p.id)
    const x0 = d3.scaleBand().domain(datos.map((d) => d.dia)).range([0, ancho]).paddingInner(0.28)
    const x1 = d3.scaleBand().domain(ids).range([0, x0.bandwidth()]).padding(0.14)
    const max = d3.max(datos, (d) => d3.max(ids, (id) => d.porPersona[id] ?? 0)) || 1
    const y = d3.scaleLinear().domain([0, max]).range([H - m.b, m.t])
    const s = d3.select(svg.current).attr('width', ancho).attr('height', H)
    s.selectAll('*').remove()
    const g = s.selectAll('g.d').data(datos).join('g').attr('class', 'd').attr('transform', (d) => `translate(${x0(d.dia)},0)`)
    const serie = (d: (typeof datos)[number]) => ids.map((id, i) => ({ id, i, v: d.porPersona[id] ?? 0, dia: d.dia }))
    g.selectAll('rect').data(serie).join('rect')
      .attr('x', (d) => x1(d.id)!).attr('width', x1.bandwidth()).attr('y', (d) => y(d.v)).attr('height', (d) => y(0) - y(d.v)).attr('rx', 3)
      .attr('fill', (d) => COLOR_PERSONA[d.i % COLOR_PERSONA.length])
      .append('title').text((d) => `${gente[d.i].nombre}, ${d.dia}: ${d.v} cerradas`)
    g.selectAll('text.v').data(serie).join('text').attr('class', 'v')
      .attr('x', (d) => x1(d.id)! + x1.bandwidth() / 2).attr('y', (d) => y(d.v) - 4).attr('text-anchor', 'middle').text((d) => d.v)
    g.append('text').attr('x', x0.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle').text((d) => d.dia)
      .style('fill', (d) => (d.dia === 'hoy' ? 'var(--fg)' : null))
  }, [datos, gente, ancho])
  return <div ref={caja} className="min-w-0">
    <svg ref={svg} className="chart block" role="img" aria-label={conclusionCerradas(datos, gente)} />
  </div>
}
