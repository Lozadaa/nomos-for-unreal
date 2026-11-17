import { useState } from 'react'
import { Link } from 'react-router'
import { Flame, LayoutGrid, Network, PlayCircle, Workflow } from 'lucide-react'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/hooks/useResource'
import { useAuthedSrc } from '@/hooks/artifact'
import { tinte } from '@/tableros/Calor'
import { MedioVivo } from '@/tableros/Galeria'
import { nombreVista, rutaMedio, type TableroResumen, type Vista, type VistaCatalogo, type VistaPrevia } from '@/tableros/tipos'
import { hacer } from './acciones'

/** La vista previa del tablero: su imagen, su animación o una franja de su tabla de calor; el icono solo si no trae nada. */
function Previa({ previa, vista, titulo }: { previa?: VistaPrevia; vista: Vista; titulo: string }) {
  const ruta = previa && previa.tipo === 'imagen' ? rutaMedio(previa.url) : null
  const src = useAuthedSrc(ruta && ruta.startsWith('/') ? ruta : null) ?? (ruta && !ruta.startsWith('/') ? ruta : null)
  if (previa?.tipo === 'calor') return <span className="vista calor-previa" aria-hidden>
    {previa.filas.map((f, i) => <span key={i} className="flex gap-0.5">{f.map((v, j) => <span key={j} className="h-full flex-1 rounded-[3px] bg-s3" style={{ background: tinte(v, 1, j) }} />)}</span>)}
  </span>
  if (previa && (previa.tipo === 'video' || previa.tipo === 'tira')) return <span className="vista"><MedioVivo medio={previa} titulo={`Vista previa de ${titulo}`} /></span>
  if (src) return <span className="vista"><img src={src} alt="" loading="lazy" /></span>
  const Icon = icono[vista] ?? LayoutGrid
  return <span className="vista" aria-hidden><Icon className="size-10" strokeWidth={1.2} /></span>
}

const icono: Record<Vista, typeof Network> = { red: Network, calor: Flame, galeria: PlayCircle, lienzo: Workflow, fichas: LayoutGrid }

/** Formulario «Pedir un tablero nuevo»: el texto va al director por el chat de siempre; él elige la vista y lo rellena. */
function Pedir() {
  const [texto, setTexto] = useState('')
  const pedir = () => void hacer(() => api('/messages', { method: 'POST', body: { text: `Quiero un tablero nuevo en el Estudio: ${texto.trim()}` } }),
    'Pedido: el director prepara el tablero').then((ok) => { if (ok) setTexto('') })
  return <div className="sec">
    <h2>Pedir un tablero nuevo</h2>
    <label htmlFor="pide" className="dim text-[13px]">Dilo con tus palabras. La IA decide qué vista lo enseña mejor.</label>
    <textarea id="pide" className="campo" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Por ejemplo: los enemigos con su vida, su daño y lo que sueltan" />
    <div className="acc"><Button disabled={!texto.trim()} onClick={pedir}>Pedir tablero</Button></div>
  </div>
}

/**
 * Estudio: un tablero por cada cosa del juego que quieres tener a la vista. La IA elige cómo enseñarla y la rellena con
 * los datos del juego; si el juego cambia, el tablero cambia solo.
 */
export function Estudio() {
  const tableros = useResource<TableroResumen[]>('/tableros', /^tablero\./)
  const vistas = useResource<VistaCatalogo[]>('/tableros/vistas')
  const lista = Array.isArray(tableros.data) ? tableros.data : []
  return <>
    <div className="cab"><div><h1>Estudio</h1>
      <p>Un tablero por cada cosa del juego que quieres tener a la vista. La IA elige cómo enseñarla y la rellena con los datos del juego.</p></div></div>
    {lista.length ? <div className="tbs">
      {lista.map((t) => {
        return <Link key={t.id} to={`/estudio/${encodeURIComponent(t.id)}`} className="tbc">
          <Previa previa={t.vistaPrevia} vista={t.vista} titulo={t.titulo} />
          <span className="in">
            <span className="chip mb-1.5 self-start">{nombreVista[t.vista] ?? t.vista}</span>
            <h3>{t.titulo}</h3>
            {t.descripcion && <small>{t.descripcion}</small>}
          </span>
        </Link>
      })}
    </div> : tableros.loading ? <div className="tbs" role="status" aria-label="Cargando tableros">
      {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-56 rounded-xl" />)}
    </div> : <section className="panel" aria-label="Sin tableros">
      <h2>Todavía no hay tableros</h2>
      <p className="dim max-w-[70ch]">Un tablero enseña una parte del juego tal como está en sus archivos: las armas y sus ataques, la rareza del botín, cada
        animación moviéndose. Pide el primero abajo con tus palabras, por ejemplo «las armas con lo que hace cada botón».</p>
    </section>}
    <section className="panel pedir" aria-label="Pedir un tablero">
      <Pedir />
      <div className="sec">
        <h2>Vistas que la IA sabe usar</h2>
        <dl className="vistas">{(vistas.data ?? []).map((v) => <div key={v.id} className="contents"><dt>{v.nombre}</dt><dd>{v.sirvePara}</dd></div>)}</dl>
      </div>
    </section>
  </>
}
