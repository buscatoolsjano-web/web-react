import { describe, expect, it } from 'vitest'
import { cadenaVacia, type CadenaDocumento, type EslabonCadena } from './cadena'
import { pasoSiguienteVenta } from './pasoSiguiente'

const e = (numero: string, estado: string): EslabonCadena => ({
  id: `id-${numero}`,
  numero,
  estado,
  cuantos: 1,
})
const c = (parcial: Partial<CadenaDocumento>): CadenaDocumento => ({ ...cadenaVacia(), ...parcial })

describe('pasoSiguienteVenta', () => {
  it('cotización enviada: generar el pedido, acá mismo', () => {
    const p = pasoSiguienteVenta('cotizacion', 'sent', c({ cotizacion: e('COT1', 'sent') }))
    expect(p?.texto).toMatch(/generá el pedido/)
    expect(p?.destino).toBeNull()
  })

  it('pedido en borrador visto desde la cotización: lleva al pedido', () => {
    const p = pasoSiguienteVenta(
      'cotizacion',
      'accepted',
      c({ cotizacion: e('COT1', 'accepted'), pedido: e('PDV1', 'draft') }),
    )
    expect(p?.texto).toMatch(/Confirmá el pedido PDV1/)
    expect(p?.destino).toEqual({ ruta: '/ventas/pedidos/id-PDV1', rotulo: 'Ir al pedido PDV1' })
  })

  it('pedido confirmado sin entrega: generar la nota de entrega', () => {
    const p = pasoSiguienteVenta('pedido', 'confirmed', c({ pedido: e('PDV1', 'confirmed') }))
    expect(p?.texto).toMatch(/generá la nota de entrega/)
    expect(p?.destino).toBeNull()
  })

  it('entrega parcial, parado en el pedido: otra nota de entrega', () => {
    const p = pasoSiguienteVenta(
      'pedido',
      'confirmed',
      c({ pedido: e('PDV1', 'confirmed'), entrega: e('REM1', 'shipped') }),
      { estadoEntrega: 'partially_delivered' },
    )
    expect(p?.texto).toMatch(/Falta entregar parte/)
  })

  it('remito en borrador va antes que facturar', () => {
    const p = pasoSiguienteVenta(
      'pedido',
      'confirmed',
      c({ pedido: e('PDV1', 'confirmed'), entrega: e('REM1', 'draft') }),
    )
    expect(p?.texto).toMatch(/despachá la nota de entrega REM1/)
    expect(p?.destino?.ruta).toBe('/ventas/entregas/id-REM1')
  })

  it('entregado sin factura, desde la entrega: facturar acá', () => {
    const p = pasoSiguienteVenta(
      'entrega',
      'delivered',
      c({ pedido: e('PDV1', 'confirmed'), entrega: e('REM1', 'delivered') }),
    )
    expect(p?.texto).toBe('Facturá el pedido.')
    expect(p?.destino).toBeNull()
  })

  it('factura en borrador: número fiscal; cobrada: venta completa', () => {
    expect(
      pasoSiguienteVenta('factura', 'draft', c({ factura: e('FV1', 'draft') }))?.texto,
    ).toMatch(/número fiscal/)
    const listo = pasoSiguienteVenta(
      'pedido',
      'confirmed',
      c({ pedido: e('PDV1', 'confirmed'), factura: e('FV1', 'paid') }),
    )
    expect(listo?.listo).toBe(true)
  })

  it('sin frase para anulados y rechazados', () => {
    expect(
      pasoSiguienteVenta('pedido', 'cancelled', c({ pedido: e('PDV1', 'cancelled') })),
    ).toBeNull()
    expect(
      pasoSiguienteVenta('cotizacion', 'rejected', c({ cotizacion: e('COT1', 'rejected') })),
    ).toBeNull()
  })

  it('una factura anulada no cuenta: vuelve a pedir facturar', () => {
    const p = pasoSiguienteVenta(
      'entrega',
      'delivered',
      c({
        pedido: e('PDV1', 'confirmed'),
        entrega: e('REM1', 'delivered'),
        factura: e('FV1', 'cancelled'),
      }),
    )
    expect(p?.texto).toBe('Facturá el pedido.')
  })
})
