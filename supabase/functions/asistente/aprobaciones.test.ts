import { describe, expect, it } from 'vitest'
import { HERRAMIENTAS } from './herramientas'
import {
  errorDelResultado,
  necesitaAprobacion,
  respuestaPendiente,
  resumenDelPedido,
  SENSIBLES,
} from './aprobaciones'

describe('qué frena para aprobación', () => {
  it('una sensible desde un agente externo de alguien que no es admin, frena', () => {
    for (const origen of ['api', 'mcp', 'asistente'] as const) {
      for (const rol of ['employee', 'seller', 'technician', null]) {
        expect(necesitaAprobacion({ herramienta: 'enviar_documento', origen, rol })).toBe(true)
      }
    }
  })

  it('el administrador no frena: sería pedirse permiso a sí mismo', () => {
    expect(necesitaAprobacion({ herramienta: 'enviar_documento', origen: 'mcp', rol: 'admin' })).toBe(false)
  })

  it('el Asistente de adentro del ERP frena igual; la ejecución de una aprobación no', () => {
    expect(necesitaAprobacion({ herramienta: 'enviar_email', origen: 'asistente', rol: 'seller' })).toBe(true)
    expect(necesitaAprobacion({ herramienta: 'enviar_email', origen: 'asistente', rol: 'admin' })).toBe(false)
    expect(necesitaAprobacion({ herramienta: 'enviar_documento', origen: 'aprobacion', rol: 'seller' })).toBe(false)
  })

  it('un mail que queda como borrador en Gmail no frena; el mismo mail mandado sí', () => {
    for (const herramienta of ['enviar_email', 'responder_email']) {
      expect(necesitaAprobacion({ herramienta, origen: 'asistente', rol: 'seller', argumentos: { borrador: true } }), herramienta).toBe(false)
      expect(necesitaAprobacion({ herramienta, origen: 'asistente', rol: 'seller', argumentos: { borrador: false } }), herramienta).toBe(true)
      expect(necesitaAprobacion({ herramienta, origen: 'asistente', rol: 'seller' }), herramienta).toBe(true)
    }
    // enviar_documento no tiene borrador: aunque lo pidan, frena.
    expect(necesitaAprobacion({ herramienta: 'enviar_documento', origen: 'asistente', rol: 'seller', argumentos: { borrador: true } })).toBe(true)
  })

  it('los borradores y las lecturas no frenan', () => {
    for (const h of ['crear_cotizacion', 'editar_cotizacion', 'crear_pedido_compra', 'buscar_productos', 'mis_aprobaciones']) {
      expect(necesitaAprobacion({ herramienta: h, origen: 'mcp', rol: 'seller' }), h).toBe(false)
    }
  })

  it('cada sensible existe en el catálogo: un nombre mal escrito dejaría pasar la herramienta real', () => {
    const ids = new Set(HERRAMIENTAS.map((h) => h.id))
    for (const id of Object.keys(SENSIBLES)) expect(ids.has(id), id).toBe(true)
  })

  it('un nombre heredado de Object no cuenta como sensible', () => {
    expect(necesitaAprobacion({ herramienta: 'toString', origen: 'mcp', rol: 'seller' })).toBe(false)
  })
})

describe('lo que ve el administrador y lo que recibe el agente', () => {
  it('el resumen dice qué y con qué, en una línea', () => {
    expect(resumenDelPedido('enviar_documento', { numero: 'COT00123', para: 'x@y.com' })).toBe(
      'Enviar un documento por mail — numero: COT00123 · para: x@y.com',
    )
    expect(resumenDelPedido('ajustar_stock', { lineas: [1, 2, 3] })).toBe('Ajustar stock — lineas: 3 renglones')
    expect(resumenDelPedido('crear_factura', {})).toBe('Crear una factura de venta')
  })

  it('el agente recibe que NO se hizo y el número', () => {
    const r = JSON.parse(respuestaPendiente(42)) as Record<string, unknown>
    expect(r['pendiente_de_aprobacion']).toBe(true)
    expect(r['numero']).toBe(42)
    expect(String(r['mensaje'])).toContain('TODAVÍA NO SE HIZO')
  })

  it('reconoce el error del ejecutor y nada más', () => {
    expect(errorDelResultado('{"error":"No existe"}')).toBe('No existe')
    expect(errorDelResultado('[{"error":"es un dato"}]')).toBeNull()
    expect(errorDelResultado('{"ok":true}')).toBeNull()
    expect(errorDelResultado('texto suelto')).toBeNull()
  })
})
