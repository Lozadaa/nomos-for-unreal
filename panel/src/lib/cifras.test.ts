import { describe, expect, it } from 'vitest'
import { cerradasPorDia, enMarchaPorPersona, horaDeFin, rotuloDia, type TareaCifra } from './cifras'

// fechas en hora local: el día de una tarea es el del reloj de quien mira el panel
const local = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi)
const hoy = local(2026, 11, 16, 15, 0) // lunes
const done = (cuando: Date, persona: string): TareaCifra => ({ state: 'done', closedAt: cuando.toISOString(), persona })

describe('cifras de Inicio', () => {
  it('cerradasPorDia: siete días hasta hoy, por persona, y el corte del día en hora local', () => {
    const tareas = [
      done(local(2026, 11, 15, 23, 59), 'r'), // ayer a las 23:59
      done(local(2026, 11, 16, 0, 1), 'r'), // hoy a las 00:01
      done(local(2026, 11, 16, 9, 0), 'g'),
      done(local(2026, 11, 10, 9, 0), 'g'), // martes: el primer día de la ventana
      done(local(2026, 11, 9, 9, 0), 'g'), // fuera de la ventana
      { state: 'implementando' as const, updatedAt: local(2026, 11, 16).toISOString(), persona: 'r' },
    ]
    const dias = cerradasPorDia(tareas, 7, hoy)
    expect(dias.map((d) => d.dia)).toEqual(['mar', 'mié', 'jue', 'vie', 'sáb', 'ayer', 'hoy'])
    expect(dias.at(-1)!.porPersona).toEqual({ r: 1, g: 1 })
    expect(dias.at(-2)!.porPersona).toEqual({ r: 1 })
    expect(dias[0].porPersona).toEqual({ g: 1 })
    expect(dias.reduce((n, d) => n + Object.values(d.porPersona).reduce((a, b) => a + b, 0), 0)).toBe(4)
    expect(rotuloDia(local(2026, 11, 16, 0, 0), hoy)).toBe('hoy')
  })

  it('cerradasPorDia: una tarea cerrada hace tres días y tocada hoy cuenta en el día de su cierre', () => {
    const tocada: TareaCifra = { state: 'done', closedAt: local(2026, 11, 13, 10).toISOString(), updatedAt: local(2026, 11, 16, 14).toISOString(), persona: 'r' }
    const dias = cerradasPorDia([tocada], 7, hoy)
    expect(dias.at(-1)!.porPersona).toEqual({})
    expect(dias.find((d) => d.dia === 'vie')!.porPersona).toEqual({ r: 1 })
  })

  it('enMarchaPorPersona: implementando, en revisión y esperando decisión; las de cola y las hechas no cuentan', () => {
    const t = (state: TareaCifra['state'], persona: string, decisionId: string | null = null): TareaCifra => ({ state, updatedAt: '', persona, decisionId })
    expect(enMarchaPorPersona([t('implementando', 'r'), t('integrando', 'r'), t('revisando', 'r'), t('probando', 'r', 'd1'), t('preparada', 'r'), t('done', 'r'),
      t('revisando', 'g')])).toEqual([
      { persona: 'r', implementando: 2, revisando: 1, esperaDecision: 1 },
      { persona: 'g', implementando: 0, revisando: 1, esperaDecision: 0 },
    ])
  })

  it('horaDeFin: lo que queda de lo previsto repartido entre las que corren a la vez; null sin previsión', () => {
    const ahora = local(2026, 11, 16, 15, 0)
    const hace = (min: number) => new Date(ahora.getTime() - min * 60_000).toISOString()
    expect(horaDeFin([{ state: 'implementando', updatedAt: '' }], ahora)).toBeNull()
    const fin = horaDeFin([
      { state: 'implementando', updatedAt: '', plannedMinutes: 90, startedAt: hace(30) }, // quedan 60
      { state: 'revisando', updatedAt: '', plannedMinutes: 60, startedAt: hace(90) }, // pasada: 0
      { state: 'preparada', updatedAt: '', plannedMinutes: 60 }, // 60
      { state: 'done', updatedAt: '', plannedMinutes: 500 },
    ], ahora)
    // 120 minutos entre las 2 que corren a la vez → 60 minutos
    expect(fin).toEqual(local(2026, 11, 16, 16, 0))
  })
})
