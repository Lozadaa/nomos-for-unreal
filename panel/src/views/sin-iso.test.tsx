import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Task } from '@/lib/tasks'

vi.mock('@/api', () => ({ token: 'tok', ApiError: class extends Error { status = 0 }, api: vi.fn(), markUnauthorized: vi.fn() }))
import { api } from '@/api'
import { refresh, resetStore } from '@/store'
import { Equipo } from './Equipo'
import { Estudio } from './Estudio'
import { Inicio } from './Inicio'
import { TareaGlobal, Tareas } from './Tareas'

// Elsefall: «R116 Munición y cargas… · 2026-11-15T22:42:03.467Z». Ninguna fecha en ISO en todo el panel.
const ISO = /\d{4}-\d{2}-\d{2}T/
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const t = (id: string, over: Partial<Task> = {}): Task => ({ id, createdAt: hace(3000), updatedAt: hace(2), title: `${id} Algo del juego`, spec: '', acceptance: [], state: 'implementando',
  blockedReason: null, decisionId: null, area: 'gameplay', assigneeRole: null, assigneeProvider: null, parentTaskId: null, dependsOn: [], worktreeId: null, budgetId: null, ...over })
const datos = (path: string): unknown => {
  if (path === '/tasks') return [t('R116', { startedAt: hace(1568), blockedReason: 'orca: cli_error: git worktree add', motivo: 'No pudo preparar su copia de trabajo', waitReason: `Esperando desde ${hace(30)}` }),
    t('R113', { startedAt: hace(40), plannedMinutes: 90, ahora: 'Compilando y comprobando' }), t('R100', { state: 'done', closedAt: hace(60 * 26) }), t('R101', { state: 'done', closedAt: hace(60 * 24 * 5) })]
  if (path === '/team') return { me: { id: 'r', name: 'Richard', frente: 'Interfaz', haciendo: [{ taskId: 'R113', titulo: 'R113 Algo del juego', ahora: hace(3) }] },
    peers: [{ id: 'g', name: 'German', frente: 'Personajes', present: true, updatedAt: hace(1), leases: [], build: null, tasks: [{ id: 'R111', title: 'R111 Drones', state: 'implementando', area: 'ia', ahora: hace(5) }],
      haciendo: [{ taskId: 'R111', titulo: 'R111 Drones', ahora: '2026-11-15T22:42:03.467Z' }], done: [{ id: 'g1', title: 'Caída', summary: '', at: hace(90) }] }] }
  if (path === '/decisions') return [{ id: 'd1', taskId: 'R113', state: 'open', reason: `Tarea parada en «probando» desde ${hace(10)}`, evidence: [], createdAt: hace(10), chosenOptionId: null, options: [{ id: 'a', label: 'Retomar', description: '' }] }]
  if (path === '/approvals') return { pending: 0, items: [], general: [] }
  if (path === '/tableros') return []
  if (path === '/tableros/vistas') return []
  if (path === '/proveedores') return []
  return []
}

beforeEach(() => { cleanup(); resetStore(); vi.mocked(api).mockReset(); vi.mocked(api).mockImplementation(async (p: string) => datos(p) as never) })
afterEach(cleanup)

describe('ninguna fecha en ISO', () => {
  for (const [nombre, ruta, el] of [['Inicio', '/', <Inicio />], ['Tareas', '/tareas', <Tareas />], ['Equipo', '/equipo', <Equipo />], ['Estudio', '/estudio', <Estudio />],
    ['modal de una tarea', '/tareas?tarea=R116', <Tareas />], ['modal de una hecha', '/?tarea=R100', <Inicio />]] as const) {
    it(nombre, async () => {
      const path = ruta.split('?')[0]
      render(<RouterProvider router={createMemoryRouter([{ path, element: <>{el}<TareaGlobal /></> }], { initialEntries: [ruta] })} />)
      await act(async () => { await refresh() })
      await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
      expect(document.body.textContent).not.toMatch(ISO)
    })
  }
})
