import { useTarifas } from './useDocumentos'

/**
 * En qué moneda están los precios que propone el catálogo.
 *
 * Es la de la tarifa del documento; sin tarifa, la de la lista por defecto de
 * la empresa, que es la primera que devuelve `tarifasDeEmpresa`. `null`
 * mientras no se sabe.
 */
export function useMonedaDeTarifa(listaPrecioId: string | null): string | null {
  const tarifas = useTarifas().data ?? []
  return (listaPrecioId ? tarifas.find((t) => t.id === listaPrecioId) : tarifas[0])?.moneda ?? null
}
