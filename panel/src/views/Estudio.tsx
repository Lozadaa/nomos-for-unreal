import { useState } from 'react'
import { Link } from 'react-router'
import { Flame, LayoutGrid, Network, PlayCircle, Workflow } from 'lucide-react'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { useResource } from '@/hooks/useResource'
import { nombreVista, type TableroResumen, type Vista, type VistaCatalogo } from '@/tableros/tipos'
import { hacer } from './acciones'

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
        const Icon = icono[t.vista] ?? LayoutGrid
        return <Link key={t.id} to={`/estudio/${encodeURIComponent(t.id)}`} className="tbc">
          <span className="vista" aria-hidden><Icon className="size-10" strokeWidth={1.2} /></span>
          <span className="in">
            <span className="chip mb-1.5 self-start">{nombreVista[t.vista] ?? t.vista}</span>
            <h3>{t.titulo}</h3>
            {t.descripcion && <small>{t.descripcion}</small>}
            <small className="faint">Lee {t.fuente}</small>
          </span>
        </Link>
      })}
    </div> : !tableros.loading && <section className="panel" aria-label="Sin tableros">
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
