import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { enSegundoPlano, META_SEGUNDO_PLANO } from '@/lib/segundoPlano'
import { puedeUsarEmails } from '../lib/permisos'
import { decidirPedido, leerMail, mailsPorLeer, pedidoDelHilo, pedidosPorRevisar } from '../services/pedidos'
import type { HiloIndice } from '../types'

const clave = (companyId: string | null) => ['emails', companyId, 'pedidos'] as const

/** Cada cuánto se mira si entró un mail. */
const CADA = 5 * 60_000
/** Mails por vuelta: uno atrás del otro, nunca a la vez. */
const POR_VUELTA = 3

export function usePedidosPorRevisar() {
  const companyId = useEmpresa().activa?.companyId ?? null
  return useQuery({
    queryKey: [...clave(companyId), 'revisar'],
    queryFn: () => pedidosPorRevisar(companyId!),
    enabled: companyId !== null,
    staleTime: 30_000,
  })
}

export function usePedidoDelHilo(hilo: HiloIndice) {
  const companyId = useEmpresa().activa?.companyId ?? null
  return useQuery({
    queryKey: [...clave(companyId), hilo.accountId, hilo.gmailThreadId],
    queryFn: () => pedidoDelHilo(hilo.accountId, hilo.gmailThreadId),
    enabled: companyId !== null,
    // Mientras se está leyendo, hasta que termine.
    refetchInterval: (q) => (q.state.data?.estado === 'leyendo' ? 4_000 : false),
  })
}

export function useLeerMail(hilo: HiloIndice) {
  const companyId = useEmpresa().activa?.companyId ?? null
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => leerMail(companyId!, hilo.id),
    onSettled: () => qc.invalidateQueries({ queryKey: clave(companyId) }),
  })
}

export function useDecidirPedido() {
  const companyId = useEmpresa().activa?.companyId ?? null
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; accion: 'descartar' | 'recuperar' }) => decidirPedido(v.id, v.accion),
    onSuccess: () => qc.invalidateQueries({ queryKey: clave(companyId) }),
  })
}

/**
 * El lector: mientras el ERP está abierto, mira cada cinco minutos si entró un
 * mail a la casilla PROPIA y se lo da a leer a Claude (2026-12-28).
 *
 * Va montado en el layout. Pregunta un número y nada más; si la persona no
 * tiene casilla propia, pregunta una vez y no vuelve. Con el ERP cerrado no
 * lee: el servicio de correo sólo atiende a la persona con su sesión.
 *
 * Si falla no avisa: es un extra, y el mail está en la bandeja igual.
 */
export function useLectorDePedidos(activo: boolean): void {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  const qc = useQueryClient()
  useQuery({
    queryKey: ['lector-pedidos', companyId],
    queryFn: async () => {
      const pendientes = await enSegundoPlano(() => mailsPorLeer(companyId!))
      for (let i = 0; i < Math.min(pendientes ?? 0, POR_VUELTA); i++) {
        const r = await leerMail(companyId!)
        if (!r.leido) break
        void qc.invalidateQueries({ queryKey: clave(companyId) })
      }
      return pendientes
    },
    meta: META_SEGUNDO_PLANO,
    enabled: activo && companyId !== null && puedeUsarEmails(activa?.rol),
    refetchInterval: (q) => (q.state.status === 'success' && q.state.data === null ? false : CADA),
    // La pestaña del ERP suele quedar atrás mientras se trabaja en otra cosa.
    refetchIntervalInBackground: true,
    staleTime: CADA,
    retry: false,
  })
}
