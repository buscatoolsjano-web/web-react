import { describe, expect, it } from 'vitest'
import { errorLlano, suavizarError } from './errorLlano'

describe('errorLlano', () => {
  it('conserva el qué y cambia la cola técnica', () => {
    expect(errorLlano('No se pudo leer el pedido: permission denied for table purchase_orders')).toBe(
      'No se pudo leer el pedido: no tenés permiso para hacer esto. Si te hace falta, pedíselo a un administrador.',
    )
  })

  it('un mensaje técnico solo queda entero en castellano', () => {
    expect(errorLlano('TypeError: Failed to fetch')).toBe(
      'No hay conexión con el servidor. Revisá internet y probá de nuevo.',
    )
    expect(errorLlano('JWT expired')).toBe('Tu sesión venció. Volvé a entrar.')
  })

  it('reconoce los códigos de la base', () => {
    expect(errorLlano('No se pudo guardar: duplicate key value violates unique constraint "x"')).toMatch(
      /^No se pudo guardar: ya existe uno igual/,
    )
    expect(errorLlano('No se pudo leer: canceling statement due to statement timeout')).toMatch(/tardó demasiado/)
  })

  it('lo que ya está escrito para personas no se toca', () => {
    const m = 'La nota de entrega ya fue despachada: movió stock y no se modifica.'
    expect(errorLlano(m)).toBe(m)
    expect(errorLlano('DELIVERY_ALREADY_DISPATCHED')).toBe('DELIVERY_ALREADY_DISPATCHED')
  })

  it('suavizarError cambia el mensaje del mismo error', () => {
    const e = new Error('No se pudo borrar: update or delete violates foreign key constraint')
    suavizarError(e)
    expect(e.message).toBe('No se pudo borrar: está usado en otro documento o registro, así que no se puede.')
  })
})
