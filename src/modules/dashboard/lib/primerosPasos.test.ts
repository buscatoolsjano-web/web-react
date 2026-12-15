import { describe, expect, it } from 'vitest'
import { primerosPasos, type EstadoEmpresa } from './primerosPasos'

const NADA: EstadoEmpresa = {
  datosCompletos: false,
  hayProductos: false,
  hayClientes: false,
  hayCotizaciones: false,
  hayProveedores: false,
  hayEquipo: false,
}

describe('primerosPasos', () => {
  it('arranca por los datos de la empresa', () => {
    const p = primerosPasos(NADA, { conCompras: true })
    expect(p[0]?.clave).toBe('datosCompletos')
    expect(p.every((x) => !x.hecho)).toBe(true)
  })

  it('se tacha con lo que ya hay', () => {
    const p = primerosPasos({ ...NADA, hayClientes: true }, { conCompras: true })
    expect(p.find((x) => x.clave === 'hayClientes')?.hecho).toBe(true)
  })

  it('sin Compras no pide proveedores', () => {
    const p = primerosPasos(NADA, { conCompras: false })
    expect(p.some((x) => x.clave === 'hayProveedores')).toBe(false)
  })
})
