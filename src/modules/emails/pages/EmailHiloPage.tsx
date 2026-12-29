import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PageHeader } from '@/components/layout/PageHeader'
import doc from '@/components/document/Document.module.css'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button } from '@/components/ui/Button'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { Spinner } from '@/components/ui/Spinner'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { BadgeEstado } from '../components/BadgeEstado'
import { SinAccesoEmails } from '../components/SinAccesoEmails'
import { Composer } from '../components/Composer'
import { MensajeEmail } from '../components/MensajeEmail'
import { PanelCliente } from '../components/PanelCliente'
import { PanelPedido } from '../components/PanelPedido'
import { PanelTrabajo } from '../components/PanelTrabajo'
import {
  claves,
  useCuentas,
  useContenidoHilo,
  useEstadoHilo,
  useHiloIndice,
  useMarcarLeido,
} from '../hooks/useEmails'
import { useParamsUrl } from '../hooks/useParamsUrl'
import { useRealtimeEmails } from '../hooks/useRealtimeEmails'
import { esMensajeNuestro } from '../lib/destinatarios'
import { ErrorContenido, mensajeDeError } from '../lib/errores'
import { puedeUsarEmails } from '../lib/permisos'
import { escribeVentas } from '@/modules/ventas/lib/permisos'
import { listarBorradores } from '../services/redactar'
import { enviadosPorHilo, respuestaAjena } from '../services/bandeja'
import { fechaCompleta } from '../lib/formato'
import type { OpcionesComposer } from '../hooks/useComposer'
import type { ModoRedaccion } from '../types'
import styles from '../components/Emails.module.css'

/**
 * El importador de OC, cargado sólo cuando se usa.
 *
 * `lazy` y no un import normal por lo mismo que en el listado de Ventas: es un
 * modal grande que la mayoría de los hilos no abre nunca, y además importarlo
 * de forma estática levanta el cliente de Supabase al cargar el módulo, lo que
 * rompe la suite aislada —la que corre sin `.env`—.
 */
const ModalImportarOc = lazy(() =>
  import('@/modules/ventas/components/ModalImportarOc').then((m) => ({ default: m.ModalImportarOc })),
)

/**
 * Un hilo.
 *
 * El índice y el trabajo vienen de Supabase; el contenido, de Gmail a través de
 * Cloud Run, al abrir. Abrirlo lo marca leído EN EL ERP y SÓLO para esta
 * persona: Gmail no se toca.
 */
export function EmailHiloPage() {
  const { activa } = useEmpresa()
  if (!puedeUsarEmails(activa?.rol)) return <SinAccesoEmails titulo="Emails" />
  return <Hilo />
}

function Hilo() {
  const empresa = useEmpresa()
  const { threadId } = useParams()
  const location = useLocation()
  const desde = (location.state as { desde?: string } | null)?.desde ?? ''
  const indice = useHiloIndice(threadId)
  const hilo = indice.data ?? null
  const estado = useEstadoHilo(hilo)
  const contenido = useContenidoHilo(hilo)
  const marcar = useMarcarLeido()
  const qc = useQueryClient()
  const cuentas = useCuentas()
  const [params, cambiarUrl] = useParamsUrl()
  useRealtimeEmails()

  // ── Composer: su estado vive en la URL, así un refresh lo recupera ───────
  const componer = params.get('componer') as ModoRedaccion | null
  const modoValido = componer === 'responder' || componer === 'responder_todos' || componer === 'reenviar' ? componer : null
  const mensajeRef = params.get('mensaje')
  const [ignorarBorradores, setIgnorarBorradores] = useState(false)
  // Con qué borrador y qué envío se ABRIÓ el composer. El autoguardado escribe
  // `borrador=` en la URL; si eso lo reiniciara, se perdería lo escrito. Sólo
  // cambia al abrir (acción, «Seguir el borrador», refresh) o al cerrar.
  const [apertura, setApertura] = useState(() => ({ borrador: params.get('borrador'), envio: params.get('envio') }))
  // El último mensaje que el índice tenía al enviar: cuando cambie, el sync ya
  // indexó la respuesta y el hilo queda leído para quien respondió (sólo él).
  const esperandoIndice = useRef<string | null>(null)

  const cerrarComposer = useCallback(() => {
    setIgnorarBorradores(false)
    setApertura({ borrador: null, envio: null })
    cambiarUrl({ componer: null, mensaje: null, borrador: null, envio: null })
  }, [cambiarUrl])

  /*
   * ── Importar un adjunto como orden de compra (Fase 40) ─────────────────
   *
   * El insumo del importador YA ESTABA LLEGANDO POR ACÁ: los clientes mandan
   * las OC como PDF adjunto. El importador existía y nunca se había usado con
   * una orden real, porque el camino era bajar el PDF, ir a Ventas, abrir
   * «Importar OC» y volver a elegirlo.
   *
   * Importar escribe una cotización, así que el botón sólo existe para quien
   * puede escribir en Ventas. Sin esto, un vendedor veria un botón que la base
   * rechaza —el mismo error que la Fase 13 vino a sacar de las otras pantallas—.
   */
  const puedeImportar = escribeVentas(empresa.activa?.rol)
  const [ocParaImportar, setOcParaImportar] = useState<{ archivo: File; origen: string } | null>(null)

  /*
   * Los dos caminos —el botón de la fila y el del visor— terminan acá con el
   * `File` ya armado. La página sólo abre el modal y dice de dónde salió el
   * archivo; quién baja los bytes es cosa del que tenía el adjunto a mano.
   */
  const abrirImportador = useCallback(
    (archivo: File) =>
      setOcParaImportar({
        archivo,
        origen: `Adjunto de «${hilo?.asunto ?? 'este correo'}» · ${archivo.name}`,
      }),
    [hilo?.asunto],
  )

  const propia = (cuentas.data ?? []).find((c) => c.id === hilo?.accountId)?.direccion ?? ''

  /*
   * Todas las direcciones de la empresa, para distinguir en la cadena lo
   * nuestro de lo del cliente. Son TODAS las cuentas, no sólo la del hilo:
   * ver `esMensajeNuestro`.
   */
  const nuestras = useMemo(
    () => new Set((cuentas.data ?? []).map((c) => c.direccion.toLowerCase())),
    [cuentas.data],
  )
  const mensajesDisponibles = contenido.data?.hilo.mensajes
  const refMensaje = useMemo(
    () => (mensajesDisponibles ?? []).find((m) => m.id === mensajeRef) ?? mensajesDisponibles?.at(-1) ?? null,
    [mensajesDisponibles, mensajeRef],
  )

  /*
   * info@ en equipo (2026-12-17): quién mandó cada respuesta, y si otro ya
   * contestó antes de que yo conteste. Se recalculan cuando cambia el último
   * mensaje del hilo (el sync indexó una respuesta nueva).
   */
  const ultimo = hilo?.ultimoMensajeEn ?? null
  const enviados = useQuery({
    queryKey: ['emails-enviados-por', hilo?.accountId, hilo?.gmailThreadId, ultimo],
    queryFn: () => enviadosPorHilo(hilo!.accountId, hilo!.gmailThreadId),
    enabled: !!hilo,
    staleTime: 60_000,
  })
  const ajena = useQuery({
    queryKey: ['emails-respuesta-ajena', hilo?.accountId, hilo?.gmailThreadId, ultimo],
    queryFn: () => respuestaAjena(hilo!.accountId, hilo!.gmailThreadId),
    enabled: !!hilo && !!modoValido && modoValido !== 'reenviar',
    staleTime: 30_000,
  })

  const claveComposer = modoValido ? `${modoValido}|${mensajeRef ?? ''}|${apertura.borrador ?? 'nuevo'}` : null

  // Borradores de Gmail en este hilo: al abrir el composer sin uno, se ofrece
  // seguirlo. Se consulta UNA vez por apertura: lo que el propio composer guarde
  // después no tiene que volver a ofrecerse ni esconder el composer.
  const borradoresHilo = useQuery({
    queryKey: ['emails-borradores', hilo?.accountId, hilo?.gmailThreadId, claveComposer],
    queryFn: () => listarBorradores(hilo!.accountId, hilo!.gmailThreadId),
    enabled: !!hilo && !!modoValido && !apertura.borrador && !ignorarBorradores,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  })

  // Sólo se ofrece seguir un borrador del mismo tipo: una respuesta no se retoma como reenvío.
  const borradoresDelModo = (borradoresHilo.data ?? []).filter((b) => b.modo === modoValido)
  const hayRef = !!refMensaje
  const opciones = useMemo<OpcionesComposer | null>(() => {
    if (!hilo || !modoValido || !propia) return null
    if (!apertura.borrador && !refMensaje) return null
    return {
      accountId: hilo.accountId,
      propia,
      modo: modoValido,
      threadId: hilo.gmailThreadId,
      refMensaje,
      draftId: apertura.borrador,
      clientRequestId: apertura.envio,
      alCambiarUrl: cambiarUrl,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveComposer, hilo?.id, propia, hayRef, apertura])

  const alEnviar = useCallback(() => {
    if (!hilo) return
    cerrarComposer()
    // El mensaje enviado ya está en Gmail: el contenido se vuelve a pedir.
    void qc.invalidateQueries({ queryKey: claves.contenido(hilo.accountId, hilo.gmailThreadId) })
    // Cuando el sync lo indexe, el hilo queda leído para quien respondió (sólo él).
    esperandoIndice.current = hilo.ultimoMensajeEn ?? ''
  }, [hilo, cerrarComposer, qc])

  // Una vez por hilo abierto, y recién cuando se sabe que existe.
  const marcado = useRef<string | null>(null)
  const { mutate: marcarLeido } = marcar
  useEffect(() => {
    if (!hilo || marcado.current === hilo.id) return
    marcado.current = hilo.id
    marcarLeido(hilo)
  }, [hilo, marcarLeido])

  useEffect(() => {
    if (!hilo || esperandoIndice.current === null) return
    if ((hilo.ultimoMensajeEn ?? '') !== esperandoIndice.current) {
      esperandoIndice.current = null
      marcarLeido(hilo)
    }
  }, [hilo, marcarLeido])

  const volver = { to: `/emails${desde}`, label: 'Bandeja' }

  if (indice.isPending) {
    return (
      <div className={doc.pagina}>
        <PageHeader title="Hilo" back={volver} />
        <div className={styles.lista}>
          <SkeletonRows rows={4} columns={2} label="Cargando el hilo…" />
        </div>
      </div>
    )
  }
  if (indice.error) {
    return (
      <div className={doc.pagina}>
        <PageHeader title="Hilo" back={volver} />
        <ErrorState
          title="No se pudo leer el hilo."
          description={indice.error.message}
          onRetry={() => void indice.refetch()}
          retrying={indice.isFetching}
        />
      </div>
    )
  }
  if (!hilo) {
    return (
      <div className={doc.pagina}>
        <PageHeader title="Hilo" back={volver} />
        <EmptyState icon="mail" title="Este hilo no está disponible" description="No existe o no pertenece a la empresa activa." />
      </div>
    )
  }

  const errorContenido = contenido.error
  const codigo = errorContenido instanceof ErrorContenido ? errorContenido.codigo : 'desconocido'
  const reintentable = errorContenido instanceof ErrorContenido ? errorContenido.reintentable : true
  const mensajes = contenido.data?.hilo.mensajes ?? []

  return (
    <div className={doc.pagina}>
      <PageHeader
        back={volver}
        title={hilo.asunto?.trim() || '(sin asunto)'}
        subtitle={`${hilo.cantidadMensajes} ${hilo.cantidadMensajes === 1 ? 'mensaje' : 'mensajes'} · ${hilo.participantes.join(', ')}`}
        status={estado.data ? <BadgeEstado estado={estado.data.estado} /> : undefined}
      />

      <div className={styles.detalle}>
        <aside className={styles.lateral} aria-label="Trabajo y cliente">
          <PanelTrabajo hilo={hilo} estado={estado.data} />
          <PanelPedido
            hilo={hilo}
            estado={estado.data}
            casillaPropia={(cuentas.data ?? []).some((c) => c.id === hilo.accountId && c.propia)}
          />
          <PanelCliente hilo={hilo} estado={estado.data} />
        </aside>

        <section className={styles.mensajes} aria-label="Mensajes" aria-busy={contenido.isFetching}>
          {ocParaImportar ? (
            <Suspense fallback={null}>
              <ModalImportarOc
                archivoInicial={ocParaImportar.archivo}
                origen={ocParaImportar.origen}
                onCerrar={() => {
                  setOcParaImportar(null)
                }}
              />
            </Suspense>
          ) : null}

          {contenido.isPending && !errorContenido ? (
            // El contenido viene de Gmail al abrir y puede tardar (arranque en frío
            // del servicio): se dice qué se está esperando, no sólo un spinner.
            <div className={styles.cargandoContenido} role="status">
              <span className={styles.cargandoTexto}>
                <Spinner size={16} />
                Trayendo el hilo desde Gmail…
              </span>
              <SkeletonRows rows={3} columns={1} />
            </div>
          ) : errorContenido ? (
            <ErrorState
              title={mensajeDeError(codigo)}
              onRetry={reintentable ? () => void contenido.refetch() : undefined}
              retrying={contenido.isFetching}
            />
          ) : mensajes.length === 0 ? (
            <EmptyState icon="inbox" title="Sin mensajes" description="Gmail no devolvió mensajes para este hilo." compact />
          ) : (
            mensajes.map((m, i) => (
              <MensajeEmail
                key={m.id}
                hilo={hilo}
                mensaje={m}
                nuestro={esMensajeNuestro(m.de, nuestras)}
                enviadoPor={enviados.data?.get(m.id)}
                onImportarOc={puedeImportar ? abrirImportador : undefined}
                // Con pocos mensajes se ven todos; con muchos, sólo el último.
                abiertoInicial={mensajes.length <= 3 || i === mensajes.length - 1}
                onAccion={(modo, id) => {
                  setApertura({ borrador: null, envio: null })
                  cambiarUrl({ componer: modo, mensaje: id, borrador: null, envio: null })
                }}
              />
            ))
          )}

          {modoValido && !apertura.borrador && !ignorarBorradores && borradoresDelModo.length > 0 ? (
            <Alert
              tone="info"
              role="status"
              title={`Este hilo tiene ${borradoresDelModo.length === 1 ? 'un borrador guardado' : `${borradoresDelModo.length} borradores guardados`} en Gmail`}
              action={
                <span className={styles.accionesAviso}>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const id = borradoresDelModo[0]!.draft_id
                      setApertura({ borrador: id, envio: null })
                      cambiarUrl({ borrador: id })
                    }}
                  >
                    Seguir el borrador
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setIgnorarBorradores(true)}>
                    Empezar uno nuevo
                  </Button>
                </span>
              }
            />
          ) : null}

          {modoValido && modoValido !== 'reenviar' && ajena.data ? (
            <Alert
              tone="warning"
              role="status"
              title={
                ajena.data.quien
                  ? `${ajena.data.quien} ya contestó esta conversación`
                  : 'Esta conversación ya tiene una respuesta nuestra'
              }
            >
              {ajena.data.quien
                ? `Lo mandó ${ajena.data.cuando ? fechaCompleta(Date.parse(ajena.data.cuando)) : 'hace poco'}. Fijate que no le llegue al cliente una segunda respuesta.`
                : 'El último mensaje salió desde Gmail. Fijate que no le llegue al cliente una segunda respuesta.'}
            </Alert>
          ) : null}

          {opciones && (apertura.borrador || ignorarBorradores || borradoresHilo.isError || (borradoresHilo.isSuccess && borradoresDelModo.length === 0)) ? (
            <Composer
              key={claveComposer}
              opciones={opciones}
              titulo={modoValido === 'reenviar' ? 'Reenviar' : modoValido === 'responder_todos' ? 'Responder a todos' : 'Responder'}
              onCerrar={cerrarComposer}
              onEnviado={alEnviar}
            />
          ) : modoValido && borradoresHilo.isPending && !apertura.borrador && !ignorarBorradores ? (
            <p className={styles.cargandoTexto} role="status">
              <Spinner size={16} />
              Buscando borradores de este hilo en Gmail…
            </p>
          ) : null}
        </section>
      </div>
    </div>
  )
}
