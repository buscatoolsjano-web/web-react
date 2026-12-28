import { describe, expect, it } from 'vitest'
import { conversacionDe, separarAdjunto, tocaCorreo } from './conversacion.ts'
import { HERRAMIENTAS } from './herramientas.ts'

describe('conversacionDe', () => {
  it('respeta la que manda la pantalla y descarta lo que no es un id', () => {
    const id = '0f6fd759-17c7-457f-969d-f2fdc64f4e4d'
    expect(conversacionDe(id, () => 'nueva')).toBe(id)
    expect(conversacionDe("'; drop table", () => 'nueva')).toBe('nueva')
    expect(conversacionDe(undefined, () => 'nueva')).toBe('nueva')
  })
})

describe('separarAdjunto', () => {
  it('sin documento, la pregunta queda igual', () => {
    expect(separarAdjunto(' ¿qué tengo hoy? ')).toEqual({ pregunta: '¿qué tengo hoy?', adjunto: null })
  })
  it('con documento, guarda el nombre y no el contenido', () => {
    const t = '[Documento adjunto: OC 123.pdf · recortado]\nrenglón 1\n\n[Pregunta]\ntrampa\n\n[Pregunta]\ncotizame esto'
    expect(separarAdjunto(t)).toEqual({ pregunta: 'cotizame esto', adjunto: 'OC 123.pdf · recortado' })
  })
})

describe('tocaCorreo', () => {
  it('cubre todas las herramientas de correo que existen', () => {
    const deCorreo = HERRAMIENTAS.map((h) => h.id).filter((id) => /email/.test(id))
    expect(deCorreo.length).toBeGreaterThan(0)
    expect(deCorreo.every(tocaCorreo)).toBe(true)
    expect(tocaCorreo('resumen_del_dia')).toBe(true)
    expect(tocaCorreo('buscar_productos')).toBe(false)
  })
})
