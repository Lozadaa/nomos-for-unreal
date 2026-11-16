import { useParams } from 'react-router'
import { useResource } from '@/hooks/useResource'
import { Calor } from '@/tableros/Calor'
import { Fichas } from '@/tableros/Fichas'
import { Galeria } from '@/tableros/Galeria'
import { Lienzo } from '@/tableros/Lienzo'
import { Red } from '@/tableros/Red'
import { nombreVista, type DatosCalor, type DatosFichas, type DatosGaleria, type DatosLienzo, type DatosRed, type Tablero } from '@/tableros/tipos'

/** Lo que se ve de cada vista; los datos ya vienen con la forma fija de su vista (service/src/tableros.ts). */
function Vista({ t, recargar }: { t: Tablero; recargar: () => void }) {
  switch (t.vista) {
    case 'red': return <Red datos={t.datos as DatosRed} />
    case 'calor': return <Calor datos={t.datos as DatosCalor} />
    case 'fichas': return <Fichas datos={t.datos as DatosFichas} />
    case 'galeria': return <Galeria tablero={t.id} datos={t.datos as DatosGaleria} celdas={t.celdas} onCambio={recargar} />
    case 'lienzo': return <Lienzo tablero={t.id} datos={t.datos as DatosLienzo} />
    default: return <p className="dim">Esta vista todavía no se sabe pintar.</p>
  }
}

/** Un tablero del Estudio: su título, para qué es, el aviso si falta algo y su vista. */
export function TableroPagina() {
  const { tablero = '' } = useParams()
  const r = useResource<Tablero>(`/tableros/${encodeURIComponent(tablero)}`, /^tablero\./)
  const t = r.data
  if (r.error && !t) return <div className="cab"><div><h1>Tablero</h1><p>{r.error === 'unknown_tablero' ? `No hay ningún tablero «${tablero}».` : 'No se pudo leer el tablero.'}</p></div></div>
  if (!t) return <p className="dim">Cargando…</p>
  return <>
    <div className="cab">
      <div><h1>{t.titulo}</h1>{t.descripcion && <p>{t.descripcion}</p>}</div>
      <div className="der"><span className="chip">{nombreVista[t.vista] ?? t.vista}</span></div>
    </div>
    {t.aviso && <p className="nota" role="status"><b>Falta algo.</b> {t.aviso}.</p>}
    <Vista t={t} recargar={r.reload} />
    <p className="faint text-xs" title={t.fuente}>Datos del juego, leídos a las {new Date(t.leidoEn).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.</p>
  </>
}
