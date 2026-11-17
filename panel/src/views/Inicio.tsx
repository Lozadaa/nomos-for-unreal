import { useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { Avatar } from '@/components/Avatar'
import { EnlaceTarea } from '@/components/EnlaceTarea'
import { cuando } from '@/lib/time'
import { CabeceraTareas, FilaTarea } from '@/components/FilaTarea'
import { CerradasPorDia } from '@/charts/CerradasPorDia'
import { EnMarchaPorPersona } from '@/charts/EnMarchaPorPersona'
import { COLOR_PERSONA } from '@/charts/useAncho'
import { useAuthedSrc } from '@/hooks/artifact'
import { useNow } from '@/hooks/time'
import { useResource } from '@/hooks/useResource'
import { cerradasPorDia, cerradasPublicadas, diaClave, enMarchaPorPersona, horaDeFin, type TareaCifra } from '@/lib/cifras'
import { BRAND } from '@/lib/brand'
import { tiempo, type Persona } from '@/lib/filas'
import type { Task } from '@/lib/tasks'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import { useLatestCaptures } from './Produccion'
import { TeToca } from './TeToca'
import { useAccionesFila, useFilas } from './Tareas'

/** Lo que da `GET /proveedores` (service/src/routes/proveedores.ts). */
export interface Proveedor { id: string; nombre: string; para: string; queda: number | null; total: number | null; unidad: string; renueva: string | null; apagado?: boolean }

const enMarcha = ['implementando', 'revisando', 'probando', 'integrando', 'cerrando']
const hora = (d: Date | string) => new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
const mismoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const cifra = (n: number) => n.toLocaleString('es-ES')

/** «Buenos días», «Buenas tardes» o «Buenas noches», con tu nombre si lo hay. */
export function saludo(nombre: string | null, ahora: Date): string {
  const h = ahora.getHours()
  const s = h >= 6 && h < 13 ? 'Buenos días' : h >= 13 && h < 21 ? 'Buenas tardes' : 'Buenas noches'
  return nombre ? `${s}, ${nombre}` : s
}
export const esperanTexto = (n: number) => n === 0 ? 'Nada espera tu decisión.' : n === 1 ? '1 cosa espera tu decisión.' : `${n} cosas esperan tu decisión.`

/** Una línea por proveedor: barra de lo que queda sobre lo que había (ámbar por debajo de un cuarto), «apagado» o «sin dato». */
function LineaProveedor({ p }: { p: Proveedor }) {
  const pct = p.queda !== null && p.total ? Math.min(100, (p.queda / p.total) * 100) : 0
  const poco = !!p.total && p.queda !== null && p.queda / p.total < 0.25
  const texto = p.apagado ? 'apagado' : p.queda === null ? 'sin dato' : p.total ? `${cifra(p.queda)} de ${cifra(p.total)} ${p.unidad}` : `${cifra(p.queda)} ${p.unidad}`
  const nota = [p.para, p.apagado ? 'Apagado: no está autorizado' : p.renueva ? `Se renueva ${p.renueva}` : p.total ? 'Saldo que no vuelve' : null].filter(Boolean).join('. ')
  return <div className="prov" aria-label={`${p.nombre}: ${texto}`}>
    <b className="font-medium">{p.nombre}</b>
    <span className={cn('barra', poco && 'poco')} role="meter" aria-label={`Lo que queda de ${p.nombre}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}><i style={{ width: `${pct}%` }} /></span>
    <span className="num dim text-xs">{texto}</span>
    {nota && <small>{nota}.</small>}
  </div>
}

/** «Lo último hecho»: cada tarea cerrada deja su línea con su captura. */
function Hecho({ t, quien, captura }: { t: Task; quien: Persona; captura?: string }) {
  const src = useAuthedSrc(captura ?? null)
  const [rota, setRota] = useState(false)
  const con = !!src && !rota
  return <div className="hecho">
    {con && <img className="th" src={src} alt="" loading="lazy" onError={() => setRota(true)} />}
    <div><EnlaceTarea id={t.id} titulo={t.title} hecha className="tt" /><small>{quien.nombre}, {cuando(t.closedAt)}{con ? ', con captura' : ''}</small></div>
    <Avatar nombre={quien.nombre} github={quien.github} />
  </div>
}

/**
 * Inicio: lo que espera tu decisión, lo que se hace ahora, lo último hecho, cuánto cierra cada persona y lo que queda
 * de cada proveedor. Sin preguntar a nadie.
 */
export function Inicio() {
  const [params] = useSearchParams()
  if (params.get('nueva') === '1') return <Navigate to="/chat" replace />
  return <InicioVista />
}

function InicioVista() {
  const tasks = useStore((s) => s.tasks)
  const loaded = useStore((s) => s.loaded)
  const { lista, nivel, gente, toca, team } = useFilas()
  const { abrir, entradas, nivelDe, modales } = useAccionesFila(lista, nivel)
  const proveedores = useResource<Proveedor[]>('/proveedores')
  const thumbs = useLatestCaptures()
  const now = new Date(useNow(30_000))
  const yo = gente[0]

  const propias = tasks.filter((t) => !t.id.startsWith('tmp-'))
  // las abiertas del resto del equipo salen de su ficha; sus cerradas, de lo que publica cada día (`cerradasPorDia`)
  const cifras: TareaCifra[] = useMemo(() => [
    ...propias.map((t) => ({ ...t, persona: yo.id })),
    ...(team?.peers ?? []).flatMap((p) => p.tasks.map((t) => ({ state: t.state as Task['state'], persona: p.id }))),
  ], [propias, team, yo.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const { publicadas, sinDatos } = cerradasPublicadas(team)
  const marcha = lista.filter((f) => f.abierta && enMarcha.includes(f.task?.state ?? f.ajena?.state ?? ''))
  const cola = propias.filter((t) => t.state === 'pendiente' || t.state === 'preparada').length
  const cierre = (t: Task) => t.closedAt ?? ''
  const hoy = propias.filter((t) => t.state === 'done' && !!t.closedAt && mismoDia(new Date(cierre(t)), now)).length
    + Object.values(publicadas).reduce((n, serie) => n + (serie.find((d) => d.dia === diaClave(now))?.n ?? 0), 0)
  const fin = horaDeFin(propias, now)
  const hechas = propias.filter((t) => t.state === 'done').sort((a, b) => cierre(b).localeCompare(cierre(a))).slice(0, 3)
  const semana = cerradasPorDia(cifras, 7, now, publicadas)
  // quien no publica sus cifras (Nomos antiguo) no sale en el gráfico con ceros: sale en la leyenda «sin datos»
  const conDatos = gente.filter((g) => !sinDatos.has(g.id))
  const porPersona = enMarchaPorPersona(cifras).map((f) => ({ ...f, ...(gente.find((g) => g.id === f.persona) ?? { nombre: f.persona }), id: f.persona }))
  const antigua = marcha.filter((f) => f.minutos !== null).sort((a, b) => (b.minutos ?? 0) - (a.minutos ?? 0))[0]
  const masAntigua = antigua ? `La más antigua es «${antigua.titulo}»: lleva ${tiempo(antigua).largo}.` : null
  const pie = antigua ? <>La más antigua es «<EnlaceTarea id={antigua.id} titulo={antigua.titulo} />»: lleva {tiempo(antigua).largo}.</> : null
  const n = toca.items.length

  return <>
    <div className="cab"><div>
      <h1>{saludo(team?.me?.name ?? null, now)}</h1>
      <p role="status">{loaded ? `${esperanTexto(n)}${n ? ' Lo demás avanza solo.' : ''}` : 'Cargando…'}</p>
    </div></div>

    <div className="resumen" aria-label="Resumen">
      <div><b className="num">{marcha.length}</b><span>en marcha</span></div>
      <div><b className="num">{cola}</b><span>en cola</span></div>
      <div><b className="num">{hoy}</b><span>cerradas hoy</span></div>
      {fin && <div><b className="num">{hora(fin)}</b><span>hora a la que termina lo abierto</span></div>}
    </div>

    <section className="sec" aria-label="Te toca a ti">
      <div className="sech"><h2>Te toca a ti</h2><span>{n === 1 ? '1 decisión' : `${n} decisiones`}</span></div>
      <TeToca items={toca.items} quien={yo} onHecho={toca.recargar} />
    </section>

    <section className="sec" aria-label="En marcha">
      <div className="sech"><h2>En marcha</h2><span>lo que se está haciendo ahora</span></div>
      {marcha.length ? <div className="tabla"><CabeceraTareas /><div className="lista-filas">
        {marcha.map((f) => <FilaTarea key={f.id} fila={f} nivel={nivelDe(f)} entradas={entradas(f)} onOpen={(x) => abrir(x)} />)}
      </div></div> : <p className="dim">{loaded ? 'Ahora no hay nada en marcha.' : 'Cargando…'}</p>}
    </section>

    <div className="tres">
      <section className="panel" aria-label="Lo último hecho">
        <div className="sech"><h2>Lo último hecho</h2></div>
        {hechas.length ? hechas.map((t) => <Hecho key={t.id} t={t} quien={yo} captura={thumbs.get(t.id)} />) : <p className="dim text-[13px]">Todavía no se ha cerrado nada.</p>}
      </section>
      <section className="panel" aria-label="Cerradas por día">
        <div className="sech"><h2>Cerradas por día</h2><span>última semana</span></div>
        <CerradasPorDia datos={semana} gente={conDatos.map((g) => ({ id: g.id, nombre: g.nombre }))} />
        <div className="ley">{conDatos.map((g, i) => <span key={g.id}><i style={{ background: COLOR_PERSONA[i % COLOR_PERSONA.length] }} />{g.nombre}</span>)}
          {gente.filter((g) => sinDatos.has(g.id)).map((g) => <span key={g.id} className="dim">{g.nombre}: sin datos, su {BRAND.short} aún no los publica</span>)}</div>
      </section>
      <section className="panel" aria-label="En marcha por persona">
        <div className="sech"><h2>En marcha por persona</h2></div>
        <EnMarchaPorPersona filas={porPersona} masAntigua={masAntigua} pie={pie} />
        <div className="ley"><span><i className="bg-run" />Implementando</span><span><i className="bg-rev" />En revisión</span><span><i className="bg-attn" />Espera decisión</span></div>
      </section>
      <section className="panel" aria-label="Proveedores">
        <div className="sech"><h2>Proveedores</h2><span>lo que queda de lo que había</span></div>
        {(proveedores.data ?? []).map((p) => <LineaProveedor key={p.id} p={p} />)}
        {proveedores.error && <p className="dim text-[13px]">No se pudo leer el gasto de los proveedores.</p>}
      </section>
    </div>
    {modales}
  </>
}
