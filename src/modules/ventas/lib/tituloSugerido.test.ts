import { describe, expect, it } from 'vitest'
import { tituloSugerido } from './tituloSugerido'
import type { LineaBorrador } from './borrador'

const linea = (nombre: string | null, mas: Partial<LineaBorrador> = {}) =>
  ({ tipoLinea: 'item', nombre, ...mas }) as LineaBorrador

describe('tituloSugerido', () => {
  it('sin productos dice a quién va; sin cliente no inventa nada', () => {
    expect(tituloSugerido([], 'Grupo Mirgor S.A.')).toBe('Cotización para Grupo Mirgor S.A.')
    expect(tituloSugerido([linea(null)], null)).toBe('')
  })

  it('con productos dice qué se cotiza', () => {
    expect(tituloSugerido([linea('Balanceador')], 'X')).toBe('Balanceador')
    expect(tituloSugerido([linea('Balanceador'), linea('Punta')], 'X')).toBe('Balanceador y un producto más')
    expect(tituloSugerido([linea('Balanceador'), linea('Punta'), linea('Tubo')], 'X')).toBe('Balanceador y 2 productos más')
  })

  it('los capítulos y las alternativas no cuentan', () => {
    const ls = [linea('Nota', { tipoLinea: 'chapter' }), linea('Punta'), linea('Otra', { alternativa: true })]
    expect(tituloSugerido(ls, 'X')).toBe('Punta')
  })

  it('un nombre largo se corta en una palabra', () => {
    const t = tituloSugerido([linea('palabra '.repeat(30))], null)
    expect(t.length).toBeLessThanOrEqual(71)
    expect(t).toMatch(/palabra…$/)
  })
})
