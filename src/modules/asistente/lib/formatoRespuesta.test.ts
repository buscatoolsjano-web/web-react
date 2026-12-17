import { describe, expect, it } from 'vitest'
import { pedazos } from './formatoRespuesta'

/** `[texto|NEGRITA]` para poder leer el resultado de un vistazo. */
const leer = (s: string) => pedazos(s).map((p) => (p.negrita ? `[${p.texto}]` : p.texto)).join('')

describe('Las negritas de la respuesta', () => {
  it('resalta lo que va entre asteriscos dobles', () => {
    expect(leer('El mejor fue **Grupo Mirgor S.A.**, con 8 documentos.')).toBe(
      'El mejor fue [Grupo Mirgor S.A.], con 8 documentos.',
    )
  })

  it('resalta varios tramos en la misma línea', () => {
    expect(leer('**BR.PH2** — 10 unidades, **USD 30,68**.')).toBe('[BR.PH2] — 10 unidades, [USD 30,68].')
  })

  it('un texto sin asteriscos vuelve entero y sin resaltar', () => {
    expect(pedazos('Sin nada raro.')).toEqual([{ texto: 'Sin nada raro.', negrita: false }])
  })

  /**
   * Lo importante: un modelo que escribe un `**` de más no puede hacer que
   * media respuesta cambie de aspecto. Sin cerrar, es texto.
   */
  it('los asteriscos sin cerrar quedan como texto', () => {
    expect(leer('Esto **quedó abierto y sigue')).toBe('Esto **quedó abierto y sigue')
  })

  it('cuatro asteriscos seguidos no se comen caracteres', () => {
    expect(leer('antes ****después')).toBe('antes ****después')
  })

  it('el texto vacío no rompe', () => {
    expect(pedazos('')).toEqual([{ texto: '', negrita: false }])
  })
})

describe('Los enlaces de la respuesta (2026-12-17)', () => {
  it('un enlace en markdown se vuelve un enlace con su texto', () => {
    expect(pedazos('Mirá [la publicación](https://articulo.mercadolibre.com.ar/MLA-123) y decime.')).toEqual([
      { texto: 'Mirá ', negrita: false },
      { texto: 'la publicación', negrita: false, enlace: 'https://articulo.mercadolibre.com.ar/MLA-123' },
      { texto: ' y decime.', negrita: false },
    ])
  })

  it('una dirección suelta también, sin llevarse el punto de la oración', () => {
    expect(pedazos('Está en https://www.mercadolibre.com.ar/p/MLA1.')).toEqual([
      { texto: 'Está en ', negrita: false },
      { texto: 'https://www.mercadolibre.com.ar/p/MLA1', negrita: false, enlace: 'https://www.mercadolibre.com.ar/p/MLA1' },
      { texto: '.', negrita: false },
    ])
  })

  it('un enlace dentro de una negrita sigue en negrita', () => {
    expect(pedazos('**[Ver](https://x.com/a)**')).toEqual([{ texto: 'Ver', negrita: true, enlace: 'https://x.com/a' }])
  })

  it('sólo http y https: un javascript: queda como texto', () => {
    const p = pedazos('[clic](javascript:alert(1))')
    expect(p.every((z) => z.enlace === undefined)).toBe(true)
  })
})
