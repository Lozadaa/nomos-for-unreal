import { useState } from 'react'
import { api } from '@/api'
import { Avatar } from '@/components/Avatar'
import { EnlaceTarea } from '@/components/EnlaceTarea'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAuthedSrc } from '@/hooks/artifact'
import { useResource } from '@/hooks/useResource'
import type { ApprovalItem, Approvals } from '@/lib/approvals'
import { categoria, type Persona } from '@/lib/filas'
import type { Area, Decision, Task } from '@/lib/tasks'
import { patchTask, useStore } from '@/store'
import { useLatestCaptures } from './Produccion'
import { hacer } from './acciones'

/** La pregunta de una Decisión dicha como la diría una persona; las que no se reconocen quedan tal cual. */
export function pregunta(reason: string): string {
  if (/^Tarea parada en «/.test(reason)) return 'Se paró. ¿La retomo o la cancelo?'
  if (/^Lista para integrar/.test(reason)) return 'Está lista. ¿La meto en el juego?'
  if (/NOMOS_DONE/.test(reason)) return 'Se paró sin decir que había terminado. ¿La miro?'
  return reason
}

export interface Toca {
  key: string; taskId: string; titulo: string; pregunta: string; descripcion: string; de: string; imagen: string | null
  /** Título de la tarea (si está en este Nomos): sale como enlace a su detalle. */ tarea?: string
  decision?: Decision; aprobacion?: ApprovalItem
}

/** Lo que espera tu decisión: Decisiones abiertas y aprobaciones pendientes, con su imagen si la hay. */
export function useTeToca() {
  const tasks = useStore((s) => s.tasks)
  const thumbs = useLatestCaptures()
  const decisions = useResource<Decision[]>('/decisions', /^decision\./)
  const approvals = useResource<Approvals>('/approvals', /^approval\.|^artifact\./)
  const tarea = (id: string) => tasks.find((t) => t.id === id)
  const de = (t: Task | undefined) => t ? `${t.title}, ${(categoria[t.area as Area] ?? t.area).toLowerCase()}` : 'Tarea'
  const items: Toca[] = [
    ...(approvals.data?.items ?? []).filter((i) => i.state === 'pending').map((i): Toca => {
      const captura = i.evidence.find((a) => a.kind === 'screenshot' || (a.kind === 'video' && a.previewPath))
      return { key: `a-${i.id}`, taskId: i.taskId, titulo: `¿Apruebas «${i.title}»?`, pregunta: i.title, descripcion: i.summary, de: de(tarea(i.taskId)), tarea: tarea(i.taskId)?.title,
        imagen: captura ? `/artifacts/${encodeURIComponent(captura.id)}/${captura.kind === 'video' ? 'preview' : 'file'}` : thumbs.get(i.taskId) ?? null, aprobacion: i }
    }),
    ...(Array.isArray(decisions.data) ? decisions.data : []).filter((d) => d.state === 'open').map((d): Toca => ({
      key: `d-${d.id}`, taskId: d.taskId, titulo: pregunta(d.reason), pregunta: d.reason, descripcion: d.options.map((o) => o.label).join(', '),
      de: de(tarea(d.taskId)), tarea: tarea(d.taskId)?.title, imagen: thumbs.get(d.taskId) ?? null, decision: d,
    })),
  ]
  const recargar = () => { decisions.reload(); approvals.reload() }
  return { items, recargar, esperan: new Set(items.map((i) => i.taskId)) }
}

function Carta({ item, quien, onHecho }: { item: Toca; quien: Persona; onHecho: () => void }) {
  const src = useAuthedSrc(item.imagen)
  const [rota, setRota] = useState(false)
  const [ajuste, setAjuste] = useState<string | null>(null)
  const d = item.decision, a = item.aprobacion
  const recomendada = d?.options.find((o) => o.recommended) ?? d?.options[0]
  const otras = d?.options.filter((o) => o.id !== recomendada?.id) ?? []
  const resolver = (optionId: string, ok: string) => void hacer(() => api(`/decisions/${encodeURIComponent(d!.id)}/resolve`, { method: 'POST', body: { optionId, by: 'director' } }), ok,
    patchTask(item.taskId, { decisionId: null })).then(onHecho)
  const aprobar = () => d ? resolver(recomendada!.id, `Elegido: ${recomendada!.label}`)
    : void hacer(() => api(`/approvals/${encodeURIComponent(a!.id)}/approve`, { method: 'POST', body: {} }), 'Aprobado').then(onHecho)
  const enviarAjuste = (texto: string) => void hacer(() => a
    ? api(`/approvals/${encodeURIComponent(a.id)}/changes`, { method: 'POST', body: { text: texto } })
    : api('/messages', { method: 'POST', body: { text: `Ajuste sobre «${item.de}»: ${texto}` } }), 'Ajuste enviado').then((ok) => { if (ok) { setAjuste(null); onHecho() } })
  return (
    <article className="carta" aria-label={item.titulo}>
      {src && !rota && <img src={src} alt={`Imagen de ${item.de}`} loading="lazy" onError={() => setRota(true)} />}
      <div className="in">
        <div className="quien"><Avatar nombre={quien.nombre} github={quien.github} size="m" />
          <span>{item.tarea ? <><EnlaceTarea id={item.taskId} titulo={item.tarea} />{item.de.slice(item.tarea.length)}</> : item.de}</span></div>
        <h3>{item.titulo}</h3>
        {item.descripcion && <p className="dim">{d ? `Opciones: ${item.descripcion}.` : item.descripcion}</p>}
        {ajuste !== null && <div className="flex flex-col gap-2">
          <label className="dim text-[13px]" htmlFor={`ajuste-${item.key}`}>¿Qué quieres cambiar?</label>
          <textarea id={`ajuste-${item.key}`} className="campo" value={ajuste} onChange={(e) => setAjuste(e.target.value)} placeholder="Escribe o dicta el ajuste" />
          <div className="acc"><Button size="sm" disabled={!ajuste.trim()} onClick={() => enviarAjuste(ajuste.trim())}>Enviar ajuste</Button>
            <Button size="sm" variant="outline" onClick={() => setAjuste(null)}>Cancelar</Button></div>
        </div>}
        <div className="acc">
          <Button onClick={aprobar} title={d ? `Elige «${recomendada?.label}»` : undefined}>Aprobar</Button>
          <Button variant="outline" onClick={() => setAjuste(ajuste ?? '')}>Ajustar</Button>
          {d ? <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" disabled={!otras.length} title={otras.length ? undefined : 'No hay otra opción'} />}>Otra opción</DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-auto min-w-48">
              {otras.map((o) => <DropdownMenuItem key={o.id} onClick={() => resolver(o.id, `Elegido: ${o.label}`)}>{o.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
            : <Button variant="outline" onClick={() => enviarAjuste('Quiero ver otra opción.')}>Otra opción</Button>}
        </div>
      </div>
    </article>
  )
}

/** Tarjetas de «Te toca a ti»; sin nada pendiente, una frase. */
export function TeToca({ items, quien, onHecho }: { items: Toca[]; quien: Persona; onHecho: () => void }) {
  if (!items.length) return <p className="dim">Nada espera tu decisión. Lo demás avanza solo.</p>
  return <div className="toca">{items.map((i) => <Carta key={i.key} item={i} quien={quien} onHecho={onHecho} />)}</div>
}
