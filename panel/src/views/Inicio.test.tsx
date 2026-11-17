import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Task } from '@/lib/tasks'

vi.mock('@/api', () => ({ token: 'tok', ApiError: class extends Error { status = 0 }, api: vi.fn(), markUnauthorized: vi.fn() }))
import { api } from '@/api'
import { refresh, resetStore } from '@/store'
import { esperanTexto, Inicio, saludo } from './Inicio'
import { diaClave } from '@/lib/cifras'
import { TareaGlobal } from './Tareas'

const ahora = Date.now()
const hace = (min: number) => new Date(ahora - min * 60_000).toISOString()
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, createdAt: hace(600), updatedAt: hace(5), title: id, spec: '', acceptance: [], state: 'implementando',
  blockedReason: null, decisionId: null, area: 'gameplay', assigneeRole: null, assigneeProvider: null, parentTaskId: null, dependsOn: [],
  worktreeId: null, budgetId: null, ...over,
})
let proveedores: unknown = []
let decisiones: unknown[] = []
const base = (path: string): unknown => {
  if (path === '/tasks') return [
    task('Salto', { startedAt: hace(40), plannedMinutes: 90, ahora: 'Compilando y comprobando' }),
    task('HUD', { state: 'preparada' }),
    task('Estatua', { state: 'done', updatedAt: hace(1), closedAt: hace(1) }),
    task('Puerta', { state: 'revisando', startedAt: hace(130), plannedMinutes: 90 }),
    task('Personaje', { state: 'probando', decisionId: 'd1' }),
  ]
  if (path === '/decisions') return decisiones
  if (path === '/approvals') return { pending: 0, items: [], general: [] }
  if (path === '/team') return { me: { id: 'r', name: 'Richard', frente: 'interfaz' }, peers: [{ id: 'g', name: 'German', frente: 'personajes', updatedAt: hace(4), tasks: [], leases: [], build: null,
    done: [{ id: 'x', title: 'Heavy y Light', summary: '', at: hace(2) }], cerradasPorDia: [{ dia: diaClave(new Date(ahora - 2 * 60_000)), n: 1 }], cerradasTotal: 1 }] }
  if (path === '/proveedores') return proveedores
  if (path === '/artifacts' || path === '/messages' || path.startsWith('/runs')) return []
  throw new Error(`sin simular: ${path}`)
}

beforeEach(() => {
  cleanup(); resetStore()
  decisiones = [{ id: 'd1', taskId: 'Personaje', state: 'open', reason: 'Tarea parada en «probando» sin ningún paso', evidence: [], createdAt: '', chosenOptionId: null,
    options: [{ id: 'a', label: 'Retomar', description: '' }, { id: 'b', label: 'Cancelar', description: '' }] }]
  proveedores = [
    { id: 'meshy', nombre: 'Meshy', para: 'Modelos 3D', queda: 1240, total: 3000, unidad: 'créditos', renueva: 'el 1 de diciembre' },
    { id: 'elevenlabs', nombre: 'ElevenLabs', para: 'Sonido y voz', queda: 600, total: 100000, unidad: 'caracteres', renueva: null },
    { id: 'fal', nombre: 'fal.ai', para: 'Imágenes', queda: null, total: null, unidad: 'imágenes', renueva: null, apagado: true },
    { id: 'codex', nombre: 'Codex', para: 'Revisiones', queda: null, total: null, unidad: '%', renueva: null },
  ]
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async (path: string) => base(path) as never)
})
afterEach(cleanup)

const mount = async () => {
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <><Inicio /><TareaGlobal /></> }, { path: '/chat', element: <p>chat</p> }])} />)
  await act(async () => { await refresh() })
  await screen.findByText('Salto')
}

describe('Inicio', () => {
  it('saludo con tu nombre y cuántas cosas esperan tu decisión', async () => {
    expect(saludo('Richard', new Date(2026, 10, 16, 16))).toBe('Buenas tardes, Richard')
    expect(saludo(null, new Date(2026, 10, 16, 9))).toBe('Buenos días')
    expect(esperanTexto(0)).toBe('Nada espera tu decisión.')
    expect(esperanTexto(1)).toBe('1 cosa espera tu decisión.')
    expect(esperanTexto(3)).toBe('3 cosas esperan tu decisión.')
    await mount()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/, Richard$/)
    expect(await screen.findByText(/^1 cosa espera tu decisión\./)).toBeInTheDocument()
  })

  it('resumen: en marcha, en cola, cerradas hoy y la hora de fin (se omite sin previsión)', async () => {
    await mount()
    const resumen = screen.getByLabelText('Resumen')
    expect(resumen).toHaveTextContent('3en marcha')
    expect(resumen).toHaveTextContent('1en cola')
    expect(resumen).toHaveTextContent('2cerradas hoy')
    expect(resumen).toHaveTextContent('hora a la que termina lo abierto')
    cleanup(); resetStore()
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/tasks' ? [task('Sin plan')] : base(path)) as never)
    render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <><Inicio /><TareaGlobal /></> }])} />)
    await act(async () => { await refresh() })
    expect(screen.getByLabelText('Resumen')).not.toHaveTextContent('hora a la que termina')
  })

  it('«cerradas hoy» cuenta por la fecha de cierre: una cerrada hace tres días y tocada hoy no suma', async () => {
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/tasks'
      ? [task('Salto'), task('Vieja', { state: 'done', updatedAt: hace(1), closedAt: hace(3 * 24 * 60) })] : base(path)) as never)
    await mount()
    // la de German (publicada hoy) sí; la vieja, no
    expect(screen.getByLabelText('Resumen')).toHaveTextContent('1cerradas hoy')
  })

  it('«Te toca a ti», tabla «En marcha», «Lo último hecho» y los dos gráficos con su conclusión', async () => {
    await mount()
    const toca = screen.getByRole('region', { name: 'Te toca a ti' })
    expect(within(toca).getByRole('article', { name: 'Se paró. ¿La retomo o la cancelo?' })).toBeInTheDocument()
    const marcha = screen.getByRole('region', { name: 'En marcha' })
    expect(within(marcha).getByText('Salto')).toBeInTheDocument()
    expect(within(marcha).getByText('130 de 90 min')).toHaveClass('pasa')
    expect(within(marcha).queryByText('HUD')).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Lo último hecho' })).getByRole('link', { name: 'Estatua' })).toHaveAttribute('href', '?tarea=Estatua')
    const cerradas = within(screen.getByRole('region', { name: 'Cerradas por día' })).getByRole('img')
    expect(cerradas.getAttribute('aria-label')).toMatch(/Richard 1, German 1\. Hoy: Richard 1, German 1\./)
    expect(cerradas.querySelectorAll('rect').length).toBe(14)
    const region = screen.getByRole('region', { name: 'En marcha por persona' })
    within(region).getByRole('img', { name: /Richard: 1 implementando, 1 en revisión, 1 esperan tu decisión\. La más antigua es «Puerta»/ })
    expect(region).toHaveTextContent('La más antigua es «Puerta»: lleva 130 de 90 minutos previstos.')
    expect(within(region).getByRole('link', { name: 'Puerta' })).toHaveAttribute('href', '?tarea=Puerta')
  })

  it('cerradas por día: las de un compañero salen de lo que publica (no de sus cinco últimas); con una ficha vieja, «sin datos», no ceros', async () => {
    const equipo = (german: object) => ({ me: { id: 'r', name: 'Richard', frente: 'interfaz' }, peers: [{ id: 'g', name: 'German', frente: 'personajes', updatedAt: hace(4), tasks: [], leases: [], build: null,
      done: [{ id: 'x', title: 'Heavy y Light', summary: '', at: hace(2) }], ...german }] })
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/team' ? equipo({ cerradasPorDia: [{ dia: diaClave(new Date()), n: 23 }, { dia: diaClave(new Date(ahora - 86_400_000)), n: 31 }] }) : base(path)) as never)
    await mount()
    const region = screen.getByRole('region', { name: 'Cerradas por día' })
    expect(within(region).getByRole('img').getAttribute('aria-label')).toMatch(/German 54\. Hoy: Richard 1, German 23\./)
    expect(screen.getByLabelText('Resumen')).toHaveTextContent('24cerradas hoy')
    cleanup(); resetStore()
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/team' ? equipo({}) : base(path)) as never)
    await mount()
    const vieja = screen.getByRole('region', { name: 'Cerradas por día' })
    expect(within(vieja).getByRole('img').getAttribute('aria-label')).not.toMatch(/German/)
    expect(vieja).toHaveTextContent('German: sin datos, su Nomos aún no los publica')
    expect(screen.getByLabelText('Resumen')).toHaveTextContent('1cerradas hoy')
  })

  it('cada tarea nombrada es un enlace que abre su modal sin salir de Inicio; cerrar quita ?tarea', async () => {
    let router!: ReturnType<typeof createMemoryRouter>
    const montar = () => { router = createMemoryRouter([{ path: '/', element: <><Inicio /><TareaGlobal /></> }]); render(<RouterProvider router={router} />) }
    montar()
    await act(async () => { await refresh() })
    // la carta de «Te toca a ti» nombra su tarea con enlace
    expect(await within(screen.getByRole('region', { name: 'Te toca a ti' })).findByRole('link', { name: 'Personaje' })).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('region', { name: 'Lo último hecho' })).getByRole('link', { name: 'Estatua' }))
    expect(await screen.findByRole('dialog', { name: 'Estatua' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
    expect(router.state.location.search).toBe('?tarea=Estatua')
    // atrás del navegador lo cierra
    await act(async () => { await router.navigate(-1) })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.search).toBe('')
  })

  it('proveedores: barra de lo que queda sobre el total, ámbar por debajo de un cuarto, «apagado» y «sin dato»', async () => {
    await mount()
    const prov = screen.getByRole('region', { name: 'Proveedores' })
    const meshy = await within(prov).findByLabelText('Meshy: 1240 de 3000 créditos')
    expect(within(meshy).getByRole('meter')).toHaveAttribute('aria-valuenow', '41')
    expect(within(meshy).getByRole('meter')).not.toHaveClass('poco')
    expect(meshy).toHaveTextContent('Se renueva el 1 de diciembre')
    expect(within(within(prov).getByLabelText(/^ElevenLabs/)).getByRole('meter')).toHaveClass('poco')
    expect(within(prov).getByLabelText('fal.ai: apagado')).toBeInTheDocument()
    expect(within(prov).getByLabelText('Codex: sin dato')).toBeInTheDocument()
  })

  it('?nueva=1 lleva al chat; ?tarea abre la tarea en un modal', async () => {
    render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <><Inicio /><TareaGlobal /></> }, { path: '/chat', element: <p>chat</p> }], { initialEntries: ['/?nueva=1'] })} />)
    expect(await screen.findByText('chat')).toBeInTheDocument()
    cleanup()
    render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <><Inicio /><TareaGlobal /></> }], { initialEntries: ['/?tarea=Salto'] })} />)
    await act(async () => { await refresh() })
    expect(await screen.findByRole('dialog', { name: 'Salto' })).toBeInTheDocument()
  })
})
