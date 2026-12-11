import { useQuery } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import type { DocumentoImprimible } from '../lib/impresion'
import { fotosDeProductos } from '../services/catalogo'

const SIN_FOTOS: ReadonlyMap<string, string> = new Map()

/** Las fotos de unos productos de la empresa activa, para la hoja impresa (2026-12-11). */
export function useFotosDeProductos(
  productIds: readonly (string | null)[],
  activo = true,
): ReadonlyMap<string, string> {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  const ids = [...new Set(productIds.filter((x): x is string => x !== null && x !== ''))].sort()
  const { data } = useQuery({
    queryKey: ['compras', companyId, 'fotos-impresion', ids],
    queryFn: () => fotosDeProductos(companyId!, ids),
    enabled: activo && companyId !== null && ids.length > 0,
    // Corto a propósito: una foto recién cargada tiene que verse al volver a abrir la hoja.
    staleTime: 30_000,
  })
  return data ?? SIN_FOTOS
}

/** Las fotos de los productos de un documento de Compras. */
export function useFotosDeDocumento(
  doc: DocumentoImprimible,
  activo = true,
): ReadonlyMap<string, string> {
  return useFotosDeProductos(
    doc.lineas.map((l) => l.productoId),
    activo,
  )
}
