import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Task } from '@/lib/tasks'

vi.mock('@/api', () => ({ token: 'tok', ApiError: class extends Error { status = 0 }, api: vi.fn(), markUnauthorized: vi.fn() }))
import { api } from '@/api'
import { refresh, resetStore } from '@/store'
import { Galeria } from '@/tableros/Galeria'
import type { DatosGaleria } from '@/tableros/tipos'
import { TareaGlobal } from './Tareas'

const galeria: DatosGaleria = { filas: [{ id: 'heavy', titulo: 'Aventurero Heavy', celdas: [{ id: 'heavy-golpe', titulo: 'Golpe', media: { tipo: 'imagen', url: 'Arte/golpe.png' } }] }] }
const tarea: Task = { id: 't-rep', createdAt: '', updatedAt: '', title: 'Errores en Animaciones (1)', spec: '## Qué\nArreglar lo reportado.', acceptance: [], state: 'pendiente',
  blockedReason: null, decisionId: null, area: 'animacion', assigneeRole: null, assigneeProvider: null, parentTaskId: null, dependsOn: [], worktreeId: null, budgetId: null }

beforeEach(() => {
  cleanup(); resetStore()
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async (path: string) => (path === '/tableros/animaciones/reportes' ? { taskId: 't-rep', reportes: 1 }
    : path === '/tasks' ? [tarea] : path === '/team' ? { me: null, peers: [] } : path === '/approvals' ? { pending: 0, items: [], general: [] } : []) as never)
})
afterEach(cleanup)

describe('Estudio: la tarea de los reportes', () => {
  it('sale nombrada con su enlace y abre su detalle sin salir del tablero', async () => {
    const router = createMemoryRouter([{ path: '/estudio/:tablero', element: <><Galeria tablero="animaciones" datos={galeria}
      celdas={{ 'heavy-golpe': { estado: 'error', nota: 'atraviesa', updatedAt: '' } }} onCambio={() => {}} /><TareaGlobal /></> }], { initialEntries: ['/estudio/animaciones'] })
    render(<RouterProvider router={router} />)
    await act(async () => { await refresh() })
    await userEvent.click(screen.getByRole('button', { name: 'Enviar 1 reporte' }))
    const enlace = await screen.findByRole('link', { name: 'Errores en Animaciones (1)' })
    expect(enlace).toHaveAttribute('href', '?tarea=t-rep')
    await userEvent.click(enlace)
    expect(await screen.findByRole('dialog', { name: 'Errores en Animaciones (1)' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/estudio/animaciones')
  })
})
