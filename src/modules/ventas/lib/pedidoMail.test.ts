import { describe, expect, it, vi } from 'vitest'
import type { UltimoPrecio } from '@/modules/clientes/types'
import type { PedidoMail, RenglonPedido } from '@/modules/emails/services/pedidos'
import type { ProductoParaLinea } from '../services/productosParaLinea'

vi.mock('@/services/supabase/client', () => ({ supabase: {} }))
const { lineasDelPedido } = await import('./pedidoMail')

const renglon = (x: Partial<RenglonPedido>): RenglonPedido => ({
  codigo: null, descripcion: 'Punta PH2', cantidad: 10, sinCantidad: false, productId: 'p1', sku: 'A1', nombre: 'Punta', opciones: [], ...x,
})
const pedido = (renglones: RenglonPedido[], avisos: string[] = []): PedidoMail => ({
  id: 'x', hiloId: 'h', estado: 'listo', resumen: 'Ana pide puntas', referencia: 'RFQ 7', renglones, avisos, cotizacionId: null, error: null,
})
const producto: ProductoParaLinea = {
  id: 'p1', sku: 'A1', nombre: 'Punta', marca: null, precio: 5, monedaPrecio: 'USD', tarifaId: 't', tarifaNombre: 'Base',
}
const historico = { productId: 'p1', moneda: 'USD', ultimoPrecio: 4 } as UltimoPrecio

describe('lineasDelPedido', () => {
  it('usa la tarifa, y si le vendimos antes, el último precio', () => {
    expect(lineasDelPedido(pedido([renglon({})]), [producto], new Map(), 'USD').lineas[0]).toMatchObject({ productId: 'p1', cantidad: 10, precioUnitario: 5 })
    expect(lineasDelPedido(pedido([renglon({})]), [producto], new Map([['p1', historico]]), 'USD').lineas[0]?.precioUnitario).toBe(4)
  })

  it('un precio en dólares no entra en una cotización en pesos', () => {
    const r = lineasDelPedido(pedido([renglon({})]), [producto], new Map(), 'ARS')
    expect(r.lineas[0]?.precioUnitario).toBe(0)
    expect(r.avisos.join(' ')).toContain('no tiene precio')
  })

  it('lo que no se reconoció queda como línea libre, con lo que escribieron', () => {
    const r = lineasDelPedido(pedido([renglon({ productId: null, sku: null, nombre: null, codigo: 'ZZ9', sinCantidad: true, cantidad: 1 })]), [], new Map(), 'USD')
    expect(r.lineas[0]).toMatchObject({ productId: null, sku: 'ZZ9', nombre: 'Punta PH2', precioUnitario: 0 })
    expect(r.paraRevisar).toBe(true)
    expect(r.avisos.join(' ')).toMatch(/no se reconoció.*sin cantidad/)
  })

  it('avisa lo que la IA no pudo leer', () => {
    const r = lineasDelPedido(pedido([renglon({})], ['No leí «lista.xlsx»: sólo leo PDF e imágenes.']), [producto], new Map(), 'USD')
    expect(r.paraRevisar).toBe(true)
    expect(r.avisos.join(' ')).toContain('lista.xlsx')
    expect(r.notas).toContain('RFQ 7')
  })
})
