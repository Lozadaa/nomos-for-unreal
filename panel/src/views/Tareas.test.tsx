import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Task } from '@/lib/tasks'

vi.mock('@/api', () => ({ token: 'tok', ApiError: class extends Error { status = 0 }, api: vi.fn(), markUnauthorized: vi.fn() }))
import { api } from '@/api'
import { refresh, resetStore } from '@/store'
import { filas, ordenar, tiempo } from '@/lib/filas'
import { TareaGlobal, Tareas } from './Tareas'

const ahora = Date.now()
const hace = (min: number) => new Date(ahora - min * 60_000).toISOString()
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, createdAt: '2026-11-16T10:00:00.000Z', updatedAt: '2026-11-16T10:00:00.000Z', title: id, spec: '', acceptance: [], state: 'implementando',
  blockedReason: null, decisionId: null, area: 'gameplay', assigneeRole: null, assigneeProvider: null, parentTaskId: null, dependsOn: [],
  worktreeId: null, budgetId: null, ...over,
})
const tareas = () => [
  task('t-cofres', { title: 'El botín se elige también en los cofres', priority: 2, plannedMinutes: 90, startedAt: hace(40), ahora: 'Compilando y comprobando', createdAt: '2026-11-16T10:00:00.000Z',
    spec: '## Qué\nVes lo que hay en el cofre y eliges qué te llevas.\n\n## Por qué\nPorque sí.' }),
  task('t-cuerpo', { title: 'ADVENTURER no se cae al cambiar de cuerpo', priority: 2, plannedMinutes: 90, startedAt: hace(130), ahora: 'El revisor mira el trabajo', state: 'revisando', createdAt: '2026-11-16T09:00:00.000Z' }),
  task('t-aviso', { title: 'El aviso de equipo sale al entrar', state: 'preparada', ahora: 'En cola', area: 'ui' }),
  task('t-drones', { title: 'Los drones se pueden golpear', priority: 1, startedAt: hace(40), ahora: 'Capturando la pantalla', area: 'ia' }),
  task('t-municion', { title: 'Munición y cargas se reponen jugando', priority: 1, decisionId: 'd1', state: 'probando', createdAt: '2026-11-16T08:00:00.000Z' }),
  task('t-vieja', { title: 'Escaleras y posición', state: 'done', area: 'escenarios' }),
]
const team = { me: { id: 'r', name: 'Richard', frente: 'interfaz', github: 'richard' },
  peers: [{ id: 'g', name: 'German', frente: 'personajes', present: true, updatedAt: hace(1), github: null, leases: [], build: null,
    tasks: [{ id: 'x1', title: 'Heavy y Light con caída', state: 'implementando', area: 'animacion', ahora: 'Revisando la caída' }] }] }

beforeEach(() => {
  cleanup(); resetStore()
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === '/tasks') return tareas() as never
    if (path === '/team') return team as never
    if (path === '/decisions') return [{ id: 'd1', taskId: 't-municion', state: 'open', reason: '¿Apruebas la captura de munición?', evidence: [], createdAt: '', chosenOptionId: null,
      options: [{ id: 'si', label: 'Aprobar', description: '', recommended: true }, { id: 'no', label: 'Rehacer', description: '' }] }] as never
    if (path === '/approvals') return { pending: 1, general: [], items: [{ id: 'a1', taskId: 't-cuerpo', state: 'pending', focus: [], createdAt: '', title: 'Personalizar sin caerse', area: 'gameplay',
      summary: 'Cambiar de cuerpo ya no cierra el juego.', comments: [], evidence: [{ id: 'img1', taskId: 't-cuerpo', kind: 'screenshot', path: 'a.png', license: null, createdAt: '' }] }] } as never
    if (path === '/artifacts') return [] as never
    return { ok: true } as never
  })
})
afterEach(cleanup)

const mount = async (url = '/tareas') => {
  render(<RouterProvider router={createMemoryRouter([{ path: '/tareas', element: <><Tareas /><TareaGlobal /></> }, { path: '/chat', element: <p>chat</p> }], { initialEntries: [url] })} />)
  await act(async () => { await refresh() })
  await screen.findByText('El botín se elige también en los cofres')
}
const filasEnPantalla = () => within(screen.getByRole('list', { name: 'Tareas' })).getAllByRole('listitem')

describe('lib/filas', () => {
  it('por prioridad y, a igual prioridad, la más antigua antes; sin prioridad al final', () => {
    const lista = ordenar(filas(tareas(), null, new Set(), ahora)).filter((f) => f.abierta)
    expect(lista.map((f) => f.id)).toEqual(['t-cuerpo', 't-cofres', 't-municion', 't-drones', 't-aviso'])
  })
  it('tiempo: «40 de 90 min», pasada «130 de 90 min» con aviso, sin previsión «40 min»', () => {
    expect(tiempo({ minutos: 40, previstos: 90 })).toMatchObject({ texto: '40 de 90 min', pasa: false })
    expect(tiempo({ minutos: 130, previstos: 90 })).toMatchObject({ texto: '130 de 90 min', pasa: true, pct: 100 })
    expect(tiempo({ minutos: 40, previstos: null })).toMatchObject({ texto: '40 min', pasa: false })
    expect(tiempo({ minutos: null, previstos: null }).texto).toBe('0 min')
    // Elsefall: «1561 min» en tareas sin previsión y de más de un día
    expect(tiempo({ minutos: 1561, previstos: null }).texto).toBe('26 h')
    expect(tiempo({ minutos: 1561, previstos: 90 })).toMatchObject({ texto: '26 h', largo: '26 h de 1 h 30 min previstos', pasa: true })
  })
})

describe('Tareas', () => {
  it('cada fila: prioridad, avatar del dueño, título, frase de ahora, categoría, estado, barra y tiempo; pasada con aviso', async () => {
    await mount()
    const rows = filasEnPantalla()
    expect(rows.map((r) => r.querySelector('b')?.textContent)).toEqual([
      'ADVENTURER no se cae al cambiar de cuerpo', 'El botín se elige también en los cofres', 'Munición y cargas se reponen jugando',
      'Los drones se pueden golpear', 'El aviso de equipo sale al entrar', 'Heavy y Light con caída'])
    const cofres = rows[1]
    expect(within(cofres).getByText('P1')).toHaveClass('chip', 'p1')
    expect(within(cofres).getByRole('img', { name: 'Richard' })).toBeInTheDocument()
    expect(cofres).toHaveTextContent('Compilando y comprobando')
    expect(cofres).toHaveTextContent('Jugabilidad')
    expect(within(cofres).getByText('Implementando')).toHaveClass('chip', 'e-run')
    expect(within(cofres).getByText('40 de 90 min')).not.toHaveClass('pasa')
    const cuerpo = rows[0]
    expect(within(cuerpo).getByText('130 de 90 min')).toHaveClass('tiempo', 'pasa')
    expect(cuerpo.querySelector('.barra')).toHaveClass('pasa')
    expect(within(rows[3]).getByText('40 min')).toBeInTheDocument()
    expect(within(rows[3]).getByText('P2')).toHaveClass('p2')
    expect(rows[2].querySelector('.chip.e-toca')).toHaveTextContent('Espera tu decisión')
    // sin dueño propio, sin prioridad ni minutos: valores neutros, sin romper la fila
    const ajena = rows[5]
    expect(ajena.querySelector('.chip.p0, .chip.p1, .chip.p2, .chip.p3')).toBeNull()
    expect(within(ajena).getByRole('img', { name: 'German' })).toHaveTextContent('G')
    expect(ajena.querySelector('.barra')).toBeNull(); expect(ajena.querySelector('.tiempo')).toBeNull()
    expect(ajena).toHaveTextContent('Revisando la caída')
  })

  it('el filtro por persona deja solo sus tareas con aria-pressed; «Todos» las devuelve', async () => {
    await mount()
    const german = within(screen.getByRole('button', { name: 'Todos' }).parentElement!).getByRole('button', { name: /German/ })
    fireEvent.click(german)
    expect(german).toHaveAttribute('aria-pressed', 'true')
    expect(filasEnPantalla()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }))
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true')
    expect(filasEnPantalla()).toHaveLength(6)
  })

  it('el filtro por persona pinta la presencia que da /team (estado y haciendo)', async () => {
    const base = team.peers[0]
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/tasks' ? tareas() : path === '/team'
      ? { ...team, peers: [{ ...base, estado: 'conectado', haciendo: [{ taskId: 'x1', titulo: 'Heavy y Light con caída', ahora: 'Revisando la caída' }] }] }
      : path === '/approvals' ? { pending: 0, general: [], items: [] } : []) as never)
    await mount()
    const german = within(screen.getByRole('button', { name: 'Todos' }).parentElement!).getByRole('button', { name: /German/ })
    expect(german).toHaveAttribute('title', 'Conectado · Heavy y Light con caída')
    expect(german.querySelector('i')).toHaveClass('pt', 'conectado')
  })

  it('el buscador filtra por título, descripción, categoría e identificador, también cerradas', async () => {
    await mount()
    const buscar = screen.getByRole('searchbox', { name: 'Buscar tareas' })
    fireEvent.change(buscar, { target: { value: 'cofre' } }); expect(filasEnPantalla()).toHaveLength(1)
    fireEvent.change(buscar, { target: { value: 'qué te llevas' } }); expect(filasEnPantalla()).toHaveLength(1)
    fireEvent.change(buscar, { target: { value: 'interfaz' } }); expect(filasEnPantalla()[0]).toHaveTextContent('El aviso de equipo')
    fireEvent.change(buscar, { target: { value: 't-drones' } }); expect(filasEnPantalla()[0]).toHaveTextContent('Los drones')
    fireEvent.change(buscar, { target: { value: 'escaleras' } }); expect(filasEnPantalla()[0]).toHaveTextContent('Escaleras y posición')
    fireEvent.change(buscar, { target: { value: 'zzz' } })
    expect(screen.getByText('Ninguna tarea coincide con esa búsqueda.')).toBeInTheDocument()
  })

  it('«Te toca a ti» lista decisiones y aprobaciones como tarjetas con imagen y Aprobar, Ajustar y Otra opción', async () => {
    await mount()
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Te toca a ti (2)' })).toBeInTheDocument())
    await userEvent.click(screen.getByRole('tab', { name: 'Te toca a ti (2)' }))
    const cartas = await screen.findAllByRole('article')
    expect(cartas).toHaveLength(2)
    const aprobacion = screen.getByRole('article', { name: '¿Apruebas «Personalizar sin caerse»?' })
    expect(within(aprobacion).getByRole('img', { name: /Imagen de/ })).toHaveAttribute('src', expect.stringContaining('/artifacts/img1/file'))
    for (const carta of cartas) for (const name of ['Aprobar', 'Ajustar', 'Otra opción']) expect(within(carta).getByRole('button', { name })).toBeInTheDocument()
    await userEvent.click(within(aprobacion).getByRole('button', { name: 'Aprobar' }))
    expect(api).toHaveBeenCalledWith('/approvals/a1/approve', { method: 'POST', body: {} })
    const decision = screen.getByRole('article', { name: '¿Apruebas la captura de munición?' })
    await userEvent.click(within(decision).getByRole('button', { name: 'Aprobar' }))
    expect(api).toHaveBeenCalledWith('/decisions/d1/resolve', { method: 'POST', body: { optionId: 'si', by: 'director' } })
  })

  it('clic en una fila abre un modal (no un cajón) con lo que pidió, ahora, tiempo, quién, corrección y acciones; lo técnico plegado', async () => {
    await mount()
    fireEvent.click(filasEnPantalla()[1].querySelector('button.fila')!)
    const modal = await screen.findByRole('dialog', { name: 'El botín se elige también en los cofres' })
    expect(modal.closest('[data-slot="sheet-content"]')).toBeNull()
    expect(modal).toHaveTextContent('Ves lo que hay en el cofre y eliges qué te llevas.')
    expect(modal).toHaveTextContent('Compilando y comprobando')
    expect(modal).toHaveTextContent('40 de 90 minutos previstos')
    expect(within(modal).getByRole('img', { name: 'Richard' })).toBeInTheDocument()
    expect(within(modal).getByRole('textbox', { name: 'Añadir una corrección' })).toBeInTheDocument()
    for (const name of ['Enviar corrección', 'Apurar', 'Parar aquí']) expect(within(modal).getByRole('button', { name })).toBeInTheDocument()
    expect(within(modal).getByText('Detalle técnico').closest('details')).not.toHaveAttribute('open')
    fireEvent.change(within(modal).getByRole('textbox', { name: 'Añadir una corrección' }), { target: { value: 'Que el cofre brille' } })
    await userEvent.click(within(modal).getByRole('button', { name: 'Enviar corrección' }))
    expect(api).toHaveBeenCalledWith('/messages', { method: 'POST', body: { text: expect.stringMatching(/^Cambios en «El botín se elige también en los cofres».*Que el cofre brille$/) } })
    await userEvent.click(within(modal).getByRole('button', { name: 'Apurar' }))
    expect(api).toHaveBeenCalledWith('/tasks/t-cofres/priority', { method: 'POST', body: { priority: 3 } })
    await userEvent.click(within(modal).getByRole('button', { name: 'Parar aquí' }))
    expect(api).toHaveBeenCalledWith('/tasks/t-cofres/hold', { method: 'POST', body: { reason: 'Parada desde el panel' } })
  })

  it('atascada: la fila dice por qué en su segunda línea, sin barra si no hay previsión; el modal lo repite con «Reintentar» delante', async () => {
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/tasks'
      ? [task('t-r116', { title: 'Munición y cargas', blockedReason: 'orca: cli_error: git worktree add: Preparing worktree', motivo: 'No pudo preparar su copia de trabajo',
        startedAt: hace(1561), ahora: 'Implementando' })]
      : path === '/team' ? team : path === '/decisions' ? [] : path === '/approvals' ? { pending: 0, items: [], general: [] } : path === '/artifacts' ? [] : { ok: true }) as never)
    render(<RouterProvider router={createMemoryRouter([{ path: '/tareas', element: <><Tareas /><TareaGlobal /></> }], { initialEntries: ['/tareas'] })} />)
    await act(async () => { await refresh() })
    const fila = (await screen.findByText('Munición y cargas')).closest('button')!
    expect(fila).toHaveTextContent('No pudo preparar su copia de trabajo')
    expect(fila).toHaveTextContent('Atascada')
    expect(fila).toHaveTextContent('26 h')
    expect(fila).not.toHaveTextContent('git worktree')
    expect(fila.querySelector('.barra')).toBeNull()
    fireEvent.click(fila)
    const modal = await screen.findByRole('dialog', { name: 'Munición y cargas' })
    expect(modal).toHaveTextContent('Por qué está paradaNo pudo preparar su copia de trabajo')
    expect(modal).not.toHaveTextContent('git worktree')
    const botones = within(modal).getAllByRole('button').map((b) => b.textContent)
    expect(botones.indexOf('Reintentar')).toBeLessThan(botones.indexOf('Enviar corrección'))
    await userEvent.click(within(modal).getByRole('button', { name: 'Reintentar' }))
    expect(api).toHaveBeenCalledWith('/tasks/t-r116/reconcile', { method: 'POST', body: {} })
  })

  it('clic derecho en una fila y su «⋯» abren el mismo menú', async () => {
    await mount()
    const fila = filasEnPantalla()[1]
    const esperadas = ['Apurar', 'Parar aquí', 'Añadir una corrección', 'Mover antes de otra', 'Cambiar quién la hace']
    fireEvent.contextMenu(fila.querySelector('button.fila')!)
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(esperadas)
    expect(within(menu).getByRole('menuitem', { name: 'Cambiar quién la hace' })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await userEvent.click(within(fila).getByRole('button', { name: 'Acciones de «El botín se elige también en los cofres»' }))
    expect(within(await screen.findByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(esperadas)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Mover antes de otra' }))
    const selector = await screen.findByRole('dialog', { name: '¿Delante de cuál va?' })
    await userEvent.click(within(selector).getByRole('button', { name: 'ADVENTURER no se cae al cambiar de cuerpo' }))
    expect(api).toHaveBeenCalledWith('/tasks/t-cofres/priority', { method: 'POST', body: { priority: 3 } })
  })
})
