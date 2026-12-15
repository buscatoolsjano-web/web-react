import { describe, expect, it } from 'vitest'
import { MANUAL, manualComoTexto, manualDe } from './manual'

describe('manual', () => {
  it('una ruta fija le gana a una con parámetro', () => {
    expect(manualDe('/ventas/pedidos/nuevo')?.titulo).toBe('Nuevo pedido')
    expect(manualDe('/ventas/pedidos/4b60c0de')?.titulo).toBe('Pedido')
    expect(manualDe('/compras/recepciones/nueva')?.titulo).toBe('Recibir mercadería')
    expect(manualDe('/clientes/revisar')).toBeNull()
    expect(manualDe('/clientes/4b60c0de')?.titulo).toBe('Ficha del cliente')
  })

  it('tolera la barra final y no inventa pantallas', () => {
    expect(manualDe('/clientes/')?.titulo).toBe('Clientes')
    expect(manualDe('/no-existe')).toBeNull()
  })

  it('cada pantalla está una sola vez y con contenido', () => {
    const rutas = MANUAL.map((p) => p.ruta)
    expect(new Set(rutas).size).toBe(rutas.length)
    for (const p of MANUAL) {
      expect(p.queEs.length).toBeGreaterThan(10)
      expect(p.pasos.length).toBeGreaterThan(0)
    }
  })

  it('los «ver también» llevan a pantallas que el manual conoce', () => {
    for (const p of MANUAL) for (const v of p.ver ?? []) expect(manualDe(v.ruta), v.ruta).not.toBeNull()
  })

  it('el texto para el Asistente trae cada pantalla', () => {
    const t = manualComoTexto()
    for (const p of MANUAL) expect(t).toContain(`## ${p.titulo} (${p.ruta})`)
  })
})
