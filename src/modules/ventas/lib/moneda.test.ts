import { describe, expect, it, vi } from 'vitest'
import { CODIGO_MONEDA_REQUERIDA, MONEDAS_DOCUMENTO, exigirMoneda } from './moneda'

// El servicio importa el cliente de Supabase; la regla de precio no lo usa.
vi.mock('@/services/supabase/client', () => ({ supabase: {} }))
const { precioSugerido } = await import('../services/productosParaLinea')
const { precioEnMoneda } = await import('./moneda')

describe('precioEnMoneda', () => {
  it('un precio en dólares no entra como pesos', () => {
    expect(precioEnMoneda(100, 'USD', 'ARS')).toBeNull()
    expect(precioEnMoneda(100, 'USD', 'USD')).toBe(100)
  })

  it('mientras no se sabe la moneda, no descarta el precio', () => {
    expect(precioEnMoneda(100, null, 'ARS')).toBe(100)
    expect(precioEnMoneda(100, 'USD', null)).toBe(100)
  })
})

describe('moneda del documento (Fase 14 E3)', () => {
  it('sin moneda corta con el código estable; nunca completa USD', () => {
    for (const vacia of [null, undefined, '', '  ']) {
      expect(() => exigirMoneda(vacia)).toThrow(CODIGO_MONEDA_REQUERIDA)
    }
    expect(exigirMoneda('ARS')).toBe('ARS')
  })

  it('las monedas son las de la tabla currencies', () => {
    // Las tres de siempre primero; después las de los países de los
    // distribuidores (migración 20261201134430).
    expect([...MONEDAS_DOCUMENTO]).toEqual(['USD', 'ARS', 'EUR', 'CLP', 'UYU', 'PYG', 'BOB', 'BRL', 'PEN', 'COP', 'MXN'])
  })

  it('un precio de lista en otra moneda no se sugiere (FX_POLICY = UNDEFINED)', () => {
    const p = {
      id: 'x', sku: 'A', nombre: 'A', marca: null, precio: 100,
      monedaPrecio: 'USD', tarifaId: 'l1', tarifaNombre: 'ZZ Lista',
    }
    expect(precioSugerido(p, 'USD')).toBe(100)
    expect(precioSugerido(p, 'ARS')).toBeNull()
    expect(precioSugerido(p, '')).toBeNull()
    expect(precioSugerido({ ...p, precio: null }, 'USD')).toBeNull()
  })
})
