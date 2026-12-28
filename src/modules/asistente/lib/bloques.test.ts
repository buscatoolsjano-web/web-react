import { describe, expect, it } from 'vitest'
import { bloques } from './bloques'

describe('Los bloques de la respuesta', () => {
  it('títulos, viñetas y párrafos salen cada uno por su lado', () => {
    expect(bloques('Lo primero: Mirgor.\n\n## **Pedidos** · 52\n- **PDV01408** · 7 días\n- **PDV01407** · 9 días')).toEqual([
      { tipo: 'parrafo', texto: 'Lo primero: Mirgor.' },
      { tipo: 'titulo', texto: 'Pedidos · 52' },
      {
        tipo: 'lista',
        numerada: false,
        desde: 1,
        items: [
          { texto: '**PDV01408** · 7 días', nivel: 0 },
          { texto: '**PDV01407** · 9 días', nivel: 0 },
        ],
      },
    ])
  })

  it('una numerada con renglones vacíos en el medio sigue siendo una sola', () => {
    const [b, ...resto] = bloques('1. Uno\n\n2. Dos\n\n3) Tres')
    expect(resto).toEqual([])
    expect(b).toMatchObject({ tipo: 'lista', numerada: true, desde: 1 })
    expect(b?.tipo === 'lista' && b.items.map((i) => i.texto)).toEqual(['Uno', 'Dos', 'Tres'])
  })

  it('una numerada cortada por un título retoma en su número', () => {
    expect(bloques('## Sigue\n4. Cuatro')[1]).toMatchObject({ numerada: true, desde: 4 })
  })

  it('lo que cuelga de un ítem queda en el segundo nivel, y no corta la numeración', () => {
    const b = bloques('1. Uno\n   - detalle\n2. Dos')
    expect(b).toHaveLength(1)
    expect(b[0]?.tipo === 'lista' && b[0].items.map((i) => i.nivel)).toEqual([0, 1, 0])
  })

  it('los renglones seguidos son un mismo párrafo; el vacío lo corta', () => {
    expect(bloques('a\nb\n\nc')).toEqual([
      { tipo: 'parrafo', texto: 'a\nb' },
      { tipo: 'parrafo', texto: 'c' },
    ])
  })

  it('un importe, un guion en el medio o una negrita al empezar no son listas', () => {
    expect(bloques('1.500,00 es el total').map((b) => b.tipo)).toEqual(['parrafo'])
    expect(bloques('Mirgor - 3 días').map((b) => b.tipo)).toEqual(['parrafo'])
    expect(bloques('**Primero:** contestar').map((b) => b.tipo)).toEqual(['parrafo'])
  })

  it('una raya separadora no se dibuja y el texto vacío no da nada', () => {
    expect(bloques('a\n---\nb').map((b) => b.tipo)).toEqual(['parrafo', 'parrafo'])
    expect(bloques('')).toEqual([])
  })
})
