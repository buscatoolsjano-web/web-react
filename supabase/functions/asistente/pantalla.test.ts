import { describe, expect, it } from 'vitest'
import { detalleDe, eventoDelBloqueWeb, paraPantalla } from './pantalla'

describe('detalleDe', () => {
  it('recorta el texto, deja números y sí/no, y cuenta las listas', () => {
    const d = detalleDe({
      texto: 'PH2',
      cuerpo: 'x'.repeat(300),
      limite: 20,
      solo_con_stock: true,
      renglones: [{ sku: 'A' }, { sku: 'B' }],
      raro: { a: 1 },
      vacio: '  ',
    })
    expect(d['texto']).toBe('PH2')
    expect(String(d['cuerpo']).length).toBe(90)
    expect(d['limite']).toBe(20)
    expect(d['solo_con_stock']).toBe(true)
    expect(d['renglones']).toBe(2)
    expect('raro' in d).toBe(false)
    expect('vacio' in d).toBe(false)
  })
})

describe('paraPantalla', () => {
  it('un error se muestra como error y no lleva a ningún lado', () => {
    const p = paraPantalla('ficha_producto', { sku: 'X' }, JSON.stringify({ error: 'No encontré ese SKU.' }))
    expect(p).toEqual({ resumen: 'No encontré ese SKU.', error: true, destino: null })
  })

  it('la ficha de un producto lleva a su ficha', () => {
    const p = paraPantalla('ficha_producto', { sku: 'SP.PH2' }, JSON.stringify({ sku: 'SP.PH2', nombre: 'Punta' }))
    expect(p.destino).toEqual({ tipo: 'producto', sku: 'SP.PH2' })
    expect(p.error).toBe(false)
  })

  it('crear un producto lleva a la ficha del producto creado', () => {
    const p = paraPantalla('crear_producto', { sku: 'ml.123' }, JSON.stringify({ creado: true, sku: 'ML.123' }))
    expect(p.resumen).toBe('Creado ML.123')
    expect(p.destino).toEqual({ tipo: 'producto', sku: 'ML.123' })
  })

  it('una cotización creada lleva a ella por su id', () => {
    const p = paraPantalla(
      'crear_cotizacion',
      {},
      JSON.stringify({ creada: true, id: 'abc-123', numero: 'COTI02870' }),
    )
    expect(p.resumen).toBe('Creado COTI02870')
    expect(p.destino).toEqual({ tipo: 'documento', doc: 'cotizacion', numero: 'COTI02870', id: 'abc-123' })
  })

  it('pasar a pedido lleva al pedido nuevo por su número', () => {
    const p = paraPantalla('convertir_a_pedido', {}, JSON.stringify({ creado: true, pedido: 'PDV01300', cotizacion: 'COTI1' }))
    expect(p.destino).toEqual({ tipo: 'documento', doc: 'pedido', numero: 'PDV01300' })
  })

  it('ver un documento lleva a él según su tipo', () => {
    const p = paraPantalla('ver_documento', {}, JSON.stringify({ tipo: 'remito', numero: 'NE-12', lineas: [] }))
    expect(p.destino).toEqual({ tipo: 'documento', doc: 'remito', numero: 'NE-12' })
    expect(p.resumen).toBe('NE-12')
  })

  it('un tipo desconocido no lleva a ningún lado', () => {
    const p = paraPantalla('ver_documento', {}, JSON.stringify({ tipo: 'otra_cosa', numero: 'X' }))
    expect(p.destino).toBeNull()
  })

  it('una búsqueda cuenta lo que encontró', () => {
    expect(paraPantalla('buscar_productos', {}, JSON.stringify([{}, {}, {}])).resumen).toBe('3 resultados')
    expect(paraPantalla('buscar_cliente', {}, JSON.stringify({ resultados: 1, clientes: [{}] })).resumen).toBe(
      '1 resultado',
    )
    expect(paraPantalla('buscar_emails', {}, JSON.stringify({ correos: [{}, {}] })).resumen).toBe('2 resultados')
    expect(paraPantalla('buscar_productos', {}, JSON.stringify([])).destino).toBeNull()
  })

  it('un texto cortado por largo igual se entiende', () => {
    const p = paraPantalla('buscar_productos', {}, `${JSON.stringify([1, 2])}\n[…cortado: pedí menos filas con «limite»]`)
    expect(p.resumen).toBe('2 resultados')
  })

  it('algo que no es JSON no rompe', () => {
    expect(paraPantalla('x', {}, 'hola')).toEqual({ resumen: '', error: false, destino: null })
  })

  it('un borrador de mail dice que quedó como borrador', () => {
    expect(paraPantalla('enviar_email', {}, JSON.stringify({ borrador_guardado: true, enviado: false })).resumen).toBe(
      'Quedó como borrador',
    )
  })
})

describe('eventoDelBloqueWeb', () => {
  it('una búsqueda web abre un paso con lo que buscó', () => {
    expect(
      eventoDelBloqueWeb({
        type: 'server_tool_use',
        id: 'srvtoolu_1',
        name: 'web_search',
        input: { query: 'llave de torque 1/2 mercado libre' },
      }),
    ).toEqual({
      fase: 'inicio',
      ref: 'srvtoolu_1',
      nombre: 'web_search',
      detalle: { query: 'llave de torque 1/2 mercado libre' },
    })
  })

  it('el resultado cierra el paso con cuántos encontró', () => {
    expect(
      eventoDelBloqueWeb({ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{}, {}, {}, {}, {}] }),
    ).toEqual({ fase: 'fin', ref: 'srvtoolu_1', resumen: '5 resultados', error: false })
    expect(
      eventoDelBloqueWeb({
        type: 'web_fetch_tool_result',
        tool_use_id: 'srvtoolu_2',
        content: { type: 'web_fetch_tool_error', error_code: 'url_not_accessible' },
      }),
    ).toEqual({ fase: 'fin', ref: 'srvtoolu_2', resumen: 'No se pudo', error: true })
  })

  it('lo demás no es un paso', () => {
    expect(eventoDelBloqueWeb({ type: 'text', text: 'hola' })).toBeNull()
    expect(eventoDelBloqueWeb({ type: 'tool_use', id: 'x', name: 'buscar_productos' })).toBeNull()
    expect(eventoDelBloqueWeb(null)).toBeNull()
  })
})

describe('paraPantalla · el borrador de una cotización (2026-12-17)', () => {
  it('muestra el total como plata, no como cantidad de resultados', () => {
    const r = paraPantalla('preparar_cotizacion', {}, JSON.stringify({ total: 87.6, moneda: 'USD', sin_resolver: 0, lineas: [{}] }))
    expect(r.resumen).toBe('Borrador listo · USD 87,60')
  })
  it('si quedan renglones sin resolver, lo dice', () => {
    const r = paraPantalla('preparar_cotizacion', {}, JSON.stringify({ total: 10, sin_resolver: 2 }))
    expect(r.resumen).toBe('2 renglones sin resolver')
  })
  it('un importe con decimales no se cuenta como resultados', () => {
    expect(paraPantalla('otra', {}, JSON.stringify({ total: 87.6 })).resumen).toBe('')
    expect(paraPantalla('otra', {}, JSON.stringify({ total: 12 })).resumen).toBe('12 resultados')
  })
})

describe('paraPantalla · a cargo de quién (info@ en equipo, 2026-12-17)', () => {
  it('dice a quién quedó la conversación', () => {
    expect(paraPantalla('asignar_email', {}, JSON.stringify({ asignado: true, asignado_a: 'Ana Pérez' })).resumen).toBe('A cargo de Ana Pérez')
    expect(paraPantalla('asignar_email', {}, JSON.stringify({ asignado: true, asignado_a: 'vos' })).resumen).toBe('A tu cargo')
    expect(paraPantalla('asignar_email', {}, JSON.stringify({ asignado: false, asignado_a: null })).resumen).toBe('Sin asignar')
  })
})

describe('paraPantalla · chat interno (2026-12-18)', () => {
  it('dice a quién le llegó el mensaje', () => {
    expect(paraPantalla('mandar_chat', {}, JSON.stringify({ enviado: true, a: 'Juan' })).resumen).toBe('Mandado a Juan')
    expect(paraPantalla('mandar_chat', {}, JSON.stringify({ enviado: true, a: 'el grupo Equipo' })).resumen).toBe('Mandado al grupo Equipo')
  })
})
