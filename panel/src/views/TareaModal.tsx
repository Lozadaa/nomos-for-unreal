import { useEffect, useRef, useState } from 'react'
import { api } from '@/api'
import { Avatar } from '@/components/Avatar'
import { ConEnlaces, EnlaceTarea } from '@/components/EnlaceTarea'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useAuthedSrc } from '@/hooks/artifact'
import { BRAND } from '@/lib/brand'
import { tiempo, type Fila } from '@/lib/filas'
import { shortId } from '@/lib/tasks'
import { cn } from '@/lib/utils'
import { TechnicalTabs, useRunAgents, useTaskDetail } from './TaskSheet'
import { hacer, type AccionesTarea } from './acciones'

/** Lo técnico (cambios, pruebas, registro del worker) solo se pide al desplegarlo. */
function Tecnico({ fila }: { fila: Fila }) {
  const { detail, failed, reload } = useTaskDetail(fila.id)
  const { runAgents } = useRunAgents(detail, fila.task)
  if (failed && !detail) return <p role="alert" className="mt-2 text-bad">No se pudo cargar el detalle técnico.</p>
  if (!detail) return <p className="mt-2">Cargando…</p>
  return <div className="mt-2 rounded-lg border"><TechnicalTabs id={fila.id} task={fila.task ?? detail.task} detail={detail} runAgents={runAgents} onStale={reload} /></div>
}

/**
 * La tarea en un modal: qué se pidió, qué hace ahora, cuánto lleva, quién la lleva, su última captura y cómo
 * corregirla, apurarla o pararla. Lo técnico va plegado al final.
 */
export function TareaModal({ fila, nivel, captura, corregir = false, acciones, lista = [], onClose }: {
  fila: Fila; nivel: 1 | 2 | 3 | null; captura?: string | null; corregir?: boolean; acciones: AccionesTarea
  /** Las demás tareas: cualquiera que se nombre aquí («Depende de R109…») es un enlace que salta a ella en este modal. */
  lista?: Fila[]; onClose: () => void
}) {
  const src = useAuthedSrc(captura ?? null)
  const [rota, setRota] = useState(false)
  const [texto, setTexto] = useState('')
  const [tecnico, setTecnico] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)
  const t = tiempo(fila)
  const ajena = !!fila.ajena
  const atascada = !ajena && !!fila.motivo
  const nombradas = lista.map((f) => ({ id: f.id, titulo: f.titulo, hecha: !f.abierta, ref: f.task?.id ?? f.ajena?.id }))
  const deps = (fila.task?.dependsOn ?? []).map((d) => lista.find((f) => f.id === d) ?? { id: d, titulo: d, abierta: true })
  useEffect(() => { if (corregir) setTimeout(() => campo.current?.focus(), 50) }, [corregir])
  const enviar = () => void hacer(() => ajena
    ? api('/team/ask', { method: 'POST', body: { to: fila.dueno.nombre, title: fila.titulo, text: texto.trim() } })
    : api('/messages', { method: 'POST', body: { text: `Cambios en «${fila.titulo}» (${shortId(fila.id)}): ${texto.trim()}` } }),
  ajena ? `Petición enviada a ${fila.dueno.nombre}` : 'Corrección enviada').then((ok) => { if (ok) setTexto('') })
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="dlg-po" showCloseButton={false}>
        {src && !rota && <img className="gr" src={src} alt="Última captura de la tarea" onError={() => setRota(true)} />}
        <div className="cu">
          <header><DialogTitle render={<h2 />}>{fila.titulo}</DialogTitle><Button size="sm" variant="outline" onClick={onClose}>Cerrar</Button></header>
          <DialogDescription render={<div className="acc" />}>
            <span className={`chip p${nivel ?? 0}`}><i />{nivel ? `Prioridad ${nivel}` : 'Sin prioridad'}</span>
            <span className={`chip ${fila.estado.clase}`}><i />{fila.estado.texto}</span>
            <span className="chip">{fila.categoria}</span>
          </DialogDescription>
          <dl>
            <dt>Qué se pidió</dt><dd><ConEnlaces texto={fila.que || fila.titulo} tareas={nombradas} salvo={fila.id} /></dd>
            {fila.motivo ? <><dt>Por qué está parada</dt><dd className="text-bad">{fila.motivo}</dd></>
              : fila.ahora && <><dt>Ahora mismo</dt><dd><ConEnlaces texto={fila.ahora} tareas={nombradas} salvo={fila.id} /></dd></>}
            {deps.length > 0 && <><dt>Depende de</dt><dd className="flex flex-col gap-1">
              {deps.map((d) => <span key={d.id}><EnlaceTarea id={d.id} titulo={d.titulo} hecha={!d.abierta} /></span>)}
            </dd></>}
            {!ajena && <><dt>Tiempo</dt><dd className={cn(t.pasa && 'text-bad')}>{t.largo}</dd></>}
            <dt>La lleva</dt><dd className="flex items-center gap-2"><Avatar nombre={fila.dueno.nombre} github={fila.dueno.github} size="m" />{fila.dueno.nombre}</dd>
          </dl>
          <div>
            <label htmlFor="correccion" className="dim mb-1.5 block text-[13px]">{ajena ? `Pedirle algo a ${fila.dueno.nombre}` : 'Añadir una corrección'}</label>
            <textarea id="correccion" ref={campo} className="campo" value={texto} onChange={(e) => setTexto(e.target.value)}
              placeholder={ajena ? 'Qué necesitas de esta tarea' : 'Escribe o dicta lo que quieres cambiar'} />
          </div>
          <div className="acc">
            {/* atascada: lo primero es volver a intentarlo */}
            {atascada && <Button onClick={() => acciones.reintentar(fila)}>Reintentar</Button>}
            <Button variant={atascada ? 'outline' : 'default'} disabled={!texto.trim()} onClick={enviar}>{ajena ? 'Enviar petición' : 'Enviar corrección'}</Button>
            {!ajena && <>
              <Button variant="outline" disabled={!fila.abierta} onClick={() => acciones.apurar(fila)}>Apurar</Button>
              <Button variant="outline" disabled={!fila.abierta} onClick={() => acciones.parar(fila)}>Parar aquí</Button>
            </>}
          </div>
          {ajena ? <p className="dim text-[13px]">Es de {fila.dueno.nombre}: solo su {BRAND.short} la mueve.</p>
            : <details className="detalle" onToggle={(e) => setTecnico((e.target as HTMLDetailsElement).open)}>
              <summary>Detalle técnico</summary>
              {tecnico && <Tecnico fila={fila} />}
            </details>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
