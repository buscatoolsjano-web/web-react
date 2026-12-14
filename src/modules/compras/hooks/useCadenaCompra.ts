import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import {
  cadenaDeCompra,
  deshacerCompra,
  facturaABorrador,
  facturarPedido,
  pedidoABorrador,
  recibirTodo,
  type CadenaCompra,
  type OpcionesRecibirTodo,
  type PlanDeshacer,
  type ResultadoFacturarPedido,
  type ResultadoRecibirTodo,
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

/** Las acciones de un clic de la compra (etapas 3 y 4, 2026-12-14). */
export function useAccionesCompra() {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  const qc = useQueryClient()
  // Tocan pedido, notas de entrega, facturas y stock: se refresca todo Compras.
  const refrescar = () => {
    void qc.invalidateQueries({ queryKey: ['compras', companyId] })
    void qc.invalidateQueries({ queryKey: ['stock'] })
  }

  return {
    recibirTodo: useMutation<
      ResultadoRecibirTodo,
      Error,
      { pedidoId: string } & OpcionesRecibirTodo
    >({
      mutationFn: ({ pedidoId, ...o }) => recibirTodo(pedidoId, o),
      onSuccess: refrescar,
    }),
    facturarPedido: useMutation<ResultadoFacturarPedido, Error, string>({
      mutationFn: (pedidoId) => facturarPedido(pedidoId),
      onSuccess: refrescar,
    }),
    pedidoABorrador: useMutation<boolean, Error, string>({
      mutationFn: (id) => pedidoABorrador(companyId!, id),
      onSuccess: refrescar,
    }),
    facturaABorrador: useMutation<boolean, Error, string>({
      mutationFn: (id) => facturaABorrador(companyId!, id),
      onSuccess: refrescar,
    }),
  }
}
