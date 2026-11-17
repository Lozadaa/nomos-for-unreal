import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import * as d3 from 'd3'
import { Avatar } from '@/components/Avatar'
import { EnlaceTarea } from '@/components/EnlaceTarea'
import { ConMenu } from '@/components/MenuTarea'
import { duracion } from '@/lib/time'
import { useAncho } from '@/charts/useAncho'
import { useNow } from '@/hooks/time'
import { cerradasPorDia, cerradasPublicadas, type TareaCifra } from '@/lib/cifras'
import { BRAND } from '@/lib/brand'
import { presencia, type Estado, type Fila, type Haciendo, type Persona } from '@/lib/filas'
import { useStore } from '@/store'
import { hacer } from './acciones'
import { useAccionesFila, useFilas } from './Tareas'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { StatusDot } from '@/components/StatusDot'
import { useAction } from '@/feel/useAction'
import { useResource } from '@/hooks/useResource'
import { humanError } from '@/lib/errors'
import { assetName } from '@/lib/approvals'
import { stageLabel, type Stage } from '@/lib/tasks'

/** Hito 29: lo que cada Nomos del equipo publica de sí mismo en la rama `nomos/equipo`. */
export interface PeerTask { id: string; title: string; state: string; area: string
  /** Usuario de GitHub de su dueño, ya resuelto por el servicio (ficha o `team.personas`). */ ownerGithub?: string | null
  /** Qué hace ahora, si su tarjeta lo publica. */ ahora?: string }
export interface Peer { id: string; name: string; frente: string; present: boolean; tasks: PeerTask[]
  /** Usuario de GitHub (para su foto) y cuándo publicó su tarjeta por última vez. */
  github?: string | null; updatedAt?: string
  leases: { path: string; until: string }[]; build: { commit: string; at: string } | null
  /** Jam: lo último hecho, su `main` y cuántos commits va por detrás de origin (opcionales: un Nomos viejo no los manda). */
  done?: { id: string; title: string; summary: string; at: string }[]; main?: { commit: string; at: string } | null; behind?: number | null
  /** Fase 1 post-jam: presencia y lo que hace, calculados por el servicio. */
  estado?: Estado; haciendo?: Haciendo[]
  /** Cuántas cerró cada día de los últimos 14 (`YYYY-MM-DD` local), cuántas en total y las 30 últimas; una ficha vieja no los trae. */
  cerradasPorDia?: { dia: string; n: number }[]; cerradasTotal?: number; cerradas?: { id: string; titulo: string; cerrada: string; resumen: string }[]
  /** Su planificador está en pausa (ficha nueva; una vieja no lo trae). */ pausado?: boolean }
export interface Team { /** `github.enabled`: tareas y recados van por GitHub. */ github?: boolean
  me: { id: string; name: string; frente: string; github?: string | null; estado?: Estado; haciendo?: Haciendo[]; pausado?: boolean } | null; peers: Peer[] }

const working = (t: PeerTask) => t.state !== 'pendiente' && t.state !== 'preparada'
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** Ficha de una tarea de otra persona: solo lectura; la única acción es pedirle algo. */
function ForeignTask({ peer, task, onClose }: { peer: Peer; task: PeerTask; onClose: () => void }) {
  const [text, setText] = useState('')
  const ask = useAction(() => api('/team/ask', { method: 'POST', body: { to: peer.name, title: task.title, text: text.trim() } }),
    { success: () => { setText(''); onClose(); return { title: `Request sent to ${peer.name}` } } })
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent aria-label={task.title}>
      <DialogTitle>{task.title}</DialogTitle>
      <DialogDescription>Owned by {peer.name} · {peer.frente} · {stageLabel[task.state as Stage] ?? task.state}. Only they can move it.</DialogDescription>
      <Textarea aria-label={`What to ask ${peer.name}`} placeholder={`What do you need from ${peer.name}…`} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={!text.trim() || ask.pending} onClick={() => void ask.fire()}>Ask</Button>
        {ask.error && <span role="alert" className="text-xs text-error">Not sent. {humanError(ask.error)}</span>}
      </div>
    </DialogContent>
  </Dialog>
}

/** Franja «Equipo» de Producción: una línea por persona (nombre · frente · presente · en curso · reservas · build · main · hecho). */
export function EquipoStrip() {
  const { data, reload } = useResource<Team>('/team', /^team\./)
  const [open, setOpen] = useState<{ peer: Peer; task: PeerTask } | null>(null)
  // las tarjetas de los demás cambian sin evento propio (latido, tareas): se vuelve a pedir cada minuto
  useEffect(() => { const timer = setInterval(reload, 60_000); return () => clearInterval(timer) }, [reload])
  if (!data?.me) return null
  return <section aria-label="Team" className="flex flex-col gap-2 rounded-lg border border-subtle px-4 py-3 text-sm">
    <h2 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Team · you: {data.me.name} ({data.me.frente})</h2>
    {!data.peers.length && <p className="text-muted-foreground">No one else has joined yet.</p>}
    <ul className="flex flex-col gap-2">
      {data.peers.map((peer) => {
        const busy = peer.tasks.filter(working)
        return <li key={peer.id} aria-label={peer.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-2 font-medium"><StatusDot tone={peer.present ? 'success' : 'neutral'} />{peer.name}</span>
          <span>{peer.frente}</span>
          <span className="text-muted-foreground">{peer.present ? 'online' : 'away'}</span>
          <span>{busy.length ? '' : 'no tasks in progress'}{busy.map((t) =>
            <Button key={t.id} variant="link" size="sm" className="h-auto p-0 pr-2" onClick={() => setOpen({ peer, task: t })}>{t.title}</Button>)}</span>
          {peer.leases.length > 0 && <span className="text-muted-foreground">holding {peer.leases.map((l) => `${assetName(l.path)} until ${hhmm(l.until)}`).join(', ')}</span>}
          <span className="font-mono text-xs text-muted-foreground">{peer.build ? `build ${peer.build.commit.slice(0, 7)}` : 'no approved build'}</span>
          {peer.main && <span className="font-mono text-xs text-muted-foreground">main {peer.main.commit.slice(0, 7)}{peer.behind ? ` · ${peer.behind} behind` : ''}</span>}
          {peer.done?.[0] && <span className="text-muted-foreground">done: {peer.done[0].title}</span>}
        </li>
      })}
    </ul>
    {open && <ForeignTask {...open} onClose={() => setOpen(null)} />}
  </section>
}

/** Línea de la semana de una persona: área y línea suaves con la cifra de cada día debajo (maqueta de Equipo). */
function Semana({ datos, nombre }: { datos: { dia: string; n: number }[]; nombre: string }) {
  const [caja, ancho] = useAncho<HTMLDivElement>(360)
  const svg = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (!svg.current) return
    const H = 64, x = d3.scalePoint().domain(datos.map((d) => d.dia)).range([26, ancho - 26]), y = d3.scaleLinear().domain([0, Math.max(4, d3.max(datos, (d) => d.n) ?? 0)]).range([H - 18, 6])
    const s = d3.select(svg.current).attr('width', ancho).attr('height', H)
    s.selectAll('*').remove()
    s.append('path').attr('d', d3.area<{ dia: string; n: number }>().x((d) => x(d.dia)!).y0(H - 18).y1((d) => y(d.n)).curve(d3.curveMonotoneX)(datos)).attr('fill', 'var(--s3)')
    s.append('path').attr('d', d3.line<{ dia: string; n: number }>().x((d) => x(d.dia)!).y((d) => y(d.n)).curve(d3.curveMonotoneX)(datos)).attr('fill', 'none').attr('stroke', 'var(--fg)').attr('stroke-width', 1.6)
    s.selectAll('text').data(datos).join('text').attr('x', (d) => x(d.dia)!).attr('y', H - 3).attr('text-anchor', 'middle').text((d) => `${d.dia} ${d.n}`)
  }, [datos, ancho])
  return <div ref={caja} className="min-w-0"><svg ref={svg} className="chart block" role="img" aria-label={`Tareas cerradas por ${nombre} cada día: ${datos.map((d) => `${d.dia} ${d.n}`).join(', ')}`} /></div>
}

/**
 * Pedirle algo a otra persona. Con GitHub encendido, la tarea es un issue asignado (`POST /team/tareas`) y el recado un
 * comentario que la menciona (`POST /team/recados`); sin él, viaja en tu tarjeta de equipo (`team.ask`) hasta su director.
 */
export function pedirle(persona: Persona, tarea: boolean, texto: string, github: boolean) {
  const t = texto.trim(), titulo = t.split(/\r?\n/)[0].slice(0, 80)
  if (github) return tarea ? api('/team/tareas', { method: 'POST', body: { para: persona.nombre, title: titulo, que: t } })
    : api('/team/recados', { method: 'POST', body: { para: persona.nombre, texto: t } })
  return api('/team/ask', { method: 'POST', body: { to: persona.nombre, ...(tarea ? { title: `Tarea nueva: ${t.slice(0, 60)}` } : {}), text: t } })
}

function Pedirle({ persona, tarea, github, onClose }: { persona: Persona; tarea: boolean; github: boolean; onClose: () => void }) {
  const [texto, setTexto] = useState('')
  const enviar = () => void hacer(() => pedirle(persona, tarea, texto, github),
    tarea ? `Tarea pedida a ${persona.nombre}` : `Recado enviado a ${persona.nombre}`).then((ok) => { if (ok) onClose() })
  return <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
    <DialogContent className="dlg-po" showCloseButton={false}>
      <div className="cu">
        <header><DialogTitle render={<h2 />}>{tarea ? `Crearle una tarea a ${persona.nombre}` : `Dejarle un recado a ${persona.nombre}`}</DialogTitle>
          <Button size="sm" variant="outline" onClick={onClose}>Cerrar</Button></header>
        <DialogDescription>{github ? (tarea ? 'Le llega asignada y GitHub le avisa; su director la pone en su cola.' : 'GitHub le avisa y le llega a su director como mensaje tuyo.')
          : tarea ? 'Le llega a su director, que la prepara y la pone en su cola.' : 'Le llega a su director como mensaje tuyo.'}</DialogDescription>
        <textarea className="campo" aria-label={tarea ? 'Qué tarea' : 'Qué recado'} value={texto} onChange={(e) => setTexto(e.target.value)}
          placeholder={tarea ? 'Qué hay que hacer y para qué' : 'Lo que le quieres decir'} autoFocus />
        <div className="acc"><Button disabled={!texto.trim()} onClick={enviar}>Enviar</Button></div>
      </div>
    </DialogContent>
  </Dialog>
}

/**
 * Equipo: una tarjeta por persona (tú primero) con su presencia, cuánto ha cerrado esta semana, lo que tiene en marcha
 * y cómo pedirle algo. Sin equipo, solo tu tarjeta y cómo invitar a alguien.
 */
export function Equipo() {
  const { lista, nivel, gente, team } = useFilas()
  const { entradas, modales } = useAccionesFila(lista, nivel)
  const tasks = useStore((s) => s.tasks)
  const navigate = useNavigate()
  const now = useNow(30_000)
  const [pidiendo, setPidiendo] = useState<{ persona: Persona; tarea: boolean } | null>(null)
  const cifras: TareaCifra[] = tasks.filter((t) => !t.id.startsWith('tmp-')).map((t) => ({ ...t, persona: gente[0].id }))
  const { publicadas, sinDatos } = cerradasPublicadas(team)
  const semana = cerradasPorDia(cifras, 7, new Date(now), publicadas)
  return <>
    <div className="cab"><div><h1>Equipo</h1><p>Quién está, en qué anda y cuánto ha cerrado esta semana.</p></div></div>
    <div className="personas">
      {gente.map((p) => {
        const pr = presencia(p, now)
        const abiertas = lista.filter((f) => f.abierta && f.dueno.id === p.id)
        const enCola = (f: Fila) => ['pendiente', 'preparada'].includes(f.task?.state ?? f.ajena?.state ?? '')
        const suyas = abiertas.filter((f) => !enCola(f)), cola = abiertas.length - suyas.length
        const dias = semana.map((d) => ({ dia: d.dia, n: d.porPersona[p.id] ?? 0 }))
        const total = dias.reduce((n, d) => n + d.n, 0)
        return <section key={p.id} className="panel persona" aria-label={p.nombre}>
          <header>
            <Avatar nombre={p.nombre} github={p.github} size="g" />
            <div><h2>{p.nombre}</h2>{p.frente && <span className="dim">{p.frente}</span>}</div>
            <span className={pr.estado === 'trabajando' ? 'chip e-ok' : pr.estado === 'conectado' ? 'chip e-cola' : 'chip'} title={pr.texto}><i />{pr.chip}</span>
          </header>
          {sinDatos.has(p.id) ? <p className="frase dim">Sin datos de lo que cierra: su {BRAND.short} aún no los publica.</p> : <>
            <p className="frase">{p.yo ? 'Has cerrado' : 'Ha cerrado'} {total === 1 ? '1 tarea' : `${total.toLocaleString('es-ES')} tareas`} esta semana.</p>
            <Semana datos={dias} nombre={p.nombre} />
          </>}
          {suyas.length ? <div className="suyas" role="list" aria-label={`Tareas abiertas de ${p.nombre}`}>
            {suyas.map((f) => <ConMenu key={f.id} titulo={f.titulo} entradas={entradas(f)} className="envoltura tp" role="listitem">
              <EnlaceTarea id={f.id} titulo={f.titulo} />
              <span className="linea">
                <span className={`chip ${f.estado.clase}`}><i />{f.motivo ? `Atascada: ${f.motivo.charAt(0).toLowerCase()}${f.motivo.slice(1)}` : f.estado.texto}</span>
                {f.ahora && !f.motivo && f.ahora !== f.estado.texto && <span className="dim">{f.ahora}</span>}
                {f.minutos !== null && <span className="tiempo">{duracion(f.minutos)}</span>}
              </span>
            </ConMenu>)}
          </div> : <p className="dim text-[13px]">No tiene nada en marcha.</p>}
          {cola > 0 && <p className="dim text-[13px]">{cola === 1 ? '1 más en cola.' : `${cola} más en cola.`}</p>}
          <div className="acc">
            {p.yo ? <Button variant="outline" onClick={() => void navigate('/chat')}>Crear una tarea</Button> : <>
              <Button variant="outline" onClick={() => setPidiendo({ persona: p, tarea: true })}>Crearle una tarea</Button>
              <Button variant="outline" onClick={() => setPidiendo({ persona: p, tarea: false })}>Dejarle un recado</Button>
            </>}
          </div>
        </section>
      })}
    </div>
    {!team?.me && <p className="nota max-w-[80ch]"><b>Trabajas solo.</b> Para sumar a alguien, pídele al director que te ayude a crear el equipo:
      cada persona lo activa en su copia del juego con su nombre, lo que lleva y su usuario de GitHub, y aquí aparece su tarjeta.</p>}
    {pidiendo && <Pedirle {...pidiendo} github={!!team?.github} onClose={() => setPidiendo(null)} />}
    {modales}
  </>
}
