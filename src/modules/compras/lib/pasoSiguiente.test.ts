import { describe, expect, it } from 'vitest'
import { pasoSiguiente } from './pasoSiguiente'
import type { CadenaCompra } from '../services/cadena'

const cadena = (c: Partial<CadenaCompra> = {}): CadenaCompra => ({
  pedido: {
    id: 'p1',
    numero: 'PC00001',
    estado: 'confirmed',
    recepcion: 'pending',
    proveedorId: 's1',
  },
  recepciones: [],
  facturas: [],
  porFacturar: 0,
  ...c,
})

describe('pasoSiguiente', () => {
  it('pedido en borrador: confirmar', () => {
    const c = cadena()
    c.pedido!.estado = 'draft'
    expect(pasoSiguiente(c).tipo).toBe('confirmar')
  })

  it('confirmado sin nada recibido: recibir', () => {
    const p = pasoSiguiente(cadena())
    expect(p.tipo).toBe('recibir')
    expect(p.destino).toBe('/compras/recepciones/nueva?pedido=p1')
  })

  it('una nota de entrega en borrador va antes que todo', () => {
    const p = pasoSiguiente(
      cadena({
        recepciones: [{ id: 'r1', numero: 'NTEP00001', estado: 'draft' }],
        facturas: [{ id: 'f1', numero: 'FP00001', estado: 'draft' }],
      }),
    )
    expect(p.tipo).toBe('confirmar_recepcion')
    expect(p.destino).toBe('/compras/recepciones/r1')
  })

  it('una factura en borrador: registrarla', () => {
    const p = pasoSiguiente(
      cadena({ facturas: [{ id: 'f1', numero: 'FP00001', estado: 'draft' }] }),
    )
    expect(p.tipo).toBe('registrar')
  })

  it('recibido sin facturar: facturar sólo las notas confirmadas de esta compra', () => {
    const p = pasoSiguiente(
      cadena({
        recepciones: [
          { id: 'r1', numero: 'NTEP00001', estado: 'confirmed' },
          { id: 'r2', numero: 'NTEP00002', estado: 'cancelled' },
        ],
        porFacturar: 3,
      }),
    )
    expect(p.tipo).toBe('facturar')
    expect(p.destino).toBe('/compras/facturas/nueva?proveedor=s1&recepciones=r1')
  })

  it('recibido y facturado: listo', () => {
    const c = cadena({ facturas: [{ id: 'f1', numero: 'FP00001', estado: 'registered' }] })
    c.pedido!.recepcion = 'received'
    expect(pasoSiguiente(c).tipo).toBe('listo')
  })

  it('cancelado: no hay paso', () => {
    const c = cadena()
    c.pedido!.estado = 'cancelled'
    const p = pasoSiguiente(c)
    expect(p.tipo).toBe('cancelado')
    expect(p.boton).toBeNull()
  })
})
