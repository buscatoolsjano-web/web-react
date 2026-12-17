import { describe, expect, it } from 'vitest'
import { comoUuid, destinatariosRespuesta } from './correo'

describe('comoUuid', () => {
  it('le pone los guiones a un md5, sin cambiar el valor', () => {
    expect(comoUuid('0123456789ABCDEF0123456789abcdef')).toBe('01234567-89ab-cdef-0123-456789abcdef')
  })

  it('deja igual lo que ya es un UUID o no es un md5', () => {
    expect(comoUuid('01234567-89ab-cdef-0123-456789abcdef')).toBe('01234567-89ab-cdef-0123-456789abcdef')
    expect(comoUuid('corto')).toBe('corto')
    expect(comoUuid(null)).toBe(null)
  })

  it('queda con la forma que pide la API de correo', () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    expect(comoUuid('d41d8cd98f00b204e9800998ecf8427e')).toMatch(uuid)
  })
})

describe('destinatariosRespuesta', () => {
  const yo = 'jano@x.com'
  const m = (id: string, fecha: number, de: string, para: string, cc = '', responderA = '') => ({ id, fecha, de, para, cc, responderA })

  it('contesta el último mensaje, a quien lo mandó', () => {
    const r = destinatariosRespuesta(
      [m('a', 1, 'Jano <jano@x.com>', 'cliente@y.com'), m('b', 2, '"Ana Pérez" <Ana@Y.com>', 'jano@x.com', 'jefe@y.com')],
      yo,
      false,
    )
    expect(r).toEqual({ ref: 'b', para: ['ana@y.com'], cc: [] })
  })

  it('respeta el Reply-To', () => {
    const r = destinatariosRespuesta([m('b', 2, 'noreply@y.com', 'jano@x.com', '', 'compras@y.com')], yo, false)
    expect(r?.para).toEqual(['compras@y.com'])
  })

  it('si el último es nuestro, vuelve a ir a quien iba', () => {
    const r = destinatariosRespuesta([m('a', 1, 'ana@y.com', 'jano@x.com'), m('b', 2, 'jano@x.com', 'ana@y.com, beto@y.com')], yo, false)
    expect(r).toEqual({ ref: 'b', para: ['ana@y.com', 'beto@y.com'], cc: [] })
  })

  it('con «todos» suma para y CC, sin la casilla propia ni repetidos', () => {
    const r = destinatariosRespuesta([m('b', 2, 'ana@y.com', 'jano@x.com, beto@y.com', 'ana@y.com, caro@y.com')], yo, true)
    expect(r).toEqual({ ref: 'b', para: ['ana@y.com'], cc: ['beto@y.com', 'caro@y.com'] })
  })

  it('un mail a uno mismo se contesta a uno mismo', () => {
    const r = destinatariosRespuesta([m('a', 1, 'Jano <jano@x.com>', 'jano@x.com')], yo, false)
    expect(r).toEqual({ ref: 'a', para: ['jano@x.com'], cc: [] })
  })

  it('un hilo vacío no tiene a quién', () => {
    expect(destinatariosRespuesta([], yo, false)).toBeNull()
  })
})
