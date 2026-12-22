import { describe, expect, it, vi } from 'vitest'
import { FILTROS_FACTURAS_INICIALES, FILTROS_PEDIDOS_INICIALES, FILTROS_RECEPCIONES_INICIALES } from '../types'

/**
 * El buscador de los listados de Compras: número, proveedor, documento,
 * pedido de origen y notas, por la columna calculada `busqueda`.
 */
const ilikes = vi.hoisted(() => [] as { campo: string; patron: string }[])

vi.mock('@/services/supabase/client', () => {
  const cadena: Record<string, unknown> = {}
  const nada = () => cadena
  Object.assign(cadena, {
    select: nada, eq: nada, is: nada, neq: nada, or: nada, gte: nada, lte: nada, not: nada, in: nada, order: nada,
    ilike: (campo: string, patron: string) => {
      ilikes.push({ campo, patron })
      return cadena
    },
    range: () => Promise.resolve({ data: [], count: 0, error: null }),
    then: (r: (v: unknown) => unknown) => r({ data: [], count: 0, error: null }),
  })
  return { supabase: { from: () => cadena, rpc: () => Promise.resolve({ data: [], error: null }) } }
})

const { listarPedidos } = await import('./pedidos')
const { listarRecepciones } = await import('./recepciones')
const { listarFacturas } = await import('./facturas')

describe('listados de Compras con texto', () => {
  it('cada palabra tiene que estar, en pedidos, notas de entrega y facturas', async () => {
    const llamadas = [
      () => listarPedidos('c1', { ...FILTROS_PEDIDOS_INICIALES, q: 'Stanley Ñandú' }),
      () => listarRecepciones('c1', { ...FILTROS_RECEPCIONES_INICIALES, q: 'Stanley Ñandú' }),
      () => listarFacturas('c1', { ...FILTROS_FACTURAS_INICIALES, q: 'Stanley Ñandú' }),
    ]
    for (const llamar of llamadas) {
      ilikes.length = 0
      await llamar().catch(() => {})
      expect(ilikes).toEqual([
        { campo: 'busqueda', patron: '%stanley%' },
        { campo: 'busqueda', patron: '%nandu%' },
      ])
    }
  })

  it('sin texto no filtra', async () => {
    ilikes.length = 0
    await listarPedidos('c1', FILTROS_PEDIDOS_INICIALES).catch(() => {})
    expect(ilikes).toEqual([])
  })
})
