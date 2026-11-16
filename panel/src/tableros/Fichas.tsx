import type { DatosFichas } from './tipos'

/** Catálogo de fichas: muchas cosas del mismo tipo en una tabla, agrupadas con su cabecera de grupo. */
export function Fichas({ datos }: { datos: DatosFichas }) {
  const n = datos.columnas.length
  return <div className="rej"><table>
    <thead><tr>{datos.columnas.map((c) => <th key={c.id} scope="col">{c.nombre}</th>)}</tr></thead>
    {datos.grupos.map((g, gi) => <tbody key={`${g.titulo}-${gi}`}>
      {g.titulo && <tr className="grupo"><th colSpan={n} scope="rowgroup">{g.titulo}</th></tr>}
      {g.filas.map((f, fi) => <tr key={fi}>{datos.columnas.map((c, ci) => ci === 0
        ? <th key={c.id} scope="row">{f[c.id] || <span className="no">sin dato</span>}</th>
        : <td key={c.id}>{f[c.id] || <span className="no">sin dato</span>}</td>)}</tr>)}
    </tbody>)}
  </table></div>
}
