import type { MouseEvent, ReactNode } from 'react'
import { useTareaAbierta, type PistaTarea } from '@/hooks/useTareaAbierta'
import { cn } from '@/lib/utils'

/**
 * Toda tarea nombrada en el panel: un enlace de verdad (`?tarea=…`, foco visible, subrayado al pasar) que abre su
 * detalle en el modal sin salir de la sección. Con Ctrl o clic central se abre en otra pestaña como cualquier enlace.
 */
export function EnlaceTarea({ id, titulo, hecha, className, children }: { id: string; titulo: string; className?: string; children?: ReactNode } & Pick<PistaTarea, 'hecha'>) {
  const [, abrir] = useTareaAbierta()
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault(); e.stopPropagation()
    abrir(id, { titulo, hecha })
  }
  return <a href={`?tarea=${encodeURIComponent(id)}`} className={cn('enlace-tarea', className)} data-tarea={id} onClick={onClick}>{children ?? titulo}</a>
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Un texto con las tareas que nombra convertidas en enlaces: «Depende de R109 Munición (bloqueada)» enlaza R109. Busca
 * los títulos de `tareas` (y sus identificadores cortos, como R114) dentro del texto; la tarea `salvo` no se enlaza.
 */
export function ConEnlaces({ texto, tareas, salvo }: { texto: string; tareas: { id: string; titulo: string; hecha?: boolean; ref?: string }[]; salvo?: string }) {
  const candidatos = tareas.filter((t) => t.id !== salvo).flatMap((t) => [
    ...(t.titulo.trim().length >= 4 ? [{ clave: t.titulo.trim(), t }] : []),
    ...(t.ref && /^[A-Za-z]{1,3}\d{1,5}$/.test(t.ref) ? [{ clave: t.ref, t }] : []),
  ]).sort((a, b) => b.clave.length - a.clave.length)
  if (!candidatos.length) return <>{texto}</>
  const patron = new RegExp(`(?<![\\w-])(${candidatos.map((c) => escapar(c.clave)).join('|')})(?![\\w-])`, 'g')
  const partes: ReactNode[] = []
  let desde = 0
  for (const m of texto.matchAll(patron)) {
    const c = candidatos.find((x) => x.clave === m[1])!
    partes.push(texto.slice(desde, m.index), <EnlaceTarea key={m.index} id={c.t.id} titulo={c.t.titulo} hecha={c.t.hecha}>{m[1]}</EnlaceTarea>)
    desde = m.index + m[1].length
  }
  partes.push(texto.slice(desde))
  return <>{partes}</>
}
