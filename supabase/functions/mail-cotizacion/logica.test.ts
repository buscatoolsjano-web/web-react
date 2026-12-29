import { describe, expect, it } from 'vitest'
import {
  LecturaInvalida,
  MAX_RENGLONES,
  deA,
  elegirAdjuntos,
  htmlATexto,
  textoDelHilo,
  validarLectura,
  type MensajeHilo,
} from './logica.ts'

const mensaje = (x: Partial<MensajeHilo>): MensajeHilo => ({
  id: 'm1', fecha: Date.UTC(2026, 11, 28), de: 'Ana <ana@cliente.com>', asunto: 'x', html: null, texto: 'hola', adjuntos: [], ...x,
})
const adjunto = (nombre: string, mime: string, x = {}) => ({ partId: '1', nombre, mime, tamano: 1000, inline: false, ...x })

describe('htmlATexto', () => {
  it('una tabla queda en renglones con las celdas separadas', () => {
    const t = htmlATexto('<style>p{}</style><table><tr><td>PH2</td><td>10</td></tr>\n<tr><td>T25</td><td>5</td></tr></table>')
    expect(t).toContain('PH2 | 10')
    expect(t).toContain('T25 | 5')
    expect(t.split('\n').length).toBeGreaterThan(1)
    expect(t).not.toContain('p{}')
  })
  it('resuelve acentos y símbolos', () => {
    expect(htmlATexto('<p>Cotizaci&oacute;n &#189;&quot; &#xD8;8</p>')).toBe('Cotización ½" Ø8')
  })
})

describe('textoDelHilo', () => {
  it('va en orden, dice cuál es nuestro y se queda con los últimos cuatro', () => {
    const t = textoDelHilo('Pedido', [5, 1, 2, 3, 4].map((n) => mensaje({ id: `m${n}`, fecha: n * 86_400_000, texto: `texto ${n}`, de: n === 4 ? 'Yo <YO@gmail.com>' : 'ana@cliente.com' })), 'yo@gmail.com')
    expect(t).not.toContain('texto 1')
    expect(t.indexOf('texto 2')).toBeLessThan(t.indexOf('texto 5'))
    expect(t.match(/NUESTRO/g)).toHaveLength(1)
  })
  it('sin texto plano usa el HTML', () => {
    expect(textoDelHilo('', [mensaje({ texto: ' ', html: '<b>10 puntas</b>' })], 'yo@gmail.com')).toContain('10 puntas')
  })
})

describe('elegirAdjuntos', () => {
  it('lee PDF e imágenes; de un Excel avisa', () => {
    const r = elegirAdjuntos([mensaje({ adjuntos: [adjunto('lista.pdf', 'application/octet-stream'), adjunto('foto.jpg', 'image/jpeg'), adjunto('lista.xlsx', 'application/vnd.ms-excel')] })], 'yo@gmail.com')
    expect(r.elegidos.map((a) => a.tipo)).toEqual(['pdf', 'imagen'])
    expect(r.avisos.join()).toContain('lista.xlsx')
  })
  it('no lee las imágenes de la firma ni lo que mandamos nosotros', () => {
    const r = elegirAdjuntos([
      mensaje({ adjuntos: [adjunto('logo.png', 'image/png', { inline: true })] }),
      mensaje({ de: 'yo@gmail.com', adjuntos: [adjunto('COTI.pdf', 'application/pdf')] }),
    ], 'yo@gmail.com')
    expect(r).toEqual({ elegidos: [], avisos: [] })
  })
  it('respeta el peso y la cantidad', () => {
    const pdf = adjunto('a.pdf', 'application/pdf')
    const r = elegirAdjuntos([mensaje({ adjuntos: [{ ...pdf, tamano: 9e6 }, pdf, pdf, pdf, pdf] })], 'yo@gmail.com')
    expect(r.elegidos).toHaveLength(3)
    expect(r.avisos).toHaveLength(2)
  })
})

describe('validarLectura', () => {
  const con = (renglones: unknown[], es_pedido = true) => validarLectura(JSON.stringify({ es_pedido, resumen: ' Ana pide  puntas ', referencia: '', renglones }))
  it('sin cantidad pone 1 y lo marca', () => {
    expect(con([{ codigo: null, descripcion: 'Punta PH2', cantidad: null }]).renglones[0]).toEqual({ codigo: null, descripcion: 'Punta PH2', cantidad: 1, sinCantidad: true })
  })
  it('una cantidad negativa no vale, un renglón vacío se saltea', () => {
    const r = con([{ codigo: 'A1', descripcion: '', cantidad: -3 }, { codigo: ' ', descripcion: '', cantidad: 2 }])
    expect(r.renglones).toEqual([{ codigo: 'A1', descripcion: 'A1', cantidad: 1, sinCantidad: true }])
    expect(r.resumen).toBe('Ana pide puntas')
    expect(r.referencia).toBeNull()
  })
  it('si no es un pedido, no hay renglones', () => {
    expect(con([{ codigo: 'A1', descripcion: 'x', cantidad: 1 }], false).renglones).toEqual([])
  })
  it('corta los pedidos enormes y lo dice', () => {
    const r = con(Array.from({ length: 80 }, () => ({ codigo: 'A', descripcion: 'x', cantidad: 1 })))
    expect(r.renglones).toHaveLength(MAX_RENGLONES)
    expect(r.recortado).toBe(true)
  })
  it('lo que no es JSON se rechaza', () => {
    expect(() => validarLectura('no pude')).toThrow(LecturaInvalida)
    expect(() => validarLectura('[]')).toThrow(LecturaInvalida)
  })
})

it('deA conserva el orden y no pasa del tope', async () => {
  let vivos = 0
  let pico = 0
  const r = await deA([3, 1, 2, 4], 2, async (x) => {
    pico = Math.max(pico, ++vivos)
    await new Promise((s) => setTimeout(s, x))
    vivos--
    return x * 10
  })
  expect(r).toEqual([30, 10, 20, 40])
  expect(pico).toBe(2)
})
