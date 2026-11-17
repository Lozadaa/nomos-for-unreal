import { Avatar } from '@/components/Avatar'
import { ConMenu, type Entradas } from '@/components/MenuTarea'
import { tiempo, type Fila } from '@/lib/filas'
import { cn } from '@/lib/utils'

/** Cabecera de la tabla de tareas (en móvil no sale: cada fila se apila). */
export const CabeceraTareas = () => <div className="filah" aria-hidden><span>Prioridad</span><span /><span>Tarea</span><span>Categoría</span><span>Estado</span><span>Avance</span><span>Tiempo</span></div>

/**
 * Una tarea en una línea: prioridad, cara de quien la lleva, título y lo que hace ahora, categoría, estado, avance y
 * «40 de 90 min». Clic la abre; clic derecho o «⋯» dan sus acciones.
 */
export function FilaTarea({ fila, nivel, entradas, onOpen }: { fila: Fila; nivel: 1 | 2 | 3 | null; entradas: Entradas; onOpen: (f: Fila) => void }) {
  const t = tiempo(fila)
  const conTiempo = fila.minutos !== null || !!fila.previstos
  return (
    <ConMenu titulo={fila.titulo} entradas={entradas}>
      <button type="button" className="fila" data-task-id={fila.id} onClick={() => onOpen(fila)}>
        {nivel ? <span className={`chip p${nivel}`} title={`Prioridad ${nivel}`}><i />P{nivel}</span> : <span aria-hidden />}
        <Avatar nombre={fila.dueno.nombre} github={fila.dueno.github} />
        <span className="t"><b>{fila.titulo}</b>{fila.motivo ? <small className="mal">{fila.motivo}</small> : (fila.ahora || fila.que) && <small>{fila.ahora || fila.que}</small>}</span>
        <span className="est">
          <span className="dim">{fila.categoria}</span>
          <span className={`chip ${fila.estado.clase}`}><i />{fila.estado.texto}</span>
          {/* sin dato de tiempo (tareas de otra persona, o sin empezar ni previsión): hueco, no ceros */}
          {/* sin minutos previstos no hay barra: no hay contra qué medir */}
          {fila.previstos ? <span className={cn('barra', t.pasa && 'pasa')}><i style={{ width: `${t.pct}%` }} /></span> : <span aria-hidden />}
          {conTiempo ? <span className={cn('tiempo', t.pasa && 'pasa')}>{t.texto}</span> : <span aria-hidden />}
        </span>
      </button>
    </ConMenu>
  )
}
