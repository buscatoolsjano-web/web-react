import { describe, expect, it } from 'vitest'
import { contactoDelMail, rutaCotizacion } from './formato'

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

  it('con contacto, lo manda; sin contacto, no', () => {
    expect(new URL(rutaCotizacion('c1', 'x', 'k9'), 'http://x').searchParams.get('contacto')).toBe('k9')
    expect(new URL(rutaCotizacion('c1', 'x', null), 'http://x').searchParams.has('contacto')).toBe(false)
  })
})

describe('contactoDelMail', () => {
  const contactos = [
    { id: 'k1', email: 'carlos@mabe.com.ar' },
    { id: 'k2', email: 'Martin.Ruiz@mabe.com.ar' },
  ]

  it('prefiere el contacto que guardó el vínculo', () => {
    expect(contactoDelMail('k7', contactos, ['martin.ruiz@mabe.com.ar'])).toBe('k7')
  })

  it('si no hay, busca la dirección entre los participantes, sin mayúsculas', () => {
    expect(contactoDelMail(null, contactos, ['info@buscatools.com.ar', 'martin.ruiz@mabe.com.ar'])).toBe('k2')
  })

  it('sin coincidencia, ninguno', () => {
    expect(contactoDelMail(null, contactos, ['otro@mabe.com.ar'])).toBeNull()
  })
})
