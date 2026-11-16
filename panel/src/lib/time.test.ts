import { describe, expect, it } from 'vitest'
import { duracion } from './time'

describe('duracion', () => {
  it('minutos, horas con minutos, horas hasta dos días y días; nunca «1561 min»', () => {
    expect(duracion(40)).toBe('40 min')
    expect(duracion(0)).toBe('0 min')
    expect(duracion(130)).toBe('2 h 10 min')
    expect(duracion(120)).toBe('2 h')
    expect(duracion(1561)).toBe('26 h')
    expect(duracion(1568)).toBe('26 h')
    expect(duracion(3 * 1440 + 30)).toBe('3 días')
  })
})
