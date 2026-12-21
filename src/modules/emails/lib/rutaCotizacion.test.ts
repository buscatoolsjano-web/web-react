import { describe, expect, it } from 'vitest'
import { rutaCotizacion } from './formato'

describe('rutaCotizacion', () => {
  it('lleva el cliente y el asunto como título', () => {
    const url = new URL(rutaCotizacion('c1', 'OC 9501400440 Puntas Mabe'), 'http://x')
    expect(url.pathname).toBe('/ventas/cotizaciones/nueva')
    expect(url.searchParams.get('cliente')).toBe('c1')
    expect(url.searchParams.get('titulo')).toBe('OC 9501400440 Puntas Mabe')
  })

  it('saca RE:, FW: y sus repeticiones del principio', () => {
    const url = new URL(rutaCotizacion('c1', 'RE: Fwd: re:  Pedido de cotización'), 'http://x')
    expect(url.searchParams.get('titulo')).toBe('Pedido de cotización')
  })

  it('sin asunto, no manda título', () => {
    const url = new URL(rutaCotizacion('c1', null), 'http://x')
    expect(url.searchParams.has('titulo')).toBe(false)
  })
})
