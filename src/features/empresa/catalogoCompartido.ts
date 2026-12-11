/**
 * Qué empresas leen el catálogo COMPARTIDO de su proveedor (2026-11-30).
 *
 * Un distribuidor (empresa con módulos limitados) no tiene catálogo propio: ve
 * el de Buscatools por `catalogo_compartido_*`, con la misma forma que el
 * nuestro. Desde 2026-12-11 también una empresa COMPLETA (Torquear, GAS) que
 * tiene un `catalog_shares` activo: copiar el catálogo no entra en la base.
 *
 * Para que la pantalla del catálogo, el buscador de líneas y el modal
 * «Añadir productos» sean LOS MISMOS, la decisión se toma abajo de todo, en los
 * servicios, mirando esta lista: las membresías la cargan al leerse
 * (`listarMembresias`), antes de que cualquier pantalla pida productos.
 */
const conCompartido = new Set<string>()

interface EmpresaRegistrable {
  companyId: string
  modulos?: readonly string[] | null
  catalogoCompartido?: boolean
}

/** La empresa no tiene catálogo propio: ve el de su proveedor. */
export function leeCatalogoAjeno(
  m: Omit<EmpresaRegistrable, 'companyId'> | null | undefined,
): boolean {
  return m != null && (m.modulos != null || m.catalogoCompartido === true)
}

export function registrarEmpresas(membresias: readonly EmpresaRegistrable[]): void {
  conCompartido.clear()
  for (const m of membresias) if (leeCatalogoAjeno(m)) conCompartido.add(m.companyId)
}

export function usaCatalogoCompartido(companyId: string | null | undefined): boolean {
  return companyId != null && conCompartido.has(companyId)
}
