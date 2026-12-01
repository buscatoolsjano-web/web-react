import { describe, expect, it } from 'vitest'
import { compararLineas, letraRevision, numeroConRevision, type LineaComparable } from './revisiones'

const linea = (p: Partial<LineaComparable>): LineaComparable => ({
  productId: null,
  sku: null,
  nombre: null,
  cantidad: 1,
  precioUnitario: 100,
  descuentoPct: 0,
  ...p,
})

describe('revisiones de cotización', () => {
  it('letras: A, B… Z, AA', () => {
    expect([0, 1, 2, 25, 26].map(letraRevision)).toEqual(['A', 'B', 'C', 'Z', 'AA'])
  })

  it('el número muestra la revisión sólo si hubo revisiones', () => {
    expect(numeroConRevision('COTI-00012', 0)).toBe('COTI-00012')
    expect(numeroConRevision('COTI-00012', undefined)).toBe('COTI-00012')
    expect(numeroConRevision('COTI-00012', 1)).toBe('COTI-00012 · Rev. B')
  })

  it('detecta agregadas, quitadas y cambios de cantidad, precio y descuento', () => {
    const antes = [
      linea({ productId: 'a', sku: 'A', cantidad: 2, precioUnitario: 100 }),
      linea({ productId: 'b', sku: 'B', cantidad: 1 }),
      linea({ nombre: 'Flete', cantidad: 1, precioUnitario: 50 }),
    ]
    const ahora = [
      linea({ productId: 'a', sku: 'A', cantidad: 5, precioUnitario: 90, descuentoPct: 10 }),
      linea({ nombre: 'Flete', cantidad: 1, precioUnitario: 50 }),
      linea({ productId: 'c', sku: 'C' }),
    ]
    const cambios = compararLineas(antes, ahora)
    expect(cambios).toHaveLength(3)
    expect(cambios[0]).toMatchObject({ tipo: 'cambiada', detalles: ['cantidad 2 → 5', 'precio 100 → 90', 'descuento 0 % → 10 %'] })
    expect(cambios[1]).toMatchObject({ tipo: 'agregada', linea: { sku: 'C' } })
    expect(cambios[2]).toMatchObject({ tipo: 'quitada', linea: { sku: 'B' } })
  })

  it('sin cambios, nada; y los capítulos no cuentan', () => {
    const ls = [linea({ productId: 'a' }), linea({ nombre: 'Herramientas', tipoLinea: 'chapter' })]
    expect(compararLineas(ls, [linea({ productId: 'a' })])).toEqual([])
  })

  it('el mismo producto dos veces se empareja en orden', () => {
    const antes = [linea({ productId: 'a', cantidad: 1 }), linea({ productId: 'a', cantidad: 2 })]
    const ahora = [linea({ productId: 'a', cantidad: 1 }), linea({ productId: 'a', cantidad: 3 })]
    expect(compararLineas(antes, ahora)).toMatchObject([{ tipo: 'cambiada', detalles: ['cantidad 2 → 3'] }])
  })
})
