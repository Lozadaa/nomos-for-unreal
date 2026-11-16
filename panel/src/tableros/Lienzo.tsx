import { useEffect, useMemo, useRef, useState } from 'react'
import * as d3 from 'd3'
import { Maximize } from 'lucide-react'
import { useAuthedSrc } from '@/hooks/artifact'
import { rutaMedio, type DatosLienzo } from './tipos'

const ANCHO = 190, PASO_X = 230, PASO_Y = 270
type Pos = Record<string, { x: number; y: number }>

/** Colocación inicial: cada nodo en la columna de su paso (el camino más largo desde un inicio) y en su fila dentro de ella. */
export function colocar(datos: DatosLienzo): Pos {
  const nivel = new Map<string, number>(datos.nodos.map((n) => [n.id, 0]))
  for (let vuelta = 0; vuelta < datos.nodos.length; vuelta++)
    for (const [a, b] of datos.aristas) if (nivel.has(a) && nivel.has(b) && nivel.get(b)! < nivel.get(a)! + 1) nivel.set(b, nivel.get(a)! + 1)
  const fila = new Map<number, number>()
  return Object.fromEntries(datos.nodos.map((n) => {
    const col = nivel.get(n.id)!, f = fila.get(col) ?? 0
    fila.set(col, f + 1)
    return [n.id, { x: 20 + col * PASO_X, y: 20 + f * PASO_Y }]
  }))
}

const clave = (tablero: string) => `nomos.lienzo.${tablero}`
function recordadas(tablero: string): Pos {
  try { return JSON.parse(localStorage.getItem(clave(tablero)) ?? '{}') as Pos } catch { return {} }
}

function Imagen({ ruta }: { ruta?: string }) {
  const src = useAuthedSrc(ruta ? rutaMedio(ruta) : null)
  return src ? <img src={src} alt="" draggable={false} /> : <div className="hueco">{ruta ? '' : 'sin imagen todavía'}</div>
}

/**
 * Lienzo de pasos: cada tarjeta es un paso; las verdes están hechas y la ámbar espera tu decisión. Arrastrar el fondo
 * mueve, la rueda acerca, las tarjetas se recolocan y su sitio se recuerda por tablero. Al abrir, lo que te toca queda a la vista.
 */
export function Lienzo({ tablero, datos }: { tablero: string; datos: DatosLienzo }) {
  const cv = useRef<HTMLDivElement>(null)
  const mundo = useRef<HTMLDivElement>(null)
  const inicial = useMemo(() => ({ ...colocar(datos), ...recordadas(tablero) }), [datos, tablero])
  const [pos, setPos] = useState<Pos>(inicial)
  const zoom = useRef<d3.ZoomBehavior<HTMLDivElement, unknown> | null>(null)
  const estado = new Map(datos.nodos.map((n) => [n.id, n.estado]))
  const link = d3.linkHorizontal<{ source: [number, number]; target: [number, number] }, [number, number]>()
  const alto = (id: string) => cv.current?.querySelector<HTMLElement>(`[data-nodo="${CSS.escape(id)}"]`)?.offsetHeight ?? 160
  const claseArista = (a: string, b: string) => estado.get(b) === 'hecho' ? 'ok' : estado.get(b) === 'toca' && estado.get(a) === 'hecho' ? 'aqui' : ''
  const ancho = Math.max(...Object.values(pos).map((p) => p.x + ANCHO), 400), altoMundo = Math.max(...Object.values(pos).map((p) => p.y + 200), 300)

  useEffect(() => {
    const el = cv.current, w = mundo.current
    if (!el || !w) return
    const z = d3.zoom<HTMLDivElement, unknown>().scaleExtent([0.3, 2])
      .filter((e: Event) => !(e.target as Element).closest('.nodo') && !(e.target as Element).closest('.cvctl'))
      .on('zoom', (e) => { w.style.transform = `translate(${e.transform.x}px,${e.transform.y}px) scale(${e.transform.k})` })
    zoom.current = z
    const sel = d3.select(el).call(z)
    // al abrir, el nodo que te toca a la vista
    const toca = datos.nodos.find((n) => n.estado === 'toca'), p = toca ? inicial[toca.id] : null
    const k = el.clientWidth && el.clientWidth < 700 ? 0.8 : 1
    const tx = p && el.clientWidth && (p.x + ANCHO) * k + 48 > el.clientWidth ? el.clientWidth / 2 - (p.x + ANCHO / 2) * k : 24
    sel.call(z.transform, d3.zoomIdentity.translate(tx, 24).scale(k))
    return () => { sel.on('.zoom', null) }
  }, [datos, inicial])

  // arrastrar una tarjeta la recoloca; el sitio se guarda por tablero
  useEffect(() => {
    const el = cv.current
    if (!el) return
    const nodos = d3.select(el).selectAll<HTMLDivElement, unknown>('.nodo')
    nodos.call(d3.drag<HTMLDivElement, unknown>().on('drag', function (e) {
      const id = this.dataset.nodo!, k = d3.zoomTransform(el).k
      setPos((antes) => {
        const p = antes[id], ahora = { ...antes, [id]: { x: p.x + e.dx / k, y: p.y + e.dy / k } }
        try { localStorage.setItem(clave(tablero), JSON.stringify(ahora)) } catch { /* sin almacenamiento: dura esta visita */ }
        return ahora
      })
    }))
    return () => { nodos.on('.drag', null) }
  }, [datos, tablero])

  const escalar = (f: number) => { if (cv.current && zoom.current) d3.select(cv.current).transition().duration(200).call(zoom.current.scaleBy, f) }
  const verTodo = () => {
    const el = cv.current
    if (!el || !zoom.current) return
    const k = Math.min(1, (el.clientWidth - 40) / (ancho + 20) || 1)
    d3.select(el).transition().duration(250).call(zoom.current.transform, d3.zoomIdentity.translate(20, Math.max(16, (el.clientHeight - altoMundo * k) / 2)).scale(k))
  }
  return (
    <div className="cv" ref={cv} aria-label="Lienzo de pasos" role="group">
      <div className="cvw" ref={mundo}>
        <svg width={ancho} height={altoMundo} aria-hidden>
          {datos.aristas.filter(([a, b]) => pos[a] && pos[b]).map(([a, b]) => <path key={`${a}-${b}`} className={claseArista(a, b)}
            d={link({ source: [pos[a].x + ANCHO, pos[a].y + alto(a) / 2], target: [pos[b].x, pos[b].y + alto(b) / 2] }) ?? ''} />)}
        </svg>
        {datos.nodos.map((n) => <div key={n.id} className={`nodo n-${n.estado}`} data-nodo={n.id} style={{ left: pos[n.id]?.x, top: pos[n.id]?.y }}
          aria-label={`${n.titulo}: ${n.estado === 'hecho' ? 'hecho' : n.estado === 'toca' ? 'te toca decidir' : 'pendiente'}`}>
          <Imagen ruta={n.imagen} />
          <div className="in"><b>{n.titulo}</b>{n.nota && <small>{n.nota}</small>}</div>
        </div>)}
      </div>
      <div className="cvayuda">Arrastra para moverte</div>
      <div className="cvctl">
        <button type="button" aria-label="Acercar" title="Acercar" onClick={() => escalar(1.25)}>+</button>
        <button type="button" aria-label="Alejar" title="Alejar" onClick={() => escalar(0.8)}>−</button>
        <button type="button" aria-label="Ver todo" title="Ver todo" onClick={verTodo}><Maximize className="size-4" aria-hidden /></button>
      </div>
    </div>
  )
}
