import type { DatosCalor } from './tipos'

/** Un color por columna (con cinco, los de la rareza de la maqueta: común, poco común, rara, épica, legendaria). */
export const COLOR_COLUMNA = ['var(--faint)', 'var(--ok)', 'var(--run)', 'var(--rev)', 'var(--attn)']

/** Tinte de una celda: proporcional al valor sobre el máximo de la tabla (hasta un 60 % del color). */
export const tinte = (v: number, max: number, i: number) => v > 0 && max > 0
  ? `color-mix(in srgb, ${COLOR_COLUMNA[i % COLOR_COLUMNA.length]} ${Math.round((v / max) * 60)}%, transparent)` : undefined

const fmt = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 2 })

/** Tabla de calor: números que dependen de dos ejes; cuanto más intenso el color, más alto el número. El cero, atenuado. */
export function Calor({ datos }: { datos: DatosCalor }) {
  const max = Math.max(0, ...datos.filas.flatMap((f) => f.valores))
  const conSub = datos.filas.some((f) => f.sub)
  const unidad = datos.unidad ? (datos.unidad === '%' ? ' %' : ` ${datos.unidad}`) : ''
  return <div className="rej"><table className="calor">
    <thead><tr><th scope="col">{conSub ? 'Fuente' : 'Fila'}</th>{conSub && <th scope="col" className="text-left!">Dónde</th>}
      {datos.columnas.map((c, i) => <th key={c} scope="col"><span className="chip" style={{ color: COLOR_COLUMNA[i % COLOR_COLUMNA.length] }}><i />{c}</span></th>)}</tr></thead>
    <tbody>{datos.filas.map((f, fi) => <tr key={`${f.titulo}-${f.sub ?? ''}-${fi}`}>
      <th scope="row">{f.titulo}</th>{conSub && <td className="txt">{f.sub}</td>}
      {f.valores.map((v, i) => <td key={i} style={{ background: tinte(v, max, i) }} data-valor={v}>
        {v ? `${fmt(v)}${unidad}` : <span className="no">0</span>}
      </td>)}
    </tr>)}</tbody>
  </table></div>
}
