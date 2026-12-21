import { describe, expect, it, vi } from 'vitest'
import { FILTROS_INICIALES } from '../types'

/**
 * El buscador de los listados (auditoría STEL, punto 5): número, cliente,
 * título y OC, por la columna calculada `busqueda`.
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
  })
  return { supabase: { from: () => cadena } }
})

const { listarDocumentos, palabrasDeBusqueda } = await import('./documentos')

describe('palabrasDeBusqueda', () => {
  it('normaliza como la base: minúsculas, sin tildes, por palabra', () => {
    expect(palabrasDeBusqueda('  Cotización  MABE ')).toEqual(['cotizacion', 'mabe'])
  })

  it('los comodines y separadores de PostgREST no pasan', () => {
    expect(palabrasDeBusqueda('50%_(OC),9501*')).toEqual(['50', 'oc', '9501'])
    expect(palabrasDeBusqueda('   ')).toEqual([])
  })
})

describe('listarDocumentos con texto', () => {
  it('cada palabra tiene que estar, en cotizaciones, pedidos y notas de entrega', async () => {
    for (const tipo of ['cotizacion', 'pedido', 'entrega'] as const) {
      ilikes.length = 0
      await listarDocumentos(tipo, 'c1', { ...FILTROS_INICIALES, q: 'Mabe puntas' })
      expect(ilikes).toEqual([
        { campo: 'busqueda', patron: '%mabe%' },
        { campo: 'busqueda', patron: '%puntas%' },
      ])
    }
  })

  it('sin texto no filtra', async () => {
    ilikes.length = 0
    await listarDocumentos('cotizacion', 'c1', FILTROS_INICIALES)
    expect(ilikes).toEqual([])
  })
})
