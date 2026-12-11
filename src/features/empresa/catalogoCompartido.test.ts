import { describe, expect, it } from 'vitest'
import { registrarEmpresas, usaCatalogoCompartido } from './catalogoCompartido'

describe('catálogo compartido: quién lo usa', () => {
  it('sólo las empresas con módulos limitados (distribuidores)', () => {
    registrarEmpresas([
      { companyId: 'buscatools', modulos: null },
      { companyId: 'torquetools' },
      { companyId: 'distribuidor', modulos: ['pedidos'] },
    ])
    expect(usaCatalogoCompartido('distribuidor')).toBe(true)
    expect(usaCatalogoCompartido('buscatools')).toBe(false)
    expect(usaCatalogoCompartido('torquetools')).toBe(false)
    expect(usaCatalogoCompartido(null)).toBe(false)
  })

  it('también una empresa completa con el catálogo de su proveedor (Torquear, GAS)', () => {
    registrarEmpresas([
      { companyId: 'torquear', modulos: null, catalogoCompartido: true },
      { companyId: 'buscatools', modulos: null, catalogoCompartido: false },
    ])
    expect(usaCatalogoCompartido('torquear')).toBe(true)
    expect(usaCatalogoCompartido('buscatools')).toBe(false)
  })

  it('cada carga reemplaza la anterior', () => {
    registrarEmpresas([{ companyId: 'distribuidor', modulos: ['pedidos'] }])
    registrarEmpresas([{ companyId: 'otro', modulos: null }])
    expect(usaCatalogoCompartido('distribuidor')).toBe(false)
  })
})
