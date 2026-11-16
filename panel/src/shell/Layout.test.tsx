import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Status } from '@/api'

vi.mock('@/api', () => ({ token: 'tok', ApiError: class extends Error { status = 0 }, api: vi.fn(), markUnauthorized: vi.fn() }))
import { api } from '@/api'
import { resetStore } from '@/store'
import { Layout } from './Layout'
import { datosSalud, Salud } from './Salud'

const status = (over: Partial<Status> = {}): Status => ({ service: true, listener: true, listenerAgeSec: 1, director: 's', lastAckSeq: 0, lastAckAt: null, pending: 0, paused: false, ...over })
let decisiones: unknown[] = []
let pendientes = 0

beforeEach(() => {
  cleanup(); resetStore()
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) })
  decisiones = [{ id: 'd1', state: 'open' }, { id: 'd2', state: 'resolved' }]
  pendientes = 2
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === '/status') return status({ project: { name: 'Elsefall', uproject: 'Elsefall.uproject' } }) as never
    if (path === '/decisions') return decisiones as never
    if (path === '/approvals') return { pending: pendientes, items: [], general: [] } as never
    if (path === '/tableros') return [{ id: 'armas', titulo: 'Armas y habilidades' }] as never
    if (path === '/team') return { me: { id: 'r', name: 'Richard', frente: 'interfaz', github: 'richard' }, peers: [] } as never
    if (path === '/play') return { build: null, running: null, reason: null, lastPlayedBuiltAt: null } as never
    return [] as never
  })
})
afterEach(cleanup)

const mount = (url = '/') => render(<RouterProvider router={createMemoryRouter([{ element: <Layout />, children: [{ path: '*', element: <p>vista</p> }] }], { initialEntries: [url] })} />)
const barra = () => screen.getByRole('navigation', { name: 'Secciones' })

describe('Carcasa: barra lateral', () => {
  it('la primera vez no sale el recorrido antiguo (sin nada guardado en el navegador)', async () => {
    mount()
    await screen.findByText('vista')
    expect(screen.queryByRole('dialog', { name: 'Nomos tour' })).toBeNull()
    expect(screen.queryByText(/See whether Nomos is listening/)).toBeNull()
  })

  it('cuatro entradas en orden; la actual lleva aria-current; Tareas cuenta decisiones y aprobaciones abiertas', async () => {
    mount('/equipo')
    const nav = barra()
    const enlaces = within(nav).getAllByRole('link').filter((a) => a.classList.contains('nav'))
    expect(enlaces.map((a) => a.textContent?.replace(/\d+$/, ''))).toEqual(['Inicio', 'Tareas', 'Equipo', 'Estudio'])
    expect(within(nav).getByRole('link', { name: 'Equipo' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current')
    await waitFor(() => expect(within(nav).getByRole('link', { name: /Tareas/ })).toHaveTextContent('Tareas3'))
  })

  it('sin nada abierto, Tareas no lleva número', async () => {
    decisiones = []; pendientes = 0
    mount('/')
    await waitFor(() => expect(api).toHaveBeenCalledWith('/approvals'))
    await new Promise((r) => setTimeout(r, 20))
    expect(within(barra()).getByRole('link', { name: 'Tareas' })).toHaveTextContent(/^Tareas$/)
  })

  it('abajo Builds, Gasto, Ajustes y Plegar; plegar deja solo iconos y se recuerda al recargar', () => {
    mount('/')
    for (const name of ['Builds', 'Gasto', 'Ajustes']) expect(within(barra()).getByRole('link', { name })).toBeInTheDocument()
    expect(within(barra()).getByRole('link', { name: 'Builds' })).toHaveAttribute('href', '/produccion')
    expect(within(barra()).getByRole('link', { name: 'Gasto' })).toHaveAttribute('href', '/presupuesto')
    fireEvent.click(within(barra()).getByRole('button', { name: 'Plegar la barra' }))
    expect(barra().closest('[data-slot="sidebar-wrapper"]')).toHaveAttribute('data-plegada')
    expect(localStorage.getItem('nomos.barra')).toBe('plegada')
    cleanup()
    mount('/')
    expect(barra().closest('[data-slot="sidebar-wrapper"]')).toHaveAttribute('data-plegada')
    expect(within(barra()).getByRole('button', { name: 'Desplegar la barra' })).toBeInTheDocument()
  })

  it('/estudio/armas deja «Estudio» como actual y la miga dice «Estudio / <título del tablero>»', async () => {
    mount('/estudio/armas')
    expect(within(barra()).getByRole('link', { name: 'Estudio' })).toHaveAttribute('aria-current', 'page')
    const miga = screen.getByRole('navigation', { name: 'Estás en' })
    await waitFor(() => expect(miga).toHaveTextContent('Estudio/Armas y habilidades'))
    expect(within(miga).getByRole('link', { name: 'Estudio' })).toHaveAttribute('href', '/estudio')
  })

  it('la barra superior lleva buscador, chat con el director, estado en vivo y tu avatar', async () => {
    mount('/')
    expect(screen.getByRole('button', { name: 'Buscar tareas y tableros' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hablar con el director' })).toHaveAttribute('href', '/chat')
    expect(await screen.findByRole('img', { name: 'Richard' })).toHaveAttribute('src', 'https://github.com/richard.png?size=64')
    fireEvent.keyDown(document.body, { key: '/' })
    expect(await screen.findByPlaceholderText(/Busca una vista/)).toBeInTheDocument()
  })
})

describe('Franja de salud', () => {
  it('servicio, workers, quién tiene Unreal, disco y build a partir de Status', () => {
    const now = new Date('2026-11-16T15:00:00')
    render(<Salud now={now} unreal="El botín en los cofres"
      status={status({ workers: { alive: 3, expected: 3, text: '' }, disk: { free: 120 * 2 ** 30, low: false, text: '' } })}
      build={{ path: 'x', builtAt: '2026-11-16T14:02:00', size: 1, check: null, testRunId: null, task: null, origin: { commit: 'a', branch: 'main', builtAt: '', task: null, run: null }, stale: false }} />)
    const franja = screen.getByRole('contentinfo', { name: 'Salud' })
    expect(franja).toHaveTextContent('Servicio levantado, el director escucha')
    expect(franja).toHaveTextContent('Workers 3 en marcha')
    expect(franja).toHaveTextContent('Unreal lo usa El botín en los cofres')
    expect(franja).toHaveTextContent('Disco 120 GB libres')
    expect(franja).toHaveTextContent('Build hoy 14:02, al día con main')
  })

  it('un dato que falta se omite y nunca sale «undefined»; sin servicio, en rojo', () => {
    const datos = datosSalud({ status: status() })
    expect(datos.map((d) => d.clave)).toEqual(['Servicio'])
    expect(JSON.stringify(datos)).not.toMatch(/undefined|null/)
    const caido = datosSalud({ status: null })
    expect(caido).toEqual([{ clave: 'Servicio', texto: expect.stringContaining('sin respuesta'), mal: true }])
    expect(datosSalud({ status: status({ disk: { free: 5 * 2 ** 30, low: true, text: '' } }) }).find((d) => d.clave === 'Disco')?.mal).toBe(true)
  })

  it('disco y guardián salen de lo que da /status (siempre levantado)', () => {
    const frena = datosSalud({ status: status({ disk: { free: 50 * 2 ** 30, low: false, text: '' }, disco: { libreGb: 12.4, minimoGb: 20, frena: true }, guardian: false }) })
    expect(frena.find((d) => d.clave === 'Disco')).toEqual({ clave: 'Disco', texto: '12 GB libres: no arranca tareas por debajo de 20 GB', mal: true })
    expect(frena.find((d) => d.clave === 'Guardián')).toMatchObject({ texto: expect.stringContaining('no está'), mal: true })
    const bien = datosSalud({ status: status({ disco: { libreGb: 80, minimoGb: 20, frena: false }, guardian: true }) })
    expect(bien.find((d) => d.clave === 'Disco')).toEqual({ clave: 'Disco', texto: '80 GB libres', mal: false })
    expect(bien.find((d) => d.clave === 'Guardián')).toEqual({ clave: 'Guardián', texto: 'vigilando', mal: false })
  })
})
