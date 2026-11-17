import { useLocation, useNavigate, useSearchParams } from 'react-router'

/** Lo que el enlace sabe de una tarea que quizá no está en este Nomos (de otra persona): su título y si está hecha. */
export interface PistaTarea { titulo?: string; hecha?: boolean }
type Estado = { tareaAbierta?: boolean } & PistaTarea

/**
 * La tarea abierta en el modal, sobre `?tarea=<id>` de la URL: se abre desde cualquier sección sin cambiar de página,
 * recargar la deja abierta y el botón atrás del navegador la cierra. Saltar de una tarea a otra dentro del modal no
 * apila historial (atrás sigue cerrando). `corregir` lleva el foco al campo de corrección.
 */
export function useTareaAbierta(): [id: string | null, abrir: (id: string, opts?: PistaTarea & { corregir?: boolean }) => void, cerrar: () => void] {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const id = params.get('tarea')
  const abrir = (tarea: string, { corregir, ...pista }: PistaTarea & { corregir?: boolean } = {}) => {
    const next = new URLSearchParams(params)
    next.set('tarea', tarea)
    if (corregir) next.set('corregir', '1'); else next.delete('corregir')
    const antes = location.state as Estado | null
    setParams(next, { replace: !!id, state: { tareaAbierta: id ? antes?.tareaAbierta ?? false : true, ...pista } satisfies Estado })
  }
  const cerrar = () => {
    if ((location.state as Estado | null)?.tareaAbierta) { void navigate(-1); return }
    const next = new URLSearchParams(params); next.delete('tarea'); next.delete('corregir')
    setParams(next, { replace: true })
  }
  return [id, abrir, cerrar]
}

/** La pista que dejó el enlace (título y si está hecha) para una tarea que no está en la lista. */
export const usePistaTarea = (): PistaTarea => (useLocation().state as Estado | null) ?? {}
