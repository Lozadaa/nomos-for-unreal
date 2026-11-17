import { useState, type CSSProperties } from 'react'
import { api } from '@/api'
import { ConMenu, type Entradas } from '@/components/MenuTarea'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useAuthedSrc } from '@/hooks/artifact'
import { cn } from '@/lib/utils'
import { hacer } from '@/views/acciones'
import { EnlaceTarea } from '@/components/EnlaceTarea'
import { useStore } from '@/store'
import { rutaMedio, type Celda, type DatosGaleria, type Medio } from './tipos'

/** Sello de estado sobre la casilla: Bien, Con error o Sin revisar (y Arreglándose si hay una tarea con su reporte). */
const SELLO: Record<Celda['estado'], [string, string]> = { bien: ['ok', 'Bien'], error: ['mal', 'Con error'], 'sin revisar': ['', 'Sin revisar'] }
const quieto = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** El medio de una casilla, moviéndose: vídeo en bucle y silenciado, o tira de cuadros animada con `steps`. */
export function MedioVivo({ medio, titulo, grande = false }: { medio: Medio; titulo: string; grande?: boolean }) {
  const src = useAuthedSrc(rutaMedio(medio.url).startsWith('/') ? rutaMedio(medio.url) : null) ?? (rutaMedio(medio.url).startsWith('/') ? null : medio.url)
  const quietoAhora = quieto()
  if (!src) return <span className="medio" aria-label={titulo} role="img" />
  if (medio.tipo === 'video') return <video className="medio" src={src} aria-label={titulo} muted loop playsInline autoPlay={!quietoAhora} controls={grande} preload="metadata" />
  if (medio.tipo === 'tira') {
    const cuadros = Math.max(1, medio.cuadros ?? 6)
    return <span className={cn('medio spr', cuadros === 1 && 'fija')} role="img" aria-label={titulo}
      style={{ backgroundImage: `url(${src})`, '--cuadros': cuadros, '--pasos': cuadros } as CSSProperties} />
  }
  return <img className="medio" src={src} alt={titulo} loading="lazy" />
}

type Casilla = { fila: DatosGaleria['filas'][number]; celda: DatosGaleria['filas'][number]['celdas'][number] }

/**
 * Galería en movimiento: una fila por personaje y una casilla por animación que se reproduce sola. Clic la abre grande;
 * clic derecho o «⋯» la dan por buena o reportan un error. Los reportes se juntan y salen en una sola tarea.
 */
export function Galeria({ tablero, datos, celdas = {}, onCambio }: { tablero: string; datos: DatosGaleria; celdas?: Record<string, Celda>; onCambio: () => void }) {
  const [abierta, setAbierta] = useState<{ c: Casilla; reportar: boolean } | null>(null)
  const [nota, setNota] = useState('')
  const [local, setLocal] = useState<Record<string, Celda['estado']>>({})
  const estado = (id: string): Celda['estado'] => local[id] ?? celdas[id]?.estado ?? 'sin revisar'
  const marcar = async (id: string, e: Celda['estado'], texto?: string) => {
    setLocal((l) => ({ ...l, [id]: e }))
    const ok = await hacer(() => api(`/tableros/${encodeURIComponent(tablero)}/celdas/${encodeURIComponent(id)}`, { method: 'POST', body: { estado: e, ...(texto ? { nota: texto } : {}) } }),
      e === 'bien' ? 'Marcada como revisada y bien' : 'Error añadido a los reportes', () => setLocal((l) => { const { [id]: _, ...r } = l; return r }))
    if (ok) onCambio()
    return ok
  }
  const todas = datos.filas.flatMap((f) => f.celdas.map((c) => c.id))
  const errores = todas.filter((id) => estado(id) === 'error').length
  const revisadas = todas.filter((id) => estado(id) !== 'sin revisar').length
  // la tarea que sale de los reportes queda nombrada con su enlace: se abre su detalle sin salir del tablero
  const [creada, setCreada] = useState<string | null>(null)
  const titulo = useStore((s) => s.tasks.find((t) => t.id === creada)?.title)
  const enviar = () => void hacer(() => api<{ taskId: string | null }>(`/tableros/${encodeURIComponent(tablero)}/reportes`, { method: 'POST', body: {} }).then((r) => setCreada(r?.taskId ?? null)),
    errores === 1 ? 'Se crea una tarea con el reporte' : `Se crea una sola tarea con los ${errores} reportes`).then(onCambio)
  const entradas = (c: Casilla): Entradas => [
    { label: 'Está bien', onSelect: () => void marcar(c.celda.id, 'bien') },
    { label: 'Reportar un error', onSelect: () => { setNota(''); setAbierta({ c, reportar: true }) } },
  ]
  const actual = abierta?.c
  return <>
    <div className="cab -mt-2">
      <p className="dim" role="status">{`${revisadas} de ${todas.length} revisadas${errores ? `, ${errores} con errores` : ''}.`}</p>
      {errores > 0 && <div className="der"><Button onClick={enviar}>{errores === 1 ? 'Enviar 1 reporte' : `Enviar ${errores} reportes`}</Button></div>}
    </div>
    {creada && <p className="dim -mt-2">Los reportes van en la tarea <EnlaceTarea id={creada} titulo={titulo ?? 'de los reportes'} />.</p>}
    <section className="panel gap-0" aria-label="Galería">
      {datos.filas.map((f) => <div key={f.id} className="anim-fila">
        <div className="anim-quien"><b>{f.titulo}</b>{f.sub && <small>{f.sub}</small>}
          <div className="dim mt-2.5 text-[13px]">{f.celdas.filter((c) => estado(c.id) !== 'sin revisar').length} de {f.celdas.length} revisadas</div></div>
        <div className="cels">{f.celdas.map((c) => {
          const [clase, texto] = SELLO[estado(c.id)]
          return <ConMenu key={c.id} titulo={`${f.titulo}, ${c.titulo}`} entradas={entradas({ fila: f, celda: c })} className="envoltura">
            <button type="button" className={cn('cel', estado(c.id) === 'error' && 'mal')} onClick={() => { setNota(''); setAbierta({ c: { fila: f, celda: c }, reportar: false }) }}
              aria-label={`${f.titulo}, ${c.titulo}: ${texto}`}>
              <MedioVivo medio={c.media} titulo={`${c.titulo} de ${f.titulo}`} />
              <span className={cn('sello', clase)}>{texto}</span>
              <span className="pie-c"><b>{c.titulo}</b></span>
            </button>
          </ConMenu>
        })}</div>
      </div>)}
    </section>
    {actual && <Dialog open onOpenChange={(o) => { if (!o) setAbierta(null) }}>
      <DialogContent className="dlg-po" showCloseButton={false}>
        <div className="cu">
          <header><div className="flex-1"><DialogTitle render={<h2 />}>{actual.celda.titulo}</DialogTitle><DialogDescription>{actual.fila.titulo}</DialogDescription></div>
            <span className="chip">{SELLO[estado(actual.celda.id)][1]}</span><Button size="sm" variant="outline" onClick={() => setAbierta(null)}>Cerrar</Button></header>
          <div className="grid place-items-center overflow-hidden rounded-lg bg-s3"><div className="w-[min(360px,100%)]"><MedioVivo medio={actual.celda.media} titulo={`${actual.celda.titulo} de ${actual.fila.titulo}`} grande /></div></div>
          {celdas[actual.celda.id]?.nota && <p className="nota"><b>Error reportado.</b> {celdas[actual.celda.id].nota}</p>}
          <div>
            <label htmlFor="nota-celda" className="dim mb-1.5 block text-[13px]">¿Qué está mal en esta animación?</label>
            <textarea id="nota-celda" className="campo" autoFocus={abierta.reportar} value={nota} onChange={(e) => setNota(e.target.value)}
              placeholder="Escribe o dicta el error. No hace falta decir de qué personaje hablas." />
          </div>
          <div className="acc">
            <Button disabled={!nota.trim()} onClick={() => void marcar(actual.celda.id, 'error', nota.trim()).then((ok) => { if (ok) setAbierta(null) })}>Reportar error</Button>
            <Button variant="outline" onClick={() => void marcar(actual.celda.id, 'bien').then((ok) => { if (ok) setAbierta(null) })}>Está bien</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>}
  </>
}
