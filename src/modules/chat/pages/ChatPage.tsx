import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '@/components/layout/PageHeader'
import doc from '@/components/document/Document.module.css'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/icons/Icon'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { useAuth } from '@/features/auth/useAuth'
import { nombreVisible } from '@/layouts/sesion'
import { destinoDe, lugarDeRuta } from '@/modules/actividad/lib/frases'
import { presenciaConectada, presentes, suscribirPresencia } from '@/modules/actividad/services/presencia'
import { fechaBandeja } from '@/modules/emails/lib/formato'
import { puedeUsarChat } from '../lib/permisos'
import { usuariosParaChat } from '../services/chat'
import { estadoConexion, partirConNumeros, textoEscribiendo, textoTilde, tildeDe } from '../lib/conversacion'
import {
  useConversaciones,
  useDocumentosDeChat,
  useEnviarMensaje,
  useEscribiendo,
  useLecturas,
  useMarcarLeido,
  useMensajes,
  useRealtimeChat,
} from '../hooks/useChat'
import styles from './ChatPage.module.css'

/**
 * El chat interno (Fase 28 · E15).
 *
 * La tercera pieza de Comunicación, y la única que no habla con afuera: las
 * personas de la empresa entre ellas. Dos columnas —las conversaciones y la
 * abierta—, que es la forma que ya conoce cualquiera que usó un chat.
 *
 * Sin polling: los mensajes llegan por realtime. Y sin borrar ni editar a
 * propósito: un chat de trabajo que se puede reescribir hacia atrás no sirve
 * para acordar nada.
 */
export function ChatPage() {
  const { activa } = useEmpresa()
  if (!puedeUsarChat(activa?.rol)) {
    return (
      <div className={doc.listado}>
        <PageHeader title="Chat" />
        <EmptyState
          icon="message-circle"
          title="Tu rol no usa el chat interno"
          description="El chat es para las personas que trabajan en la empresa."
        />
      </div>
    )
  }
  return <Chat />
}

function Chat() {
  /**
   * Con quién se está hablando. Se recuerda la PERSONA y no la conversación
   * (Fase 28 · E16): una fila sin conversación todavía no tiene id, y cuando
   * se crea al mandar el primer mensaje, la fila sigue siendo la misma.
   *
   * ── Y vive en la URL, no en el componente ─────────────────────────────────
   *
   * Estaba en `useState`, y eso hacía que la conversación abierta no se
   * pudiera enlazar. La notificación «Te escribió un mensaje» te dejaba en el
   * chat y tenías que buscar a la persona en la lista: el aviso sabía quién
   * era y lo perdía al llegar.
   *
   * Con el parámetro en la URL se arregla eso y dos cosas más que salen de
   * arriba: recargar la página no te devuelve a la pantalla vacía, y se puede
   * pasar el enlace de una conversación.
   *
   * `replace` para no llenar el historial: cambiar de conversación es mirar
   * otra cosa, no navegar, y con `push` el botón de atrás recorrería una por
   * una todas las que abriste.
   */
  const [params, setParams] = useSearchParams()
  const conQuien = params.get('con')
  /* `id` puede ser nulo: una fila sin conversación ni persona todavía. En ese
     caso se saca el parámetro, que es lo mismo que no tener nada abierto. */
  const abrirCon = (id: string | null) =>
    setParams(
      (p) => {
        if (id === null) p.delete('con')
        else p.set('con', id)
        return p
      },
      { replace: true },
    )
  const [texto, setTexto] = useState('')

  const companyId = useEmpresa().activa?.companyId ?? null
  const { user } = useAuth()
  const miNombre = nombreVisible(user) ?? (user?.email ?? '').split('@')[0] ?? 'Alguien'
  const conversaciones = useConversaciones()
  const enviar = useEnviarMensaje()
  const { canal, reconectar } = useRealtimeChat()

  // La «última conexión» de cada persona (Fase 145). Se refresca sola cada par
  // de minutos, al ritmo del latido de presencia, para que «en línea» se apague
  // cuando el otro cierra.
  const usuarios = useQuery({
    queryKey: ['chat', companyId, 'usuarios'],
    queryFn: () => usuariosParaChat(companyId!),
    enabled: companyId !== null,
    staleTime: 60_000,
    refetchInterval: 2 * 60_000,
  })
  const ultimaConexionDe = useMemo(
    () => new Map((usuarios.data ?? []).map((u) => [u.id, u.ultimaConexion])),
    [usuarios.data],
  )

  // Quién tiene el ERP abierto ahora (2026-12-18), sin esperar al latido.
  const ahora = useSyncExternalStore(suscribirPresencia, presentes)
  const presenciaAnda = useSyncExternalStore(suscribirPresencia, presenciaConectada)
  const enLinea = useMemo(() => new Map(ahora.map((p) => [p.userId, p])), [ahora])
  const conexionDe = (id: string) => {
    const p = enLinea.get(id)
    return estadoConexion(
      ultimaConexionDe.get(id) ?? null,
      presenciaAnda ? p !== undefined : null,
      p ? lugarDeRuta(p.ruta) : null,
    )
  }

  const lista = conversaciones.data ?? []
  const conversacion = lista.find((c) => (c.conQuienId ?? c.id) === conQuien) ?? null
  const abierta = conversacion?.id ?? null

  const mensajes = useMensajes(abierta)
  const charla = mensajes.data ?? []

  useMarcarLeido(abierta, charla.length)
  const lecturas = useLecturas(abierta)
  const documentos = useDocumentosDeChat(charla)
  const escribiendo = useEscribiendo(abierta, miNombre)
  const esGrupo = conversacion !== null && conversacion.conQuienId === null

  // Avisos del escritorio: se piden con un clic, nunca solos.
  const [permisoAvisos, setPermisoAvisos] = useState<NotificationPermission | 'no-hay'>(() =>
    typeof Notification === 'undefined' ? 'no-hay' : Notification.permission,
  )

  // Al final de la charla, siempre: un chat que abre arriba obliga a bajar
  // para leer lo último, que es justo lo que se quiere leer.
  const fondo = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (fondo.current) fondo.current.scrollTop = fondo.current.scrollHeight
  }, [abierta, charla.length])

  const mandar = () => {
    const limpio = texto.trim()
    if (limpio === '' || conversacion === null) return
    escribiendo.paro()
    enviar.mutate(
      { conversacionId: conversacion.id, personaId: conversacion.conQuienId, texto: limpio },
      { onSuccess: () => setTexto('') },
    )
  }

  return (
    <div className={doc.listado}>
      <PageHeader
        title="Chat"
        subtitle={`${lista.length} ${lista.length === 1 ? 'conversación' : 'conversaciones'} · ${ahora.length} en línea`}
        actions={
          permisoAvisos === 'default' ? (
            <Button
              variant="secondary"
              size="sm"
              icon={<Icon name="bell" size={16} />}
              onClick={() => void Notification.requestPermission().then(setPermisoAvisos)}
            >
              Avisarme en el escritorio
            </Button>
          ) : null
        }
      />

      {canal === 'caido' ? (
        <Alert
          tone="warning"
          role="status"
          title="La actualización en vivo se desconectó"
          action={
            <Button variant="secondary" size="sm" onClick={reconectar}>
              Reconectar
            </Button>
          }
        >
          <p>Los mensajes nuevos no van a aparecer solos.</p>
        </Alert>
      ) : null}

      {conversaciones.error ? (
        <ErrorState
          title="No se pudieron leer las conversaciones."
          description={conversaciones.error.message}
          onRetry={() => void conversaciones.refetch()}
          retrying={conversaciones.isFetching}
        />
      ) : (
        <div className={styles.columnas}>
          <aside className={styles.lista} aria-label="Conversaciones">
            {conversaciones.isPending ? (
              <SkeletonRows rows={4} columns={1} label="Cargando las conversaciones…" />
            ) : lista.length === 0 ? (
              <p className={styles.nota}>Todavía no hay nadie más en el equipo.</p>
            ) : (
              <ul className={styles.conversaciones}>
                {lista.map((c) => (
                  <li key={c.conQuienId ?? c.id}>
                    <button
                      type="button"
                      className={`${styles.conversacion} ${(c.conQuienId ?? c.id) === conQuien ? styles.activa : ''}`}
                      aria-current={(c.conQuienId ?? c.id) === conQuien ? 'true' : undefined}
                      onClick={() => abrirCon(c.conQuienId ?? c.id)}
                    >
                      <span className={styles.quien}>
                        {c.conQuienId && enLinea.has(c.conQuienId) ? (
                          <span className={styles.punto} role="img" aria-label="en línea" />
                        ) : null}
                        {c.conQuien}
                      </span>
                      {c.sinLeer > 0 ? (
                        <span className={styles.sinLeer}>
                          {c.sinLeer}
                          <span className="sr-only"> sin leer</span>
                        </span>
                      ) : null}
                      <span className={styles.previa}>{c.ultimoMensaje ?? 'Sin mensajes'}</span>
                      <time className={styles.cuando} dateTime={c.ultimoMensajeEn ?? undefined}>
                        {fechaBandeja(c.ultimoMensajeEn)}
                      </time>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          <section className={styles.charla} aria-label="Conversación abierta">
            {conversacion === null ? (
              <EmptyState
                icon="message-circle"
                title="Elegí con quién hablar"
                description="Están todos a la izquierda, hayas hablado con ellos o no."
              />
            ) : (
              <>
                <h2 className={styles.titulo}>{conversacion.conQuien}</h2>
                {/* La última conexión, como WhatsApp (Fase 145). Si no hay dato
                    no se muestra el renglón. «En línea» va resaltado. */}
                {conversacion.conQuienId
                  ? (() => {
                      const texto = conexionDe(conversacion.conQuienId)
                      return texto ? (
                        <p className={styles.presencia} data-en-linea={texto.startsWith('en línea') ? 'true' : undefined}>
                          {texto}
                        </p>
                      ) : null
                    })()
                  : null}

                <div className={styles.mensajes} ref={fondo} role="log" aria-label="Mensajes">
                  {/* `isLoading` y no `isPending`: con alguien a quien nunca se
                      le escribió no hay conversación todavía, la query queda
                      deshabilitada, y una query deshabilitada se queda en
                      «pending» para siempre. Decía «Cargando…» sin fin. */}
                  {mensajes.isLoading ? (
                    <p className={styles.nota}>Cargando…</p>
                  ) : charla.length === 0 ? (
                    <p className={styles.nota}>Todavía no hay mensajes. Escribí el primero.</p>
                  ) : (
                    charla.map((m) => (
                      <article key={m.id} className={`${styles.burbuja} ${m.esMio ? styles.mia : ''}`}>
                        {/* Quién habló va SIEMPRE, no sólo el color: en un
                            grupo el color no alcanza, y en dos personas quien
                            no distingue colores queda sin saber. */}
                        <span className={styles.autor}>{m.esMio ? 'Vos' : m.autorNombre}</span>
                        <p className={styles.texto}>
                          {partirConNumeros(m.texto).map((t, i) => {
                            const doc = t.numero ? documentos.data?.get(t.numero) : undefined
                            const destino = doc
                              ? destinoDe({ entidad: doc.entidad, entidadId: doc.id, etiqueta: t.texto, accion: 'creo' })
                              : null
                            return destino ? (
                              <Link key={i} className={styles.enlace} to={destino}>
                                {t.texto}
                              </Link>
                            ) : (
                              <span key={i}>{t.texto}</span>
                            )
                          })}
                        </p>
                        <span className={styles.pie}>
                          <time className={styles.hora} dateTime={m.creadoEn}>
                            {fechaBandeja(m.creadoEn)}
                          </time>
                          {m.origen !== 'pantalla' ? <span className={styles.via}>con el Asistente</span> : null}
                          {m.esMio && lecturas.data
                            ? (() => {
                                const t = tildeDe(m.creadoEn, lecturas.data)
                                const leyenda = textoTilde(t, esGrupo)
                                return (
                                  <span
                                    className={styles.tilde}
                                    data-visto={t.tipo === 'visto' ? 'true' : undefined}
                                    title={leyenda}
                                  >
                                    <span aria-hidden="true">{t.tipo === 'enviado' ? '✓' : '✓✓'}</span>
                                    <span className="sr-only">{leyenda}</span>
                                  </span>
                                )
                              })()
                            : null}
                        </span>
                      </article>
                    ))
                  )}
                </div>

                <p className={styles.escribiendo} aria-live="polite">
                  {textoEscribiendo(escribiendo.nombres)}
                </p>

                {enviar.error ? (
                  <Alert tone="danger" role="alert" title="No se pudo enviar">
                    <p>{enviar.error.message}</p>
                  </Alert>
                ) : null}

                <form
                  className={styles.redactar}
                  onSubmit={(e) => {
                    e.preventDefault()
                    mandar()
                  }}
                >
                  <textarea
                      className={styles.campo}
                      aria-label="Escribí un mensaje"
                      value={texto}
                      rows={2}
                      maxLength={4000}
                      placeholder="Escribí un mensaje…"
                      onChange={(e) => {
                        setTexto(e.target.value)
                        if (e.target.value.trim() !== '') escribiendo.tecleo()
                      }}
                      // Enter manda, Shift+Enter hace un renglón: es lo que
                      // espera cualquiera que usó un chat.
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          mandar()
                        }
                      }}
                  />
                  <Button
                    type="submit"
                    icon={<Icon name="arrow-right" size={16} />}
                    disabled={texto.trim() === ''}
                    loading={enviar.isPending}
                  >
                    Enviar
                  </Button>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
