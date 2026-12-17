import { describe, expect, it } from 'vitest'
import type { Mensaje } from './bucle.ts'
import { herramientaParaClaude, interpretarClaude, mensajesParaClaude } from './claude.ts'

describe('herramientaParaClaude', () => {
  it('pasa parameters a input_schema y deja afuera el type', () => {
    const esquema = { type: 'object', properties: { q: { type: 'string' } }, required: ['q'], additionalProperties: false }
    expect(
      herramientaParaClaude({ type: 'function', name: 'buscar', description: 'Busca', parameters: esquema }),
    ).toEqual({ name: 'buscar', description: 'Busca', input_schema: esquema })
  })
})

describe('mensajesParaClaude', () => {
  it('junta los resultados de una misma vuelta en UN mensaje de usuario', () => {
    const mensajes: Mensaje[] = [
      { rol: 'usuario', texto: '¿precio y stock?' },
      {
        rol: 'agente',
        texto: '',
        llamadas: [
          { id: 't1', nombre: 'precio', argumentos: { sku: 'A' } },
          { id: 't2', nombre: 'stock', argumentos: { sku: 'A' } },
        ],
      },
      { rol: 'herramienta', id: 't1', nombre: 'precio', texto: '100' },
      { rol: 'herramienta', id: 't2', nombre: 'stock', texto: '3' },
    ]
    const salida = mensajesParaClaude(mensajes)
    expect(salida).toHaveLength(3)
    expect(salida[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'tool_use', id: 't1', name: 'precio', input: { sku: 'A' } },
        { type: 'tool_use', id: 't2', name: 'stock', input: { sku: 'A' } },
      ],
    })
    expect(salida[2]).toEqual({
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 't1', content: '100' },
        { type: 'tool_result', tool_use_id: 't2', content: '3' },
      ],
    })
  })

  it('devuelve lo que mandó Claude tal cual, pensamiento incluido', () => {
    const crudo = [
      { type: 'thinking', thinking: '', signature: 'firma' },
      { type: 'tool_use', id: 't1', name: 'precio', input: {} },
    ]
    const salida = mensajesParaClaude([
      { rol: 'usuario', texto: 'hola' },
      { rol: 'agente', texto: '', llamadas: [{ id: 't1', nombre: 'precio', argumentos: {} }], crudo },
      { rol: 'herramienta', id: 't1', nombre: 'precio', texto: 'x' },
    ])
    expect(salida[1]).toEqual({ role: 'assistant', content: crudo })
  })

  it('no manda un mensaje del agente vacío', () => {
    expect(mensajesParaClaude([{ rol: 'usuario', texto: 'a' }, { rol: 'agente', texto: '  ' }])).toEqual([
      { role: 'user', content: 'a' },
    ])
  })
})

describe('interpretarClaude', () => {
  it('saca el texto y las llamadas, y guarda los bloques para la vuelta siguiente', () => {
    const contenido = [
      { type: 'thinking', thinking: '', signature: 's' },
      { type: 'text', text: 'Busco.' },
      { type: 'tool_use', id: 't1', name: 'precio', input: { sku: 'A' } },
    ]
    const r = interpretarClaude(contenido, 'tool_use')
    expect(r.texto).toBe('Busco.')
    expect(r.llamadas).toEqual([{ id: 't1', nombre: 'precio', argumentos: { sku: 'A' } }])
    expect(r.crudo).toEqual(contenido)
  })

  it('tras un cambio de modelo, descarta el pensamiento y las llamadas del intento rechazado', () => {
    const contenido = [
      { type: 'thinking', thinking: '', signature: 'viejo' },
      { type: 'text', text: 'Arranco. ' },
      { type: 'tool_use', id: 'viejo', name: 'precio', input: {} },
      { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } },
      { type: 'text', text: 'Sigo.' },
      { type: 'tool_use', id: 'nuevo', name: 'stock', input: {} },
    ]
    const r = interpretarClaude(contenido, 'tool_use')
    expect(r.llamadas.map((l) => l.id)).toEqual(['nuevo'])
    expect(r.crudo?.map((b) => (b as { type: string }).type)).toEqual(['text', 'fallback', 'text', 'tool_use'])
    expect(r.texto).toBe('Arranco. Sigo.')
  })

  it('con un rechazo no ejecuta nada y explica', () => {
    const r = interpretarClaude([{ type: 'tool_use', id: 't', name: 'x', input: {} }], 'refusal')
    expect(r.llamadas).toEqual([])
    expect(r.texto).toMatch(/No puedo ayudar/)
  })

  it('si se cortó por largo con una llamada pendiente, no la ejecuta', () => {
    const r = interpretarClaude(
      [
        { type: 'text', text: 'Voy' },
        { type: 'tool_use', id: 't', name: 'x', input: { a: 'medio' } },
      ],
      'max_tokens',
    )
    expect(r.llamadas).toEqual([])
    expect(r.texto).toMatch(/^Voy\n\n.*cortada/)
  })

  it('con búsqueda web, la respuesta es lo escrito después del último resultado (2026-12-17)', () => {
    const r = interpretarClaude(
      [
        { type: 'text', text: 'Necesito los enlaces.' },
        { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'x' } },
        { type: 'web_search_tool_result', tool_use_id: 's1', content: [] },
        { type: 'text', text: 'Results are strings; parse.' },
        { type: 'server_tool_use', id: 's2', name: 'web_fetch', input: { url: 'https://a' } },
        { type: 'web_fetch_tool_result', tool_use_id: 's2', content: {} },
        { type: 'text', text: 'Encontré ' },
        { type: 'text', text: 'tres publicaciones.' },
      ],
      'end_turn',
    )
    expect(r.texto).toBe('Encontré tres publicaciones.')
  })

  it('si después de la web no escribió nada, usa todo el texto', () => {
    const r = interpretarClaude(
      [
        { type: 'text', text: 'Lo que vi.' },
        { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} },
        { type: 'web_search_tool_result', tool_use_id: 's1', content: [] },
      ],
      'end_turn',
    )
    expect(r.texto).toBe('Lo que vi.')
  })
})
