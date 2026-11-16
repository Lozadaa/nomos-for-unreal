import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

vi.mock('@/api', () => ({ token: 'tok', ApiError: class extends Error { status = 0 }, api: vi.fn(), markUnauthorized: vi.fn() }))
import { api } from '@/api'
import { resetStore } from '@/store'
import { Calor, tinte } from './Calor'
import { Fichas } from './Fichas'
import { Galeria } from './Galeria'
import { colocar, Lienzo } from './Lienzo'
import { quienLoTiene, Red } from './Red'
import type { DatosGaleria, DatosLienzo, DatosRed } from './tipos'
import { Estudio } from '@/views/Estudio'
import { TableroPagina } from '@/views/TableroPagina'

const red: DatosRed = {
  izquierda: [{ id: 'rusty', titulo: 'Rusty Shortsword', sub: 'Arma' }, { id: 'ember', titulo: 'Ember Blade', sub: 'Arma' }, { id: 'codex', titulo: 'Temporal Codex' }],
  derecha: [{ id: 'slash', titulo: 'Slash' }, { id: 'wave', titulo: 'Blade Wave' }, { id: 'bolt', titulo: 'Time Bolt' }],
  enlaces: [{ de: 'rusty', a: 'slash', clase: 'LMB' }, { de: 'rusty', a: 'wave', clase: 'Q' }, { de: 'ember', a: 'slash', clase: 'LMB' }, { de: 'codex', a: 'bolt', clase: 'RMB' }],
  clases: [{ id: 'LMB', nombre: 'Clic izquierdo' }, { id: 'RMB', nombre: 'Clic derecho' }, { id: 'Q', nombre: 'Tecla Q' }],
}
const galeria: DatosGaleria = { filas: [
  { id: 'arana', titulo: 'Araña cazadora', sub: 'Enemigo', celdas: [
    { id: 'arana-andar', titulo: 'Andar', media: { tipo: 'video', url: 'Arte/andar.mp4' } },
    { id: 'arana-salto', titulo: 'Preparar el salto', media: { tipo: 'tira', url: 'Arte/salto.png', cuadros: 6 } },
  ] },
  { id: 'heavy', titulo: 'Aventurero Heavy', celdas: [{ id: 'heavy-golpe', titulo: 'Golpe', media: { tipo: 'imagen', url: 'Arte/golpe.png' } }] },
] }
const lienzo: DatosLienzo = {
  nodos: [{ id: 'encargo', titulo: 'Encargo', estado: 'hecho', nota: 'Prompt aprobado' }, { id: 'imagen', titulo: 'Imagen', estado: 'hecho' },
    { id: 'modelo', titulo: 'Modelo 3D', estado: 'toca', nota: 'Te toca: ¿vale este modelo?' }, { id: 'huesos', titulo: 'Huesos', estado: 'pendiente' }],
  aristas: [['encargo', 'imagen'], ['imagen', 'modelo'], ['modelo', 'huesos']],
}

let values: Map<string, string>
beforeEach(() => {
  cleanup(); resetStore()
  values = new Map()
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) })
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async () => ({ ok: true }) as never)
})
afterEach(cleanup)

describe('Red', () => {
  it('un nodo por lado, una línea por enlace con el color de su clase y su leyenda; «lo tienen N»; tabla equivalente', () => {
    const { container } = render(<Red datos={red} />)
    const svg = container.querySelector('svg.graf-red')!
    expect(svg.querySelectorAll('g.l')).toHaveLength(3)
    expect(svg.querySelectorAll('g.r')).toHaveLength(3)
    const lineas = svg.querySelectorAll('path')
    expect(lineas).toHaveLength(4)
    expect([...lineas].map((p) => p.getAttribute('stroke'))).toEqual(['var(--fg)', 'var(--rev)', 'var(--fg)', 'var(--run)'])
    expect(screen.getByText('Clic izquierdo', { selector: '.ley span' })).toBeInTheDocument()
    expect(quienLoTiene(red, 'slash')).toBe('lo tienen 2 objetos')
    expect(svg.querySelector('[data-nodo="slash"]')).toHaveTextContent('lo tienen 2 objetos')
    expect(svg.querySelector('[data-nodo="bolt"]')).toHaveTextContent('solo un objeto')
    const tabla = screen.getByRole('region', { name: 'La misma información, en tabla' })
    const rusty = within(tabla).getByRole('row', { name: /Rusty Shortsword/ })
    expect(rusty).toHaveTextContent('Slash'); expect(rusty).toHaveTextContent('Blade Wave'); expect(rusty).toHaveTextContent('no tiene')
  })
  it('un nodo sin imagen no dibuja cuadro: su texto empieza donde empezaría el cuadro', () => {
    const { container } = render(<Red datos={red} />)
    const nodo = container.querySelector('[data-nodo="rusty"]')!
    expect(nodo.querySelector('image')).toBeNull()
    expect(nodo.querySelector('rect[fill="var(--s3)"]')).toBeNull()
    expect([...nodo.querySelectorAll('text')].map((t) => t.getAttribute('x'))).toEqual(['0', '0'])
  })
  it('al enfocar o pasar por un nodo solo sus líneas quedan destacadas', () => {
    const { container } = render(<Red datos={red} />)
    const svg = container.querySelector('svg.graf-red')!
    fireEvent.focus(svg.querySelector('[data-nodo="rusty"]')!)
    expect(svg).toHaveClass('foco')
    expect([...svg.querySelectorAll('path')].map((p) => p.classList.contains('on'))).toEqual([true, true, false, false])
    fireEvent.blur(svg.querySelector('[data-nodo="rusty"]')!)
    fireEvent.mouseEnter(svg.querySelector('[data-nodo="slash"]')!)
    expect([...svg.querySelectorAll('path')].map((p) => p.classList.contains('on'))).toEqual([true, false, true, false])
    expect(svg.querySelector('[data-nodo="ember"]')).toHaveClass('on')
  })
})

describe('Calor', () => {
  it('una celda por valor con número y unidad, intensidad proporcional y el cero atenuado', () => {
    render(<Calor datos={{ columnas: ['Común', 'Rara'], unidad: '%', filas: [{ titulo: 'Suelto', sub: 'Upper', valores: [65, 0] }, { titulo: 'Jefe', sub: 'cualquiera', valores: [20, 30] }] }} />)
    const celdas = screen.getAllByRole('cell').filter((c) => c.hasAttribute('data-valor'))
    expect(celdas).toHaveLength(4)
    expect(celdas[0]).toHaveTextContent('65 %')
    expect(celdas[0].getAttribute('style')).toContain('60%')
    expect(celdas[2].getAttribute('style')).toContain(`${Math.round((20 / 65) * 60)}%`)
    expect(within(celdas[1]).getByText('0')).toHaveClass('no')
    expect(celdas[1].getAttribute('style')).toBeNull()
    expect(tinte(0, 10, 0)).toBeUndefined()
  })
})

describe('Fichas', () => {
  it('tabla por grupos con cabecera de grupo', () => {
    render(<Fichas datos={{ columnas: [{ id: 'nombre', nombre: 'Nombre' }, { id: 'peso', nombre: 'Peso' }], grupos: [
      { titulo: 'Skeleton', filas: [{ nombre: 'Rusty Shortsword', peso: '3' }, { nombre: 'Bone Bow', peso: '' }] }, { titulo: 'Golem', filas: [{ nombre: 'Ember Blade', peso: '2,5' }] }] }} />)
    expect(screen.getAllByRole('rowgroup').length).toBe(3)
    expect(screen.getByRole('rowheader', { name: 'Skeleton' })).toHaveAttribute('colspan', '2')
    expect(screen.getByRole('row', { name: /Bone Bow/ })).toHaveTextContent('sin dato')
  })
})

describe('Galería', () => {
  const montar = (celdas = {}) => render(<Galeria tablero="animaciones" datos={galeria} celdas={celdas} onCambio={() => {}} />)
  it('una fila por personaje y una casilla por animación que se reproduce: vídeo en bucle y silenciado o tira con steps; sello de estado', () => {
    const { container } = montar({ 'arana-salto': { estado: 'error', nota: 'Las patas atraviesan', updatedAt: '' }, 'arana-andar': { estado: 'bien', nota: null, updatedAt: '' } })
    expect(container.querySelectorAll('.anim-fila')).toHaveLength(2)
    expect(container.querySelectorAll('.cel')).toHaveLength(3)
    const video = container.querySelector('video')!
    expect(video.loop).toBe(true); expect(video.muted).toBe(true); expect(video.autoplay).toBe(true)
    const tira = container.querySelector('.spr') as HTMLElement
    expect(tira.style.getPropertyValue('--cuadros')).toBe('6')
    expect(screen.getByRole('button', { name: 'Araña cazadora, Preparar el salto: Con error' })).toHaveClass('mal')
    expect(screen.getByRole('button', { name: 'Araña cazadora, Andar: Bien' }).querySelector('.sello')).toHaveClass('ok')
    expect(screen.getByText('2 de 3 revisadas, 1 con errores.')).toBeInTheDocument()
  })
  it('clic abre el modal con el medio grande, la nota y Reportar error / Está bien', async () => {
    montar({ 'arana-salto': { estado: 'error', nota: 'Las patas atraviesan', updatedAt: '' } })
    await userEvent.click(screen.getByRole('button', { name: /^Araña cazadora, Preparar el salto:/ }))
    const modal = await screen.findByRole('dialog', { name: 'Preparar el salto' })
    expect(modal).toHaveTextContent('Las patas atraviesan')
    fireEvent.change(within(modal).getByRole('textbox'), { target: { value: 'La cola se dobla' } })
    await userEvent.click(within(modal).getByRole('button', { name: 'Reportar error' }))
    expect(api).toHaveBeenCalledWith('/tableros/animaciones/celdas/arana-salto', { method: 'POST', body: { estado: 'error', nota: 'La cola se dobla' } })
  })
  it('clic derecho y «⋯» dan lo mismo; «Enviar N reportes» solo con N > 0 y llama a /reportes', async () => {
    montar()
    expect(screen.queryByRole('button', { name: /^Enviar/ })).toBeNull()
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Aventurero Heavy, Golpe:/ }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Está bien', 'Reportar un error'])
    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Acciones de «Aventurero Heavy, Golpe»' }))
    expect(within(await screen.findByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Está bien', 'Reportar un error'])
    cleanup()
    montar({ 'arana-salto': { estado: 'error', nota: 'x', updatedAt: '' }, 'heavy-golpe': { estado: 'error', nota: 'y', updatedAt: '' } })
    await userEvent.click(screen.getByRole('button', { name: 'Enviar 2 reportes' }))
    expect(api).toHaveBeenCalledWith('/tableros/animaciones/reportes', { method: 'POST', body: {} })
  })
  it('con movimiento reducido no se reproduce sola', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    const { container } = montar()
    expect(container.querySelector('video')!.autoplay).toBe(false)
    vi.unstubAllGlobals()
  })
})

describe('Lienzo', () => {
  it('nodos y aristas, controles con aria-label, el nodo que toca a la vista y posiciones recordadas por tablero', () => {
    const pos = colocar(lienzo)
    expect(pos.encargo.x).toBeLessThan(pos.imagen.x); expect(pos.imagen.x).toBeLessThan(pos.modelo.x)
    const { container } = render(<Lienzo tablero="guantelete" datos={lienzo} />)
    expect(container.querySelectorAll('.nodo')).toHaveLength(4)
    expect(container.querySelectorAll('.cvw path')).toHaveLength(3)
    expect(container.querySelector('.cvw path.aqui')).not.toBeNull()
    expect(container.querySelector('[data-nodo="modelo"]')).toHaveClass('n-toca')
    for (const name of ['Acercar', 'Alejar', 'Ver todo']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
    cleanup()
    values.set('nomos.lienzo.guantelete', JSON.stringify({ modelo: { x: 999, y: 555 } }))
    const otro = render(<Lienzo tablero="guantelete" datos={lienzo} />)
    const modelo = otro.container.querySelector('[data-nodo="modelo"]') as HTMLElement
    expect([modelo.style.left, modelo.style.top]).toEqual(['999px', '555px'])
  })
})

describe('Estudio', () => {
  const montar = (url = '/estudio') => render(<RouterProvider router={createMemoryRouter([{ path: '/estudio', element: <Estudio /> }, { path: '/estudio/:tablero', element: <TableroPagina /> }], { initialEntries: [url] })} />)
  it('una tarjeta por tablero con su vista, título y descripción; el catálogo de vistas; pedir uno nuevo va al director', async () => {
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/tableros' ? [{ id: 'armas', titulo: 'Armas y habilidades', vista: 'red', descripcion: '10 objetos que atacan', fuente: 'Content/Objetos.csv' },
      { id: 'rareza', titulo: 'Rareza', vista: 'calor', fuente: 'Content/Rareza.csv', vistaPrevia: { tipo: 'calor', filas: [[1, 0.5, 0]] } }]
      : path === '/tableros/vistas' ? [{ id: 'red', nombre: 'Red', sirvePara: 'qué está conectado con qué', datos: '' }] : { ok: true }) as never)
    montar()
    const tarjeta = await screen.findByRole('link', { name: /Armas y habilidades/ })
    expect(tarjeta).toHaveAttribute('href', '/estudio/armas')
    expect(tarjeta).toHaveTextContent('Red'); expect(tarjeta).toHaveTextContent('10 objetos que atacan')
    expect(tarjeta).not.toHaveTextContent('Content/')
    const franja = screen.getByRole('link', { name: /Rareza/ }).querySelector('.calor-previa')!
    expect(franja.querySelectorAll(':scope > span > span')).toHaveLength(3)
    expect(await screen.findByText('qué está conectado con qué')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: /Dilo con tus palabras/ }), { target: { value: 'los enemigos con su vida' } })
    await userEvent.click(screen.getByRole('button', { name: 'Pedir tablero' }))
    expect(api).toHaveBeenCalledWith('/messages', { method: 'POST', body: { text: 'Quiero un tablero nuevo en el Estudio: los enemigos con su vida' } })
  })
  it('sin tableros, un estado vacío que explica qué es y cómo pedir el primero', async () => {
    vi.mocked(api).mockImplementation(async (path: string) => (path === '/tableros' || path === '/tableros/vistas' ? [] : { ok: true }) as never)
    montar()
    expect(await screen.findByRole('region', { name: 'Sin tableros' })).toHaveTextContent('Pide el primero')
  })
  it('un tablero cuyo archivo falta dice qué falta en una frase y no se cae', async () => {
    vi.mocked(api).mockImplementation(async () => ({ id: 'armas', titulo: 'Armas', vista: 'red', fuente: 'x.csv', leidoEn: new Date().toISOString(),
      datos: { izquierda: [], derecha: [], enlaces: [], clases: [] }, aviso: 'No encuentro Content/Mundo/Botin/Objetos.csv', celdas: {} }) as never)
    montar('/estudio/armas')
    expect(await screen.findByRole('status')).toHaveTextContent('Falta algo. No encuentro Content/Mundo/Botin/Objetos.csv.')
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Armas')
    expect(screen.getByText(/^Datos del juego, leídos a las/)).toHaveAttribute('title', 'x.csv')
  })
})
