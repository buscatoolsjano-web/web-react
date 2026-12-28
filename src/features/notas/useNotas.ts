import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { enSegundoPlano, META_SEGUNDO_PLANO } from '@/lib/segundoPlano'
import {
  agregarNota,
  listarNotas,
  marcarMencionesVistas,
  misMenciones,
  personasParaNotas,
  type TipoConNotas,
} from './servicio'

const claveNotas = (tipo: TipoConNotas, documentoId: string | undefined) => ['notas', tipo, documentoId] as const

/**
 * Las notas de un documento. En segundo plano: se piden al abrirlo sólo para
 * el número de la pestaña, y no tienen que demorar las líneas. Con la pestaña
 * abierta (`viva`) son lo que se está mirando: se piden en el acto, y se releen
 * al entrar y cada minuto.
 */
export function useNotas(tipo: TipoConNotas, documentoId: string | undefined, activa: boolean, viva = false) {
  const queryKey = claveNotas(tipo, documentoId)
  const pedir = () => listarNotas(tipo, documentoId!)
  return useQuery({
    queryKey,
    queryFn: viva ? pedir : () => enSegundoPlano(pedir, queryKey),
    ...(viva ? {} : { meta: META_SEGUNDO_PLANO }),
    enabled: activa && documentoId !== undefined,
    staleTime: viva ? 0 : 30_000,
    refetchInterval: viva ? 60_000 : false,
    refetchOnWindowFocus: true,
    retry: false,
  })
}

export function usePersonasParaNotas() {
  const companyId = useEmpresa().activa?.companyId
  return useQuery({
    queryKey: ['notas', 'personas', companyId],
    queryFn: () => personasParaNotas(companyId!),
    enabled: companyId !== undefined,
    staleTime: 10 * 60_000,
  })
}

export function useAgregarNota(tipo: TipoConNotas, documentoId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (n: { texto: string; menciones: string[] }) => agregarNota(tipo, documentoId, n.texto, n.menciones),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: claveNotas(tipo, documentoId) }),
  })
}

/** Leerlas apaga el aviso en la campana y en el Inicio. */
export function useMarcarMencionesVistas(tipo: TipoConNotas, documentoId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => marcarMencionesVistas(tipo, documentoId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: claveNotas(tipo, documentoId) }),
        queryClient.invalidateQueries({ queryKey: ['menciones'] }),
        queryClient.invalidateQueries({ queryKey: ['notificaciones'] }),
      ]),
  })
}

export function useMisMenciones(userId: string | undefined) {
  const companyId = useEmpresa().activa?.companyId
  return useQuery({
    queryKey: ['menciones', companyId, userId],
    queryFn: () => enSegundoPlano(() => misMenciones(companyId!)),
    meta: META_SEGUNDO_PLANO,
    enabled: companyId !== undefined && userId !== undefined,
    staleTime: 60_000,
    retry: false,
  })
}
