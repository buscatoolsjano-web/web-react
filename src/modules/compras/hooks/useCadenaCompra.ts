import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import {
  cadenaDeCompra,
  deshacerCompra,
  type CadenaCompra,
  type PlanDeshacer,
  type TipoDocumentoCompra,
} from '../services/cadena'

/** La compra a la que pertenece el documento (pedido, notas de entrega, facturas). */
export function useCadenaCompra(tipo: TipoDocumentoCompra, id: string | undefined) {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null

  return useQuery<CadenaCompra>({
    // Bajo ['compras', companyId]: cualquier cambio en Compras la invalida.
    queryKey: ['compras', companyId, 'cadena', tipo, id],
    queryFn: () => cadenaDeCompra(tipo, id!),
    enabled: companyId !== null && !!id,
    staleTime: 0,
  })
}

/** El plan de `deshacer_compra`, simulado (no toca nada). Sólo con el diálogo abierto. */
export function usePlanDeshacer(pedidoId: string, borrar: boolean, activo: boolean) {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null

  return useQuery<PlanDeshacer>({
    queryKey: ['compras', companyId, 'deshacer-plan', pedidoId, borrar],
    queryFn: () => deshacerCompra(pedidoId, { motivo: '', borrar, simular: true }),
    enabled: companyId !== null && activo,
    staleTime: 0,
    gcTime: 0,
  })
}

/** Ejecuta `deshacer_compra`. */
export function useDeshacerCompra(pedidoId: string) {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  const qc = useQueryClient()

  return useMutation<PlanDeshacer, Error, { borrar: boolean; motivo: string }>({
    mutationFn: ({ borrar, motivo }) =>
      deshacerCompra(pedidoId, { motivo, borrar, simular: false }),
    // Toca pedidos, notas de entrega, facturas y stock: se refresca todo Compras.
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['compras', companyId] })
      void qc.invalidateQueries({ queryKey: ['stock'] })
    },
  })
}
