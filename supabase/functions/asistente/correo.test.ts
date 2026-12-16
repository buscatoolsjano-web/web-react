import { describe, expect, it } from 'vitest'
import { comoUuid } from './correo'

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
