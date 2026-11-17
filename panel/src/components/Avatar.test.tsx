import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Avatar } from './Avatar'

describe('Avatar', () => {
  it('con usuario: la foto de GitHub sin referer y con tamaño fijo; si no carga, la inicial en el mismo hueco', () => {
    render(<Avatar nombre="German" github="gerillanes7" size="g" />)
    const img = screen.getByRole('img', { name: 'German' })
    expect(img.tagName).toBe('IMG')
    expect(img).toHaveAttribute('src', 'https://github.com/gerillanes7.png?size=64')
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(img).toHaveAttribute('width', '40')
    fireEvent.error(img)
    const inicial = screen.getByRole('img', { name: 'German' })
    expect(inicial.tagName).toBe('SPAN')
    expect(inicial).toHaveTextContent('G')
    expect(inicial).toHaveClass('av', 'g')
  })

  it('sin usuario: la inicial', () => {
    render(<Avatar nombre="Richard" />)
    expect(screen.getByRole('img', { name: 'Richard' })).toHaveTextContent('R')
  })
})
