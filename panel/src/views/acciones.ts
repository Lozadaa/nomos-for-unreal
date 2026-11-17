import { api } from '@/api'
import { toasts } from '@/feel/toasts'
import type { Entradas } from '@/components/MenuTarea'
import { BRAND } from '@/lib/brand'
import { humanError } from '@/lib/errors'
import type { Fila } from '@/lib/filas'
import { patchTask } from '@/store'

/** Ejecuta una acción con su aviso; si falla, deshace lo optimista y lo dice en una frase. */
export async function hacer(run: () => Promise<unknown>, ok: string, deshacer?: () => void): Promise<boolean> {
  try { await run(); toasts.success({ title: ok }); return true }
  catch (e) { deshacer?.(); toasts.error({ title: 'No se pudo hacer', description: humanError(e instanceof Error ? e : new Error(String(e))) }); return false }
}

export interface AccionesTarea {
  apurar: (f: Fila) => void
  parar: (f: Fila) => void
  /** Pone `f` justo delante de `otra` en la cola. */
  moverAntes: (f: Fila, otra: Fila) => void
  /** Atascada: la recuperación que ya existe (reintentar el cierre, reconciliar el worker) o, si no hay, pedírsela al director. */
  reintentar: (f: Fila) => void
}

const ruta = (id: string, que: string) => `/tasks/${encodeURIComponent(id)}/${que}`

/** El planificador arranca antes la prioridad mayor: apurar = una más que la más alta de las abiertas. */
export function acciones(todas: Fila[]): AccionesTarea {
  const prioridad = (f: Fila, p: number) => void hacer(() => api(ruta(f.id, 'priority'), { method: 'POST', body: { priority: p } }),
    'Prioridad cambiada', patchTask(f.id, { priority: p }))
  return {
    apurar: (f) => {
      const max = Math.max(0, ...todas.filter((o) => o.abierta && o.task && o.id !== f.id).map((o) => o.prioridad ?? 0))
      void hacer(() => api(ruta(f.id, 'priority'), { method: 'POST', body: { priority: max + 1 } }), 'La tarea pasa a ser la primera de la cola',
        patchTask(f.id, { priority: max + 1 }))
    },
    parar: (f) => void hacer(() => api(ruta(f.id, 'hold'), { method: 'POST', body: { reason: 'Parada desde el panel' } }), 'La tarea se detiene sin perder el trabajo'),
    moverAntes: (f, otra) => prioridad(f, (otra.prioridad ?? 0) + 1),
    reintentar: (f) => {
      const estado = f.task?.state ?? ''
      void hacer(() => estado === 'cerrando' ? api(ruta(f.id, 'finalize'), { method: 'POST', body: {} })
        : ['pendiente', 'preparada', 'implementando'].includes(estado) ? api(ruta(f.id, 'reconcile'), { method: 'POST', body: {} })
          : api('/messages', { method: 'POST', body: { text: `Reintenta «${f.titulo}» (${f.id}): ${f.motivo ?? 'se quedó parada'}.` } }),
      'Se vuelve a intentar')
    },
  }
}

/** Entradas del menú de clic derecho (y del «⋯») de una fila. */
export function entradasTarea(f: Fila, a: AccionesTarea, abrir: (f: Fila, corregir?: boolean) => void, mover: (f: Fila) => void): Entradas {
  if (f.ajena) {
    const motivo = `Es de ${f.dueno.nombre}: solo su ${BRAND.short} la mueve`
    return [{ label: 'Pedirle algo', onSelect: () => abrir(f, true) }, '-', { label: 'Apurar', motivo }, { label: 'Parar aquí', motivo }]
  }
  const cerrada = f.abierta ? undefined : 'La tarea ya está hecha'
  return [
    { label: 'Apurar', onSelect: f.abierta ? () => a.apurar(f) : undefined, motivo: cerrada },
    { label: 'Parar aquí', onSelect: f.abierta ? () => a.parar(f) : undefined, motivo: cerrada },
    { label: 'Añadir una corrección', onSelect: () => abrir(f, true) },
    { label: 'Mover antes de otra', onSelect: f.abierta ? () => mover(f) : undefined, motivo: cerrada },
    '-',
    // ponytail: el servicio aún no tiene ruta para cambiar el responsable; se habilita cuando exista
    { label: 'Cambiar quién la hace', motivo: 'Todavía no se puede: el servicio no tiene cómo cambiar quién la hace' },
  ]
}
