import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

vi.mock('@/api', () => ({ token: 'tok', api: vi.fn() }))
import { api } from '@/api'
import { Juego } from './ProjectSwitcher'

const two = [
  { name: 'KratosFabTest', dir: 'C:/u/KratosFabTest', port: 8780, alive: true, current: true },
  { name: 'BlockKings', dir: 'C:/u/Esquina', port: 51234, alive: true, current: false },
]
const show = () => render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <Juego nombre="KratosFabTest" /> }, { path: '/proyectos', element: <p>portada</p> }])} />)

beforeEach(() => { vi.mocked(api).mockReset(); sessionStorage.clear() })
afterEach(cleanup)

describe('Selector de juego en la barra lateral (hito 10)', () => {
  it('con más de un proyecto: los demás juegos abren su panel y «Todos los proyectos» la portada', async () => {
    vi.mocked(api).mockResolvedValue(two)
    sessionStorage.setItem('nomos.portada', '1')
    show()
    await screen.findByText('KratosFabTest')
    await new Promise((r) => setTimeout(r, 20))
    await userEvent.click(screen.getByRole('button', { name: /Cambiar de juego/ }))
    expect(await screen.findByRole('menuitem', { name: 'BlockKings' })).toHaveAttribute('href', 'http://127.0.0.1:51234/')
    expect(screen.getByRole('menuitem', { name: 'Todos los proyectos' })).toBeInTheDocument()
  })
  it('la primera vez de la sesión con varios proyectos, el panel abre la portada; después ya no', async () => {
    vi.mocked(api).mockResolvedValue(two)
    show()
    expect(await screen.findByText('portada')).toBeInTheDocument()
    cleanup()
    show()
    expect(await screen.findByRole('button', { name: /Cambiar de juego/ })).toBeInTheDocument()
  })
  it('con un solo proyecto el menú solo ofrece la portada', async () => {
    vi.mocked(api).mockResolvedValue([two[0]])
    show()
    await new Promise((r) => setTimeout(r, 50))
    await userEvent.click(screen.getByRole('button', { name: /Cambiar de juego/ }))
    expect(await screen.findByRole('menuitem', { name: 'Todos los proyectos' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'BlockKings' })).toBeNull()
  })
})
