import { describe, expect, it } from 'vitest'
import { cuando, duracion, sinIso } from './time'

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

describe('cuando', () => {
  it('«hace 5 min», «hoy 14:02», «ayer 22:42», «sáb 14 nov»; nunca ISO', () => {
    const ahora = new Date(2026, 10, 17, 15, 0).getTime() // martes 17
    expect(cuando(new Date(2026, 10, 17, 14, 55).toISOString(), ahora)).toBe('hace 5 min')
    expect(cuando(new Date(2026, 10, 17, 9, 2).toISOString(), ahora)).toBe('hoy 09:02')
    expect(cuando(new Date(2026, 10, 16, 22, 42).toISOString(), ahora)).toBe('ayer 22:42')
    expect(cuando(new Date(2026, 10, 14, 22, 42).toISOString(), ahora)).toBe('sáb 14 nov')
    expect(sinIso(`R116 · ${new Date(2026, 10, 16, 22, 42).toISOString()}`, ahora)).toBe('R116 · ayer 22:42')
  })
})
