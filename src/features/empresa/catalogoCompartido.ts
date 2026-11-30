/**
 * Qué empresas leen el catálogo COMPARTIDO de su proveedor (2026-11-30).
 *
 * Un distribuidor (empresa con módulos limitados) no tiene catálogo propio: ve
 * el de Buscatools por `catalogo_compartido_*`, con la misma forma que el
 * nuestro. Para que la pantalla del catálogo, el buscador de líneas y el modal
 * «Añadir productos» sean LOS MISMOS, la decisión se toma abajo de todo, en los
 * servicios, mirando esta lista: las membresías la cargan al leerse
 * (`listarMembresias`), antes de que cualquier pantalla pida productos.
 */
const distribuidores = new Set<string>()

export function registrarEmpresas(membresias: readonly { companyId: string; modulos?: readonly string[] | null }[]): void {
  distribuidores.clear()
  for (const m of membresias) if (m.modulos != null) distribuidores.add(m.companyId)
}

export function usaCatalogoCompartido(companyId: string | null | undefined): boolean {
  return companyId != null && distribuidores.has(companyId)
}
