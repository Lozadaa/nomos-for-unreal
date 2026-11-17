import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import userEvent from '@testing-library/user-event'
import type { Team } from './Equipo'

vi.mock('@/api', () => ({ token: 'tok', api: vi.fn(), ApiError: class extends Error {}, markUnauthorized: vi.fn() }))
import { api } from '@/api'
import { refresh, resetStore } from '@/store'
import { Equipo, EquipoStrip } from './Equipo'
import { TareaGlobal } from './Tareas'
import { diaClave } from '@/lib/cifras'

// Hito 29: «cada nomos de la red se concentre en trabajar en una funcionalidad y en local debe saberlo»
const team = (): Team => ({ me: { id: 'r1', name: 'Richard', frente: 'combate' }, peers: [
  { id: 'a1', name: 'Ana', frente: 'arena', present: true, build: { commit: 'abc1234def', at: '2026-10-29T15:00:00Z' },
    tasks: [{ id: 't1', title: 'Muro de la arena', state: 'implementando', area: 'escenarios' }, { id: 't2', title: 'Luces', state: 'preparada', area: 'escenarios' }],
    leases: [{ path: 'Content/Mapas/L_Arena.umap', until: '2026-10-29T16:40:00Z' }],
    done: [{ id: 't0', title: 'Puerta de la arena', summary: 'La puerta se abre', at: '2026-10-29T14:00:00Z' }],
    main: { commit: '9ab948d1234', at: '2026-10-29T14:00:00Z' }, behind: 2 },
  { id: 'l1', name: 'Luis', frente: 'audio', present: false, build: null, tasks: [], leases: [] }] })

beforeEach(() => {
  cleanup(); resetStore(); vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async (path: string) => (path === '/team' ? team() : { ok: true }) as never)
})

describe('Franja Equipo', () => {
  it('una línea por persona: nombre, frente, presente o ausente, tareas en curso, reservas, build, lo último hecho y si va por detrás de main', async () => {
    render(<EquipoStrip />)
    const strip = await screen.findByRole('region', { name: 'Team' })
    expect(within(strip).getByText('Team · you: Richard (combate)')).toBeInTheDocument()
    const ana = within(strip).getByRole('listitem', { name: 'Ana' })
    expect(ana).toHaveTextContent('arena'); expect(ana).toHaveTextContent('online')
    expect(within(ana).getByRole('button', { name: 'Muro de la arena' })).toBeInTheDocument()
    expect(within(ana).queryByRole('button', { name: 'Luces' })).toBeNull()
    expect(ana).toHaveTextContent(/holding L_Arena until \d\d:\d\d/); expect(ana).toHaveTextContent('build abc1234')
    const luis = within(strip).getByRole('listitem', { name: 'Luis' })
    expect(ana).toHaveTextContent('done: Puerta de la arena'); expect(ana).toHaveTextContent('main 9ab948d · 2 behind')
    expect(luis).not.toHaveTextContent('done'); expect(luis).not.toHaveTextContent('main')
    expect(luis).toHaveTextContent('away'); expect(luis).toHaveTextContent('no tasks in progress'); expect(luis).toHaveTextContent('no approved build')
  })

  it('la ficha ajena es de solo lectura y su única acción es Pedir', async () => {
    render(<EquipoStrip />)
    await userEvent.click(await screen.findByRole('button', { name: 'Muro de la arena' }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText(/Only they can move it/)).toBeInTheDocument()
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent).filter((t) => t !== 'Close')).toEqual(['Ask'])
    await userEvent.type(within(sheet).getByRole('textbox', { name: 'What to ask Ana' }), 'Deja un hueco para la puerta')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Ask' }))
    expect(api).toHaveBeenCalledWith('/team/ask', { method: 'POST', body: { to: 'Ana', title: 'Muro de la arena', text: 'Deja un hueco para la puerta' } })
  })

  it('sin equipo no aparece', async () => {
    vi.mocked(api).mockImplementation(async () => ({ me: null, peers: [] }) as never)
    const { container } = render(<EquipoStrip />)
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith('/team'))
    expect(container).toBeEmptyDOMElement()
  })
})

describe('Equipo (vista)', () => {
  const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
  const tarea = (id: string, over: Record<string, unknown> = {}) => ({ id, createdAt: hace(600), updatedAt: hace(5), title: id, spec: '', acceptance: [], state: 'implementando',
    blockedReason: null, decisionId: null, area: 'gameplay', assigneeRole: null, assigneeProvider: null, parentTaskId: null, dependsOn: [], worktreeId: null, budgetId: null, ...over })
  const montar = async (equipo: unknown) => {
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/team' ? equipo
      : path === '/tasks' ? [tarea('Botín en cofres', { startedAt: hace(40), plannedMinutes: 90 }), tarea('Escaleras', { state: 'done', updatedAt: hace(1), closedAt: hace(1) }), tarea('En cola', { state: 'preparada' })]
      : path === '/approvals' ? { pending: 0, items: [], general: [] } : []) as never)
    render(<RouterProvider router={createMemoryRouter([{ path: '/equipo', element: <><Equipo /><TareaGlobal /></> }, { path: '/chat', element: <p>chat</p> }], { initialEntries: ['/equipo'] })} />)
    await act(async () => { await refresh() })
  }

  it('una tarjeta por persona (la propia primero) con avatar, frente, presencia, cerradas en 7 días con su línea, sus tareas y cómo pedirle algo', async () => {
    await montar({ me: { id: 'r', name: 'Richard', frente: 'Interfaz y mapa', github: 'richard' }, peers: [
      { id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: hace(1), github: null, leases: [], build: null,
        tasks: [{ id: 'x', title: 'Caída de Heavy', state: 'revisando', area: 'animacion' }, { id: 'y', title: 'Luces', state: 'preparada', area: 'escenarios' }],
        done: [{ id: 'd1', title: 'A', summary: '', at: hace(30) }, { id: 'd2', title: 'B', summary: '', at: hace(60 * 30) }],
        cerradasPorDia: [{ dia: diaClave(new Date(Date.now() - 30 * 60_000)), n: 1 }, { dia: diaClave(new Date(Date.now() - 30 * 3_600_000)), n: 1 }] },
      { id: 'a', name: 'Ana', frente: 'Sonido', present: false, updatedAt: hace(4), leases: [], build: null, tasks: [] }] })
    await waitFor(() => expect(screen.getAllByRole('region')).toHaveLength(3))
    const tarjetas = screen.getAllByRole('region')
    expect(tarjetas.map((t) => t.getAttribute('aria-label'))).toEqual(['Richard', 'German', 'Ana'])
    const [yo, german, ana] = tarjetas
    expect(within(yo).getAllByRole('img', { name: 'Richard' })[0]).toHaveAttribute('src', 'https://github.com/richard.png?size=64')
    expect(yo).toHaveTextContent('Interfaz y mapa'); expect(yo).toHaveTextContent('Trabajando')
    expect(yo).toHaveTextContent('Has cerrado 1 tarea esta semana.')
    expect(within(yo).getByRole('link', { name: 'Botín en cofres' })).toBeInTheDocument()
    expect(within(yo).queryByText('En cola')).toBeNull()
    expect(yo).toHaveTextContent('1 más en cola.')
    expect(german).toHaveTextContent('Trabajando'); expect(german).toHaveTextContent('Ha cerrado 2 tareas esta semana.')
    expect(within(german).getByRole('img', { name: /Tareas cerradas por German cada día/ })).toBeInTheDocument()
    expect(within(german).getByRole('listitem')).toHaveTextContent('Caída de HeavyEn revisión')
    expect(within(german).queryByText('Luces')).toBeNull()
    expect(ana).toHaveTextContent('Visto hace 4 minutos')
    await userEvent.click(within(german).getByRole('button', { name: 'Dejarle un recado' }))
    const dlg = await screen.findByRole('dialog', { name: 'Dejarle un recado a German' })
    fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: 'Mira la caída' } })
    await userEvent.click(within(dlg).getByRole('button', { name: 'Enviar' }))
    expect(api).toHaveBeenCalledWith('/team/ask', { method: 'POST', body: { to: 'German', text: 'Mira la caída' } })
    await userEvent.click(within(german).getByRole('button', { name: 'Crearle una tarea' }))
    const tareaDlg = await screen.findByRole('dialog', { name: 'Crearle una tarea a German' })
    fireEvent.change(within(tareaDlg).getByRole('textbox'), { target: { value: 'Animar la escalera' } })
    await userEvent.click(within(tareaDlg).getByRole('button', { name: 'Enviar' }))
    expect(api).toHaveBeenCalledWith('/team/ask', { method: 'POST', body: { to: 'German', title: 'Tarea nueva: Animar la escalera', text: 'Animar la escalera' } })
  })

  it('con GitHub encendido, «Crearle una tarea» y «Dejarle un recado» van por /team/tareas y /team/recados', async () => {
    await montar({ github: true, me: { id: 'r', name: 'Richard', frente: 'Interfaz' }, peers: [
      { id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: hace(1), github: 'gerillanes7', leases: [], build: null, tasks: [] }] })
    const german = await screen.findByRole('region', { name: 'German' })
    await userEvent.click(within(german).getByRole('button', { name: 'Dejarle un recado' }))
    const dlg = await screen.findByRole('dialog', { name: 'Dejarle un recado a German' })
    fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: 'Mira la caída' } })
    await userEvent.click(within(dlg).getByRole('button', { name: 'Enviar' }))
    expect(api).toHaveBeenCalledWith('/team/recados', { method: 'POST', body: { para: 'German', texto: 'Mira la caída' } })
    await userEvent.click(within(german).getByRole('button', { name: 'Crearle una tarea' }))
    const tareaDlg = await screen.findByRole('dialog', { name: 'Crearle una tarea a German' })
    fireEvent.change(within(tareaDlg).getByRole('textbox'), { target: { value: 'Animar la escalera\nCon pasos de piedra' } })
    await userEvent.click(within(tareaDlg).getByRole('button', { name: 'Enviar' }))
    expect(api).toHaveBeenCalledWith('/team/tareas', { method: 'POST', body: { para: 'German', title: 'Animar la escalera', que: 'Animar la escalera\nCon pasos de piedra' } })
    expect(vi.mocked(api).mock.calls.some((c) => c[0] === '/team/ask')).toBe(false)
  })

  it('la presencia y lo que hace cada persona salen de /team (estado y haciendo), no de cuándo se movió su ficha', async () => {
    await montar({ me: { id: 'r', name: 'Richard', frente: 'Interfaz', estado: 'conectado', haciendo: [] }, peers: [
      { id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: hace(1), leases: [], build: null, tasks: [],
        estado: 'conectado', haciendo: [] },
      { id: 'a', name: 'Ana', frente: 'Sonido', present: true, updatedAt: hace(40), leases: [], build: null, tasks: [],
        estado: 'trabajando', haciendo: [{ taskId: 't9', titulo: 'Pasos en piedra', ahora: 'mezclando variantes' }] }] })
    await waitFor(() => expect(screen.getAllByRole('region')).toHaveLength(3))
    const [yo, german, ana] = screen.getAllByRole('region')
    expect(yo).toHaveTextContent('Conectado')
    expect(german).toHaveTextContent('Conectado'); expect(german).not.toHaveTextContent('Trabajando')
    expect(ana).toHaveTextContent('Trabajando')
  })

  it('«Trabajando» solo con algo en marcha: con el planificador en pausa dice «En pausa»', async () => {
    await montar({ me: { id: 'r', name: 'Richard', frente: 'Interfaz', estado: 'trabajando', haciendo: [], pausado: true }, peers: [
      { id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: hace(1), leases: [], build: null, tasks: [], estado: 'conectado', haciendo: [], pausado: true }] })
    await waitFor(() => expect(screen.getAllByRole('region')).toHaveLength(2))
    const [yo, german] = screen.getAllByRole('region')
    expect(yo).toHaveTextContent('En pausa'); expect(yo).not.toHaveTextContent('Trabajando')
    expect(german).toHaveTextContent('En pausa')
  })

  it('como en Elsefall: una sola lista legible, estado en palabras, tiempo en horas, sin fechas ISO; cada tarea abre su modal', async () => {
    const r116 = 'R116 Munición y cargas se reponen jugando'
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/team' ? { me: { id: 'r', name: 'Richard', frente: 'Interfaz y mapa', estado: 'conectado', haciendo: [] }, peers: [
      { id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: hace(1), leases: [], build: null, tasks: [{ id: 'R111', title: 'R111 Los drones se pueden golpear', state: 'implementando', area: 'ia' }],
        // ficha de un Nomos viejo: `ahora` era una fecha ISO
        haciendo: [{ taskId: 'R111', titulo: 'R111 Los drones se pueden golpear', ahora: '2026-11-15T22:42:03.467Z' }] }] }
      : path === '/tasks' ? [
        tarea('R116', { title: r116, startedAt: hace(1568), state: 'implementando', blockedReason: 'orca: cli_error: git worktree add: Preparing worktree', motivo: 'No pudo preparar su copia de trabajo' }),
        tarea('R109', { title: 'R109 Escaleras y posición', startedAt: hace(130), state: 'revisando', ahora: 'El revisor mira el trabajo' }),
        tarea('R113', { title: 'R113 El botín se elige también en los cofres', startedAt: hace(40), plannedMinutes: 90, ahora: 'Compilando y comprobando' }),
        tarea('R114', { title: 'R114 Aviso de equipo', startedAt: hace(20), state: 'probando', dependsOn: ['R109'], ahora: 'Depende de R109 Escaleras y posición (revisando)' }),
        tarea('R115', { title: 'R115 Minimapa', startedAt: hace(3000), state: 'integrando' }),
      ] : path === '/approvals' ? { pending: 0, items: [], general: [] } : []) as never)
    render(<RouterProvider router={createMemoryRouter([{ path: '/equipo', element: <><Equipo /><TareaGlobal /></> }], { initialEntries: ['/equipo'] })} />)
    await act(async () => { await refresh() })
    const yo = await screen.findByRole('region', { name: 'Richard' })
    const filas = within(within(yo).getByRole('list', { name: 'Tareas abiertas de Richard' })).getAllByRole('listitem')
    expect(filas).toHaveLength(5)
    const fila = (t: string) => filas.find((f) => f.textContent!.startsWith(t))!
    expect(fila('R116')).toHaveTextContent('Atascada: no pudo preparar su copia de trabajo')
    expect(fila('R116')).toHaveTextContent('26 h')
    expect(fila('R109')).toHaveTextContent('En revisión'); expect(fila('R109')).toHaveTextContent(/2 h (9|10) min/)
    expect(fila('R115')).toHaveTextContent('2 días')
    expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}T/)
    expect(document.body.textContent).not.toMatch(/\d{3,} min/)
    // nada en negrita salvo el título
    expect(yo.querySelectorAll('b, strong')).toHaveLength(0)
    // la tarea abre su modal; dentro, «Depende de R109…» salta a R109 en el mismo modal
    await userEvent.click(within(fila('R114')).getByRole('link', { name: 'R114 Aviso de equipo' }))
    const modal = await screen.findByRole('dialog', { name: 'R114 Aviso de equipo' })
    await userEvent.click(within(modal).getAllByRole('link', { name: 'R109 Escaleras y posición' })[0])
    expect(await screen.findByRole('dialog', { name: 'R109 Escaleras y posición' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'R114 Aviso de equipo' })).toBeNull()
  })

  it('cerradas de un compañero: su cifra entera publicada (162 esta semana); con ficha vieja, «sin datos», no «0»', async () => {
    const serie = Array.from({ length: 14 }, (_, i) => ({ dia: diaClave(new Date(Date.now() - (13 - i) * 86_400_000)), n: i >= 7 ? [20, 25, 30, 22, 18, 27, 20][i - 7] : 5 }))
    await montar({ me: { id: 'r', name: 'Richard', frente: 'Interfaz' }, peers: [
      { id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: hace(1), leases: [], build: null, tasks: [], cerradasPorDia: serie, cerradasTotal: 400,
        done: [{ id: 'd1', title: 'A', summary: '', at: hace(30) }] },
      { id: 'a', name: 'Ana', frente: 'Sonido', present: true, updatedAt: hace(1), leases: [], build: null, tasks: [], done: [{ id: 'd2', title: 'B', summary: '', at: hace(30) }] }] })
    const german = await screen.findByRole('region', { name: 'German' }), ana = screen.getByRole('region', { name: 'Ana' })
    expect(german).toHaveTextContent('Ha cerrado 162 tareas esta semana.')
    expect(ana).toHaveTextContent('Sin datos de lo que cierra: su Nomos aún no los publica.')
    expect(ana).not.toHaveTextContent('Ha cerrado')
    expect(within(ana).queryByRole('img', { name: /Tareas cerradas por Ana/ })).toBeNull()
  })

  it('una tarea de otra persona abre su modal en modo lectura', async () => {
    await montar({ me: { id: 'r', name: 'Richard', frente: 'Interfaz' }, peers: [
      { id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: hace(1), leases: [], build: null,
        tasks: [{ id: 'x', title: 'Caída de Heavy', state: 'revisando', area: 'animacion' }] }] })
    const german = await screen.findByRole('region', { name: 'German' })
    await userEvent.click(within(german).getByRole('link', { name: 'Caída de Heavy' }))
    const modal = await screen.findByRole('dialog', { name: 'Caída de Heavy' })
    expect(modal).toHaveTextContent('Es de German')
    expect(within(modal).queryByRole('button', { name: 'Apurar' })).toBeNull()
  })

  it('sin equipo configurado: una sola tarjeta y una frase que dice cómo invitar a alguien', async () => {
    await montar({ me: null, peers: [] })
    const tarjetas = await screen.findAllByRole('region')
    expect(tarjetas).toHaveLength(1)
    expect(tarjetas[0]).toHaveTextContent('Tú')
    expect(screen.getByText(/Para sumar a alguien/)).toBeInTheDocument()
  })
})
