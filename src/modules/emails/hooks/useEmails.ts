import { useCallback, useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { escribirFiltros, hayFiltrosActivos, leerFiltros } from '../lib/filtros'
import { guardarCuenta, leerCuentaGuardada } from '../lib/cuentas'
import { ErrorContenido } from '../lib/errores'
import {
  asignar,
  buscarClientes,
  cambiarEstado,
  borrarEtiqueta,
  clienteVinculado,
  eliminarHilo,
  emailsDelCliente,
  etiquetarHilo,
  guardarEtiqueta,
  listarBandeja,
  listarEtiquetas,
  listarCuentas,
  marcarLeido,
  obtenerEstado,
  obtenerHilo,
  sugerenciasCliente,
  usuariosAsignables,
  vincularCliente,
} from '../services/bandeja'
import { traerHilo } from '../services/contenido'
import { desconectarCasilla } from '../services/conexion'
import { FILTROS_INICIALES } from '../types'
import type {
  ClaseSugerencia,
  ColorEtiqueta,
  EstadoTrabajo,
  EtiquetaEmail,
  FilaBandeja,
  FiltrosEmails,
  HiloIndice,
  PaginaBandeja,
} from '../types'
import { enTandas } from '../lib/seleccion'

/**
 * `companyId` va primero en cada clave, como en el resto de los módulos: dos
 * empresas nunca comparten caché, y cambiar de empresa no deja filas de la
 * otra en pantalla.
 */
export const claves = {
  todo: (companyId: string | null) => ['emails', companyId] as const,
  bandeja: (companyId: string | null) => ['emails', companyId, 'bandeja'] as const,
  cuentas: (companyId: string | null) => ['emails', companyId, 'cuentas'] as const,
  hilo: (companyId: string | null, id: string | undefined) => ['emails', companyId, 'hilo', id] as const,
  estado: (companyId: string | null, accountId: string | undefined, thread: string | undefined) =>
    ['emails', companyId, 'estado', accountId, thread] as const,
  asignables: (companyId: string | null) => ['emails', companyId, 'asignables'] as const,
  sugerencias: (companyId: string | null, accountId: string | undefined, thread: string | undefined) =>
    ['emails', companyId, 'sugerencias', accountId, thread] as const,
  cliente: (companyId: string | null, clienteId: string | null) =>
    ['emails', companyId, 'cliente', clienteId] as const,
  etiquetas: (companyId: string | null) => ['emails', companyId, 'etiquetas'] as const,
  contenido: (accountId: string | undefined, thread: string | undefined) =>
    ['emails-contenido', accountId, thread] as const,
}

function useCompany(): string | null {
  return useEmpresa().activa?.companyId ?? null
}

export function useFiltrosEmails() {
  const [params, setParams] = useSearchParams()
  const companyId = useCompany()
  // La casilla («Todas · info@ · Mi Gmail») se recuerda: si la URL no dice
  // cuál, es la última que elegiste en esta empresa.
  const leer = useCallback(
    (p: URLSearchParams) => {
      const f = leerFiltros(p)
      return p.has('cuenta') ? f : { ...f, cuenta: leerCuentaGuardada(companyId) }
    },
    [companyId],
  )
  const filtros = useMemo(() => leer(params), [leer, params])

  const aplicar = useCallback(
    (cambios: Partial<FiltrosEmails>) => {
      if (cambios.cuenta !== undefined) guardarCuenta(companyId, cambios.cuenta)
      const siguiente = { ...leer(params), ...cambios }
      // Filtrar desde la página 9 dejaría la lista vacía sin explicación.
      if (cambios.pagina === undefined) siguiente.pagina = 1
      const p = escribirFiltros(siguiente)
      // «Todas» va dicho en la URL. Sin esto, entrando con una casilla recordada
      // la URL quedaba igual (vacía), nada se volvía a leer y el clic no hacía nada.
      if (cambios.cuenta === null || (!siguiente.cuenta && params.get('cuenta') === 'todas')) p.set('cuenta', 'todas')
      setParams(p, { replace: true })
    },
    [companyId, leer, params, setParams],
  )
  // «Limpiar filtros» no te muda de carpeta ni de casilla: seguís donde
  // estabas, sin recortes.
  const limpiar = useCallback(() => {
    const p = new URLSearchParams()
    const { carpeta, cuenta } = leer(params)
    if (carpeta !== FILTROS_INICIALES.carpeta) p.set('carpeta', carpeta)
    if (cuenta) p.set('cuenta', cuenta)
    setParams(p, { replace: true })
  }, [leer, params, setParams])

  return { filtros, aplicar, limpiar, hayFiltros: hayFiltrosActivos(filtros) }
}

/** `activo: false` la deja esperando: el panel la pide después de lo principal. */
export function useCuentas(activo = true) {
  const companyId = useCompany()
  return useQuery({
    queryKey: claves.cuentas(companyId),
    queryFn: () => listarCuentas(companyId!),
    enabled: activo && companyId !== null,
    staleTime: 60_000,
  })
}

/**
 * Desconectar la casilla (cerrar la sesión del correo).
 *
 * Revoca la credencial y marca la cuenta inactiva (`email_desvincular_oauth`,
 * sólo admin). Al terminar, la empresa queda sin cuentas: la bandeja vuelve al
 * estado vacío con «Conectar casilla», así se puede enganchar otra.
 */
export function useDesconectarCasilla() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (accountId: string) => desconectarCasilla(accountId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: claves.cuentas(companyId) })
      void qc.invalidateQueries({ queryKey: claves.bandeja(companyId) })
      qc.removeQueries({ queryKey: claves.bandeja(companyId), type: 'inactive' })
    },
  })
}

export function useBandeja(filtros: FiltrosEmails, activo = true) {
  const companyId = useCompany()
  return useQuery<PaginaBandeja>({
    queryKey: [...claves.bandeja(companyId), filtros],
    queryFn: () => listarBandeja(companyId!, filtros),
    enabled: activo && companyId !== null,
    placeholderData: (previa, consultaPrevia) =>
      consultaPrevia?.queryKey[1] === companyId ? previa : undefined,
    // Realtime mantiene la lista al día: no hace falta volver a pedirla sola.
    staleTime: 5 * 60_000,
  })
}

/**
 * Precarga las otras pestañas de casilla («Todas · info@ · Mi Gmail») con la
 * misma carpeta y la primera página, así el cambio es instantáneo: la lista ya
 * está en la caché cuando se toca la pestaña. Corre después de la principal.
 */
export function usePrecargarCasillas(filtros: FiltrosEmails, cuentas: readonly string[], activo: boolean) {
  const companyId = useCompany()
  const qc = useQueryClient()
  const lista = cuentas.join(',')
  useEffect(() => {
    if (!activo || !companyId || !lista) return
    const opciones: Array<string | null> = [null, ...lista.split(',')]
    for (const cuenta of opciones) {
      if (cuenta === filtros.cuenta) continue
      const otra = { ...filtros, cuenta, pagina: 1 }
      void qc.prefetchQuery({
        queryKey: [...claves.bandeja(companyId), otra],
        queryFn: () => listarBandeja(companyId, otra),
        staleTime: 5 * 60_000,
      })
    }
  }, [activo, companyId, filtros, lista, qc])
}

export function useHiloIndice(id: string | undefined) {
  const companyId = useCompany()
  return useQuery<HiloIndice | null>({
    queryKey: claves.hilo(companyId, id),
    queryFn: () => obtenerHilo(companyId!, id!),
    enabled: companyId !== null && !!id,
    staleTime: 60_000,
  })
}

export function useEstadoHilo(hilo: HiloIndice | null | undefined) {
  const companyId = useCompany()
  return useQuery({
    queryKey: claves.estado(companyId, hilo?.accountId, hilo?.gmailThreadId),
    queryFn: () => obtenerEstado(hilo!.accountId, hilo!.gmailThreadId),
    enabled: !!hilo,
    staleTime: 60_000,
  })
}

export function useAsignables() {
  const companyId = useCompany()
  return useQuery({
    queryKey: claves.asignables(companyId),
    queryFn: () => usuariosAsignables(companyId!),
    enabled: companyId !== null,
    staleTime: 5 * 60_000,
  })
}

export function useSugerencias(hilo: HiloIndice | null | undefined, activo: boolean) {
  const companyId = useCompany()
  return useQuery({
    queryKey: claves.sugerencias(companyId, hilo?.accountId, hilo?.gmailThreadId),
    queryFn: () => sugerenciasCliente(hilo!.accountId, hilo!.gmailThreadId),
    enabled: !!hilo && activo,
    staleTime: 5 * 60_000,
  })
}

export function useClienteVinculado(clienteId: string | null) {
  const companyId = useCompany()
  return useQuery({
    queryKey: claves.cliente(companyId, clienteId),
    queryFn: () => clienteVinculado(companyId!, clienteId!),
    enabled: companyId !== null && !!clienteId,
    staleTime: 60_000,
  })
}

export function useBuscarClientes(texto: string) {
  const companyId = useCompany()
  return useQuery({
    queryKey: ['emails', companyId, 'buscar-cliente', texto.trim()],
    queryFn: () => buscarClientes(companyId!, texto),
    enabled: companyId !== null && texto.trim().length >= 2,
    staleTime: 30_000,
  })
}

/**
 * El contenido, desde Gmail vía Cloud Run.
 *
 * `gcTime: 0`: al salir del hilo, el cuerpo se descarta de la memoria. Sin
 * reintentos automáticos: un 429 reintentado en loop es exactamente lo que no
 * hay que hacerle a la cuota. La persona tiene un botón.
 */
export function useContenidoHilo(hilo: HiloIndice | null | undefined) {
  return useQuery({
    queryKey: claves.contenido(hilo?.accountId, hilo?.gmailThreadId),
    queryFn: ({ signal }) => traerHilo(hilo!.accountId, hilo!.gmailThreadId, signal),
    enabled: !!hilo,
    retry: (intentos, error) => intentos < 1 && error instanceof ErrorContenido && error.codigo === 'sin_red',
    staleTime: Infinity,
    gcTime: 0,
  })
}

/**
 * Adelantar un hilo antes del clic (2026-12).
 *
 * Abrir un mail eran dos viajes en fila: buscar el hilo en la base para saber
 * su casilla y su id de Gmail, y recién después pedirle el contenido a Gmail
 * (~1,8 s). Unos 3 s en total. La fila de la bandeja ya trae los datos del
 * primer viaje, así que se ponen en la caché; y el contenido se empieza a
 * pedir cuando el mouse se apoya en la fila, el foco llega o el dedo toca.
 *
 * Adelantar sólo LEE: no lo marca como leído —eso pasa al abrirlo— ni toca
 * Gmail. El contenido adelantado se guarda un minuto (el del hilo abierto,
 * `gcTime: 0`, se descarta al salir): si nunca se abre, se va solo.
 */
export function usePrecargarHilo() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useCallback(
    (f: FilaBandeja) => {
      const clave = claves.hilo(companyId, f.id)
      if (qc.getQueryData(clave) === undefined) {
        qc.setQueryData<HiloIndice>(clave, {
          id: f.id,
          accountId: f.accountId,
          gmailThreadId: f.gmailThreadId,
          asunto: f.asunto,
          participantes: f.participantes,
          ultimoMensajeEn: f.ultimoMensajeEn,
          cantidadMensajes: f.cantidadMensajes,
          tieneAdjuntos: f.tieneAdjuntos,
        })
      }
      void qc.prefetchQuery({
        queryKey: claves.contenido(f.accountId, f.gmailThreadId),
        queryFn: ({ signal }) => traerHilo(f.accountId, f.gmailThreadId, signal),
        staleTime: Infinity,
        gcTime: 60_000,
        retry: false,
      })
    },
    [companyId, qc],
  )
}

// ── Mutaciones ────────────────────────────────────────────────────────────

/** Parchea la fila en todas las páginas cacheadas de la bandeja. */
export function parchearFilas(
  qc: ReturnType<typeof useQueryClient>,
  companyId: string | null,
  coincide: (f: FilaBandeja) => boolean,
  cambio: Partial<FilaBandeja>,
): void {
  qc.setQueriesData<PaginaBandeja>({ queryKey: claves.bandeja(companyId) }, (pagina) => {
    if (!pagina) return pagina
    let tocada = false
    const filas = pagina.filas.map((f) => {
      if (!coincide(f)) return f
      tocada = true
      return { ...f, ...cambio }
    })
    if (!tocada) return pagina
    const antes = pagina.filas.filter((f) => coincide(f) && f.sinLeer).length
    const despues = filas.filter((f) => coincide(f) && f.sinLeer).length
    return { ...pagina, filas, totalSinLeer: Math.max(0, pagina.totalSinLeer - (antes - despues)) }
  })
}

export function useMarcarLeido() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (h: HiloIndice) => marcarLeido(h.accountId, h.gmailThreadId),
    onSuccess: (_r, h) => parchearFilas(qc, companyId, (f) => f.id === h.id, { sinLeer: false }),
  })
}

/**
 * Eliminar un hilo de la bandeja del ERP, o devolverlo (Fase 28 · E2).
 *
 * No se parchea la fila: el hilo cambia de carpeta, así que la página que se
 * está mirando ya no es la misma. Se vuelve a pedir, y de paso se corrige el
 * total, que con un parche quedaría mintiendo.
 *
 * Las carpetas que NO se están mirando se tiran de la caché en vez de
 * invalidarlas. Invalidar no alcanza: el evento de tiempo real llega enseguida
 * y `parchearFilas` las vuelve a escribir, y escribir una consulta le borra la
 * marca de inválida sin haberla pedido de nuevo. Así quedaba «Eliminados» en
 * cero después de eliminar. Tirarlas no se puede deshacer, y cuesta cero
 * requests: se piden recién cuando alguien abre esa carpeta.
 */
export function useEliminarHilo() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ fila, eliminar }: { fila: FilaBandeja; eliminar: boolean }) =>
      eliminarHilo(fila.accountId, fila.gmailThreadId, eliminar),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: claves.bandeja(companyId) })
      qc.removeQueries({ queryKey: claves.bandeja(companyId), type: 'inactive' })
      // El globito rojo del menú cuenta sin leer: lo eliminado no cuenta más.
      void qc.invalidateQueries({ queryKey: ['nav', companyId, 'sin-leer', 'emails'] })
    },
  })
}

// ── Etiquetas (Fase 28 · E8) ──────────────────────────────────────────────

export function useEtiquetas() {
  const companyId = useCompany()
  return useQuery({
    queryKey: claves.etiquetas(companyId),
    queryFn: () => listarEtiquetas(companyId!),
    enabled: companyId !== null,
    staleTime: 5 * 60_000,
  })
}

export function useGuardarEtiqueta() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (datos: { id: string | null; nombre: string; color: ColorEtiqueta }) =>
      guardarEtiqueta(companyId!, datos),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: claves.etiquetas(companyId) })
      // Renombrar cambia lo que dicen los chips de cada fila.
      void qc.invalidateQueries({ queryKey: claves.bandeja(companyId) })
    },
  })
}

/**
 * Borrar una etiqueta la saca de todos los hilos que la tenían.
 *
 * Por eso las páginas que no se están mirando se tiran en vez de invalidarse:
 * el evento de tiempo real las reescribiría con los chips viejos.
 */
export function useBorrarEtiqueta() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (labelId: string) => borrarEtiqueta(labelId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: claves.etiquetas(companyId) })
      void qc.invalidateQueries({ queryKey: claves.bandeja(companyId) })
      qc.removeQueries({ queryKey: claves.bandeja(companyId), type: 'inactive' })
    },
  })
}

/**
 * Poner o sacar una etiqueta de un hilo.
 *
 * La fila se parchea en la caché: con una etiqueta puesta el hilo no cambia de
 * lugar ni de página, así que volver a pedir 25 filas para pintar un chip
 * sería pagar la bandeja entera. La excepción es estar filtrando POR esa
 * etiqueta, donde el hilo sí entra o sale de la vista.
 */
export function useEtiquetarHilo(filtros: FiltrosEmails) {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ fila, etiqueta, poner }: { fila: FilaBandeja; etiqueta: EtiquetaEmail; poner: boolean }) =>
      etiquetarHilo(fila.accountId, fila.gmailThreadId, etiqueta.id, poner),
    onSuccess: (_r, { fila, etiqueta, poner }) => {
      if (filtros.etiqueta !== null) {
        void qc.invalidateQueries({ queryKey: claves.bandeja(companyId) })
        qc.removeQueries({ queryKey: claves.bandeja(companyId), type: 'inactive' })
        return
      }
      parchearFilas(qc, companyId, (f) => f.id === fila.id, {
        etiquetas: poner
          ? [...fila.etiquetas, etiqueta].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
          : fila.etiquetas.filter((e) => e.id !== etiqueta.id),
      })
    },
  })
}

/**
 * Asignar desde la bandeja, sin abrir el hilo (Fase 28 · E8).
 *
 * Es la MISMA RPC que el panel del hilo: una sola forma de asignar. Acá se
 * parchea la fila porque asignar no la mueve de lugar —salvo que se esté
 * filtrando por asignación, donde sí puede sacarla de la vista.
 */
export function useAsignarDesdeBandeja(filtros: FiltrosEmails) {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ fila, usuario }: { fila: FilaBandeja; usuario: string | null; nombre: string | null }) =>
      asignar(fila.accountId, fila.gmailThreadId, usuario),
    onSuccess: (_r, { fila, usuario, nombre }) => {
      void qc.invalidateQueries({ queryKey: claves.estado(companyId, fila.accountId, fila.gmailThreadId) })
      if (filtros.asignado !== null) {
        void qc.invalidateQueries({ queryKey: claves.bandeja(companyId) })
        qc.removeQueries({ queryKey: claves.bandeja(companyId), type: 'inactive' })
        return
      }
      parchearFilas(qc, companyId, (f) => f.id === fila.id, { asignadoA: usuario, asignadoNombre: nombre })
    },
  })
}

function useInvalidarTrabajo() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return (h: HiloIndice) => {
    void qc.invalidateQueries({ queryKey: claves.estado(companyId, h.accountId, h.gmailThreadId) })
    void qc.invalidateQueries({ queryKey: claves.bandeja(companyId) })
  }
}

export function useAsignar(hilo: HiloIndice | null | undefined) {
  const invalidar = useInvalidarTrabajo()
  return useMutation({
    mutationFn: (usuario: string | null) => asignar(hilo!.accountId, hilo!.gmailThreadId, usuario),
    onSettled: () => hilo && invalidar(hilo),
  })
}

export function useCambiarEstado(hilo: HiloIndice | null | undefined) {
  const invalidar = useInvalidarTrabajo()
  return useMutation({
    mutationFn: (estado: EstadoTrabajo) => cambiarEstado(hilo!.accountId, hilo!.gmailThreadId, estado),
    onSettled: () => hilo && invalidar(hilo),
  })
}

export function useVincular(hilo: HiloIndice | null | undefined) {
  const invalidar = useInvalidarTrabajo()
  return useMutation({
    mutationFn: (c: { id: string; contactoId: string | null; origen: ClaseSugerencia | 'manual' } | null) =>
      vincularCliente(hilo!.accountId, hilo!.gmailThreadId, c),
    onSettled: () => hilo && invalidar(hilo),
  })
}

// ── Acciones sobre varios hilos a la vez (Fase 59 · E3) ────────────────────

/**
 * Marcar como leídos y eliminar/restaurar, en lote.
 *
 * NO HAY ENDPOINT DE LOTE: cada hilo es una llamada. `enTandas` las corre de a
 * seis —en fila, 25 hilos serían más de cinco segundos desde acá— y no corta
 * ante un error, así que un hilo que falla no deja los otros 24 sin tocar.
 *
 * Devuelven cuántos fallaron, para poder decirlo en pantalla en vez de fingir
 * que salió todo bien.
 */
export function useAccionesEnLote() {
  const companyId = useCompany()
  const qc = useQueryClient()

  const refrescarContador = () =>
    void qc.invalidateQueries({ queryKey: ['nav', companyId, 'sin-leer', 'emails'] })

  return {
    marcarLeidos: useMutation({
      mutationFn: (filas: readonly FilaBandeja[]) =>
        enTandas(filas, 6, (f) => marcarLeido(f.accountId, f.gmailThreadId)),
      onSuccess: (fallaron, filas) => {
        // Se parchean SÓLO los que salieron bien: pintar como leído uno que
        // falló es mentirle a quien lo está mirando.
        const malas = new Set(fallaron.map((f) => f.id))
        const buenas = new Set(filas.filter((f) => !malas.has(f.id)).map((f) => f.id))
        if (buenas.size > 0) parchearFilas(qc, companyId, (f) => buenas.has(f.id), { sinLeer: false })
        refrescarContador()
      },
    }),

    /** Mismo criterio que `useEliminarHilo`: cambian de carpeta, se repide. */
    eliminar: useMutation({
      mutationFn: ({ filas, eliminar }: { filas: readonly FilaBandeja[]; eliminar: boolean }) =>
        enTandas(filas, 6, (f) => eliminarHilo(f.accountId, f.gmailThreadId, eliminar)),
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: claves.bandeja(companyId) })
        qc.removeQueries({ queryKey: claves.bandeja(companyId), type: 'inactive' })
        refrescarContador()
      },
    }),
  }
}

/** Los mails de un cliente, para la pestaña de su ficha. */
export function useEmailsDelCliente(clienteId: string | undefined, pagina: number, porPagina: number) {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  return useQuery({
    queryKey: ['emails', companyId, 'cliente', clienteId, pagina, porPagina],
    queryFn: () =>
      emailsDelCliente(clienteId!, { limite: porPagina, desplazamiento: (pagina - 1) * porPagina }),
    enabled: companyId !== null && !!clienteId,
    placeholderData: (previa, consultaPrevia) =>
      consultaPrevia?.queryKey[3] === clienteId ? previa : undefined,
    staleTime: 30_000,
  })
}
