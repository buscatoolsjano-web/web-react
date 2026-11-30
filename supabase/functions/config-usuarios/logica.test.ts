import { describe, expect, it } from 'vitest'
import { clasificarErrorAuth, statusDe, validarPedido } from './logica'

const UUID = '11111111-1111-4111-8111-111111111111'
const base = { accion: 'crear_distribuidor', owner_company_id: UUID, nombre: ' Herramientas del Sur ', email: ' Ventas@Sur.com ', password: 'secreta123', descuento: 30 }

describe('config-usuarios · crear_distribuidor', () => {
  it('acepta un alta completa y normaliza nombre y mail', () => {
    expect(validarPedido(base)).toEqual({
      accion: 'crear_distribuidor',
      ownerId: UUID,
      nombre: 'Herramientas del Sur',
      email: 'ventas@sur.com',
      password: 'secreta123',
      descuento: 30,
    })
  })

  it('sin descuento es 0', () => {
    const { descuento: _sinDescuento, ...resto } = base
    expect(validarPedido(resto)).toMatchObject({ descuento: 0 })
  })

  it('rechaza contraseña corta, mail inválido, descuento fuera de rango y campos de más', () => {
    expect(validarPedido({ ...base, password: 'corta' })).toMatchObject({ error: 'contrasena_corta' })
    expect(validarPedido({ ...base, email: 'no-es-mail' })).toMatchObject({ error: 'email_invalido' })
    expect(validarPedido({ ...base, descuento: 100 })).toMatchObject({ error: 'datos_invalidos', campo: 'descuento' })
    expect(validarPedido({ ...base, nombre: '' })).toMatchObject({ error: 'datos_invalidos', campo: 'nombre' })
    expect(validarPedido({ ...base, rol: 'admin' })).toMatchObject({ error: 'campos_no_permitidos', campo: 'rol' })
  })

  it('los errores nuevos tienen su estado', () => {
    expect(statusDe('email_en_uso')).toBe(409)
    expect(statusDe('contrasena_corta')).toBe(422)
    expect(clasificarErrorAuth({ code: 'weak_password' })).toEqual({ status: 422, error: 'contrasena_debil' })
  })
})
