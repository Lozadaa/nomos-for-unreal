import { useEffect, useMemo, useRef } from 'react'
import * as d3 from 'd3'
import { useAncho } from '@/charts/useAncho'
import { authedUrl, useAuthedSrc } from '@/hooks/artifact'
import { rutaMedio, type DatosRed } from './tipos'

/** Color de cada clase de enlace: el primero es el texto; después, los de información (no los de aviso). */
export const COLOR_CLASE = ['var(--fg)', 'var(--run)', 'var(--rev)', 'var(--ok)', 'var(--dim)']

/** «lo tienen 4 objetos» si un nodo de la derecha recibe más de un enlace; si no, «solo un objeto». */
export const quienLoTiene = (d: DatosRed, id: string) => {
  const n = new Set(d.enlaces.filter((e) => e.a === id).map((e) => e.de)).size
  return n > 1 ? `lo tienen ${n} objetos` : 'solo un objeto'
}

/**
 * Red: cada línea une un elemento de la izquierda con uno de la derecha; el color dice la clase del enlace (el botón).
 * Al pasar el ratón o enfocar un nodo, solo sus líneas quedan destacadas. Debajo, la misma información en tabla.
 */
export function Red({ datos }: { datos: DatosRed }) {
  const [caja, ancho] = useAncho<HTMLDivElement>(900)
  const svg = useRef<SVGSVGElement>(null)
  const listo = useAuthedSrc('/tableros') !== null
  const color = useMemo(() => new Map(datos.clases.map((c, i) => [c.id, COLOR_CLASE[i % COLOR_CLASE.length]])), [datos])
  useEffect(() => {
    if (!svg.current) return
    const W = Math.max(ancho, 760), fila = 50, xL = 250, xR = W - 210
    const { izquierda: L, derecha: R, enlaces } = datos
    const H = Math.max(L.length, R.length) * fila + 20
    const yL = (i: number) => 30 + i * fila + ((R.length - L.length) * fila) / 2 * (R.length > L.length ? 1 : 0)
    const yR = (i: number) => 30 + i * fila + ((L.length - R.length) * fila) / 2 * (L.length > R.length ? 1 : 0)
    const iL = new Map(L.map((n, i) => [n.id, i])), iR = new Map(R.map((n, i) => [n.id, i]))
    const lineas = enlaces.filter((e) => iL.has(e.de) && iR.has(e.a))
    const link = d3.linkHorizontal<unknown, [number, number]>().source((d: any) => d.source).target((d: any) => d.target)
    const s = d3.select(svg.current).attr('width', W).attr('height', H)
    s.selectAll('*').remove()
    const nombreClase = new Map(datos.clases.map((c) => [c.id, c.nombre.toLowerCase()]))
    const p = s.append('g').selectAll('path').data(lineas).join('path')
      .attr('d', (e) => link({ source: [xL + 8, yL(iL.get(e.de)!)], target: [xR - 8, yR(iR.get(e.a)!)] } as never))
      .attr('stroke', (e) => color.get(e.clase) ?? 'var(--dim)')
    p.append('title').text((e) => `${L[iL.get(e.de)!].titulo}: ${R[iR.get(e.a)!].titulo} con ${nombreClase.get(e.clase) ?? e.clase}`)
    const foco = (f: ((e: (typeof lineas)[number]) => boolean) | null) => {
      s.classed('foco', !!f)
      p.classed('on', (e) => !!f && f(e))
      nl.classed('on', (n) => !!f && lineas.some((e) => f(e) && e.de === n.id))
      nr.classed('on', (n) => !!f && lineas.some((e) => f(e) && e.a === n.id))
    }
    const nl = s.selectAll<SVGGElement, (typeof L)[number]>('g.l').data(L).join('g').attr('class', 'n l').attr('tabindex', 0)
      .attr('data-nodo', (n) => n.id).attr('aria-label', (n) => `${n.titulo}: ${lineas.filter((e) => e.de === n.id).map((e) => R[iR.get(e.a)!].titulo).join(', ')}`)
      .attr('transform', (_, i) => `translate(0,${yL(i)})`)
      .on('mouseenter focus', (_, n) => foco((e) => e.de === n.id)).on('mouseleave blur', () => foco(null))
    nl.append('rect').attr('x', 0).attr('y', -21).attr('width', xL + 8).attr('height', 42).attr('rx', 6).attr('fill', 'transparent')
    nl.each(function (n) {
      const g = d3.select(this)
      // sin imagen no se dibuja nada; el hueco gris solo mientras carga una que sí hay
      if (!n.imagen) return
      if (listo) g.append('image').attr('href', authedUrl(rutaMedio(n.imagen))).attr('x', 0).attr('y', -18).attr('width', 36).attr('height', 36).attr('preserveAspectRatio', 'xMidYMid slice')
      else g.append('rect').attr('x', 0).attr('y', -18).attr('width', 36).attr('height', 36).attr('rx', 7).attr('fill', 'var(--s3)')
    })
    const xTexto = (n: (typeof L)[number]) => (n.imagen ? 48 : 0)
    nl.append('text').attr('x', xTexto).attr('y', -1).text((n) => n.titulo)
    nl.append('text').attr('class', 'sub').attr('x', xTexto).attr('y', 14).text((n) => n.sub ?? '')
    nl.append('circle').attr('cx', xL + 8).attr('r', 3.5).attr('fill', 'var(--fg)')
    const nr = s.selectAll<SVGGElement, (typeof R)[number]>('g.r').data(R).join('g').attr('class', 'n r').attr('tabindex', 0)
      .attr('data-nodo', (n) => n.id).attr('aria-label', (n) => `${n.titulo}: ${quienLoTiene(datos, n.id)}`)
      .attr('transform', (_, i) => `translate(${xR},${yR(i)})`)
      .on('mouseenter focus', (_, n) => foco((e) => e.a === n.id)).on('mouseleave blur', () => foco(null))
    nr.append('rect').attr('x', -8).attr('y', -21).attr('width', 220).attr('height', 42).attr('rx', 6).attr('fill', 'transparent')
    nr.append('circle').attr('cx', -8).attr('r', 3.5).attr('fill', 'var(--fg)')
    nr.append('text').attr('x', 6).attr('y', -1).text((n) => n.titulo)
    nr.append('text').attr('class', 'sub').attr('x', 6).attr('y', 14).text((n) => quienLoTiene(datos, n.id))
  }, [datos, ancho, color, listo])

  const porClase = (id: string, clase: string) => datos.enlaces.filter((e) => e.de === id && e.clase === clase)
    .map((e) => datos.derecha.find((r) => r.id === e.a)?.titulo).filter(Boolean).join(', ')
  return <>
    <section className="panel" aria-label="Red">
      <div className="ley">{datos.clases.map((c) => <span key={c.id}><i style={{ background: color.get(c.id) }} />{c.nombre}</span>)}</div>
      <div ref={caja} className="overflow-x-auto"><svg ref={svg} className="graf-red block" role="group" aria-label="Red que une cada elemento con lo que hace" /></div>
    </section>
    <section className="sec" aria-label="La misma información, en tabla">
      <div className="sech"><h2>La misma información, en tabla</h2><span>para leerla de corrido</span></div>
      <div className="rej"><table>
        <thead><tr><th scope="col">Elemento</th>{datos.clases.map((c) => <th key={c.id} scope="col">{c.nombre}</th>)}</tr></thead>
        <tbody>{datos.izquierda.map((n) => <tr key={n.id}>
          <th scope="row">{n.titulo}{n.sub && <small className="dim block text-xs font-normal">{n.sub}</small>}</th>
          {datos.clases.map((c) => <td key={c.id}>{porClase(n.id, c.id) || <span className="no">no tiene</span>}</td>)}
        </tr>)}</tbody>
      </table></div>
    </section>
  </>
}
