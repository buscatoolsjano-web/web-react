import { describe, expect, it } from 'vitest'
import { conQue, destinoDe, frase, lugarDeRuta, unaPorPersona } from './frases'

const base = { actor: 'Ana', veces: 1, detalle: {} }

describe('frase', () => {
  it('crear, borrar y recuperar', () => {
    expect(frase({ ...base, entidad: 'cotizacion', accion: 'creo' })).toBe('creó la cotización')
    expect(frase({ ...base, entidad: 'nota_entrega', accion: 'borro' })).toBe('borró la nota de entrega')
    expect(frase({ ...base, entidad: 'cliente', accion: 'restauro' })).toBe('recuperó el cliente')
  })

  it('un cambio de estado dice de qué a qué, en castellano', () => {
    expect(frase({ ...base, entidad: 'cotizacion', accion: 'cambio_estado', detalle: { de: 'sent', a: 'accepted' } })).toBe(
      'pasó la cotización de enviada a aceptada',
    )
  })

  it('varias ediciones seguidas son UNA fila con la cuenta', () => {
    expect(frase({ ...base, entidad: 'pedido', accion: 'edito', veces: 4 })).toBe('editó el pedido (4 cambios)')
    expect(frase({ ...base, entidad: 'pedido', accion: 'edito' })).toBe('editó el pedido')
  })

  it('una edición masiva de productos dice cuántos', () => {
    expect(frase({ ...base, entidad: 'producto', accion: 'edito', veces: 40, detalle: { cantidad: 34 } })).toBe('editó 34 productos')
  })

  it('el correo: tomar, pasar y liberar', () => {
    expect(frase({ ...base, entidad: 'correo', accion: 'asigno', detalle: { a: 'Ana' } })).toBe('tomó el mail')
    expect(frase({ ...base, entidad: 'correo', accion: 'asigno', detalle: { a: 'Juan' } })).toBe('le pasó el mail a Juan')
    expect(frase({ ...base, entidad: 'correo', accion: 'asigno', detalle: { libero: true } })).toBe('dejó el mail sin asignar')
    expect(frase({ ...base, entidad: 'correo', accion: 'respondio' })).toBe('contestó el mail')
    expect(frase({ ...base, entidad: 'correo', accion: 'cambio_estado', detalle: { a: 'en_proceso' } })).toBe(
      'marcó el mail como en proceso',
    )
  })
})

describe('conQue', () => {
  it('a mano no dice nada; el Asistente y los agentes se nombran', () => {
    expect(conQue('pantalla')).toBeNull()
    expect(conQue('asistente')).toBe('con el Asistente')
    expect(conQue('agente')).toBe('con un agente')
  })
})

describe('destinoDe', () => {
  it('cada documento abre su pantalla', () => {
    expect(destinoDe({ entidad: 'cotizacion', entidadId: 'q1', etiqueta: null, accion: 'creo' })).toBe('/ventas/cotizaciones/q1')
    expect(destinoDe({ entidad: 'factura_proveedor', entidadId: 'f1', etiqueta: null, accion: 'edito' })).toBe('/compras/facturas/f1')
    expect(destinoDe({ entidad: 'correo', entidadId: 'h1', etiqueta: null, accion: 'respondio' })).toBe('/emails/h1')
  })
  it('un producto abre por su SKU, que va al principio de la etiqueta', () => {
    expect(destinoDe({ entidad: 'producto', entidadId: 'p1', etiqueta: 'PRO12737 · Adaptador', accion: 'edito' })).toBe(
      '/catalogo/PRO12737',
    )
  })
  it('lo borrado y lo masivo no llevan a ningún lado', () => {
    expect(destinoDe({ entidad: 'cotizacion', entidadId: 'q1', etiqueta: null, accion: 'borro' })).toBeNull()
    expect(destinoDe({ entidad: 'producto', entidadId: null, etiqueta: null, accion: 'edito' })).toBeNull()
  })
})

describe('lugarDeRuta', () => {
  it('lo de más adentro gana', () => {
    expect(lugarDeRuta('/ventas/cotizaciones/abc')).toBe('en una cotización')
    expect(lugarDeRuta('/ventas/cotizaciones/nueva')).toBe('armando una cotización nueva')
    expect(lugarDeRuta('/ventas/cotizaciones')).toBe('en Cotizaciones')
    expect(lugarDeRuta('/algo-raro')).toBe('en el ERP')
  })
})

describe('unaPorPersona', () => {
  it('con dos pestañas, queda la que se movió último; yo no aparezco', () => {
    const lista = unaPorPersona(
      [
        { userId: 'u2', nombre: 'Juan', ruta: '/clientes', desde: '2026-12-17T10:00:00Z' },
        { userId: 'u2', nombre: 'Juan', ruta: '/ventas/pedidos', desde: '2026-12-17T10:05:00Z' },
        { userId: 'u1', nombre: 'Yo', ruta: '/inicio', desde: '2026-12-17T10:06:00Z' },
        { userId: 'u3', nombre: 'Ana', ruta: '/emails', desde: '2026-12-17T09:00:00Z' },
      ],
      'u1',
    )
    expect(lista.map((p) => `${p.nombre}:${p.ruta}`)).toEqual(['Ana:/emails', 'Juan:/ventas/pedidos'])
  })
})
