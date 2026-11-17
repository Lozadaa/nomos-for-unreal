import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'

vi.mock('@/api', () => ({ token: 'tok', ApiError: class extends Error { status = 0 }, api: vi.fn(), markUnauthorized: vi.fn() }))
import { api } from '@/api'
import { resetStore } from '@/store'
import { Estudio } from './Estudio'

const vistas = [{ id: 'fichas', nombre: 'Catálogo de fichas', sirvePara: 'muchas cosas del mismo tipo', datos: '' }, { id: 'red', nombre: 'Red', sirvePara: 'qué está conectado con qué', datos: '' }]

beforeEach(() => {
  cleanup(); resetStore()
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async (path: string) => (path === '/tableros' ? [] : path === '/tableros/vistas' ? vistas : null) as never)
})
afterEach(cleanup)

describe('Estudio sin tableros', () => {
  it('pinta el estado vacío y el catálogo, sin peticiones colgadas ni bucle de re-render', async () => {
    render(<RouterProvider router={createMemoryRouter([{ path: '/estudio', element: <Estudio /> }], { initialEntries: ['/estudio'] })} />)
    expect(await screen.findByRole('heading', { name: 'Todavía no hay tableros' })).toBeInTheDocument()
    expect(screen.getByText('Catálogo de fichas')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pedir tablero' })).toBeDisabled()
    const pedidas = vi.mocked(api).mock.calls.length
    // medio segundo después no se ha vuelto a pedir nada: no hay bucle
    await act(async () => { await new Promise((r) => setTimeout(r, 500)) })
    expect(vi.mocked(api).mock.calls.length).toBe(pedidas)
    expect(vi.mocked(api).mock.calls.map((c) => c[0]).sort()).toEqual(['/tableros', '/tableros/vistas'])
  })
})
