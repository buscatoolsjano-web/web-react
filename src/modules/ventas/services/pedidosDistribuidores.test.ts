import { describe, expect, it, vi } from 'vitest'

const filas = [
  { created_at: '2026-12-01T10:00:00Z', sales_orders: { id: 'o1', number: 'PDV-ERP00007', title: 'Pedido de Herramientas del Sur', total: 1210, currency_code: 'USD', commercial_status: 'draft' } },
  { created_at: '2026-11-30T10:00:00Z', sales_orders: { id: 'o2', number: 'PDV-ERP00006', title: 'Pedido de Otro', total: 50, currency_code: 'USD', commercial_status: 'confirmed' } },
  { created_at: '2026-11-29T10:00:00Z', sales_orders: null },
]

const consulta = {
  select: () => consulta,
  eq: () => consulta,
  order: () => consulta,
  limit: () => Promise.resolve({ data: filas, error: null }),
}
vi.mock('@/services/supabase/client', () => ({ supabase: { from: () => consulta } }))

const { pedidosDeDistribuidoresPendientes } = await import('./pedidosDistribuidores')

describe('pedidos de distribuidores pendientes', () => {
  it('sólo los que están en borrador, con el nombre del distribuidor', async () => {
    const r = await pedidosDeDistribuidoresPendientes('buscatools')
    expect(r).toEqual([
      { pedidoId: 'o1', numero: 'PDV-ERP00007', distribuidor: 'Herramientas del Sur', total: 1210, moneda: 'USD', cuando: '2026-12-01T10:00:00Z' },
    ])
  })
})
