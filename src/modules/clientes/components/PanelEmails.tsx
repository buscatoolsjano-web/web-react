import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { useEmailsDelCliente } from '@/modules/emails/hooks/useEmails'
import { ETIQUETA_ESTADO, fechaBandeja } from '@/modules/emails/lib/formato'
import styles from './PanelEmails.module.css'

export interface PanelEmailsProps {
  clienteId: string
}

const POR_PAGINA = 25

/**
 * Los mails del cliente, en su ficha: lo que en STEL estaba «todo en el
 * cliente».
 *
 * Aparecen los hilos vinculados a este cliente —a mano o solos, cuando la
 * dirección o el dominio lo identifican sin dudas—. Cada uno abre el hilo en
 * Emails, donde se responde. Las casillas personales de otras personas no
 * aparecen nunca: lo decide la base, no esta pantalla.
 */
export function PanelEmails({ clienteId }: PanelEmailsProps) {
  const [pagina, setPagina] = useState(1)
  const consulta = useEmailsDelCliente(clienteId, pagina, POR_PAGINA)

  if (consulta.isPending) {
    return <SkeletonRows rows={4} columns={2} label="Cargando los mails…" />
  }

  if (consulta.error) {
    return (
      <Alert tone="danger" role="alert" title="No se pudieron leer los mails">
        <p>{consulta.error.message}</p>
      </Alert>
    )
  }

  const filas = consulta.data?.filas ?? []
  const total = consulta.data?.total ?? 0
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA))

  if (filas.length === 0 && pagina === 1) {
    return (
      <EmptyState
        compact
        headingLevel={3}
        icon="mail"
        title="Sin mails vinculados"
        description="Un mail aparece acá cuando la dirección de quien escribe está cargada en este cliente o en uno de sus contactos, o cuando alguien lo vincula desde Emails."
      />
    )
  }

  return (
    <div className={styles.wrap}>
      <p className={styles.meta}>
        {total === 1 ? '1 conversación' : `${total.toLocaleString('es-AR')} conversaciones`}, de la más reciente a
        la más vieja.
      </p>
      <ul className={styles.lista} aria-label="Mails del cliente">
        {filas.map((m) => (
          <li key={m.id}>
            <Link to={`/emails/${m.id}`} className={styles.fila}>
              <span className={styles.arriba}>
                <span className={m.sinLeer ? styles.asuntoNoLeido : styles.asunto}>
                  {m.asunto?.trim() || '(sin asunto)'}
                </span>
                <span className={styles.fecha}>{fechaBandeja(m.ultimoMensajeEn)}</span>
              </span>
              {m.extracto ? <span className={styles.extracto}>{m.extracto}</span> : null}
              <span className={styles.etiquetas}>
                {m.ultimaDireccion === 'in' ? (
                  <Badge tone="warning">Escribió el cliente</Badge>
                ) : m.ultimaDireccion === 'out' ? (
                  <Badge tone="neutral">Respondimos</Badge>
                ) : null}
                <Badge tone="neutral">{ETIQUETA_ESTADO[m.estado] ?? m.estado}</Badge>
                {m.cantidadMensajes > 1 ? <span className={styles.meta}>{m.cantidadMensajes} mensajes</span> : null}
                {m.tieneAdjuntos ? <span className={styles.meta}>Con adjuntos</span> : null}
                <span className={styles.meta}>{m.casilla}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {paginas > 1 ? (
        <div className={styles.paginas}>
          <Button
            variant="secondary"
            size="sm"
            disabled={pagina === 1 || consulta.isFetching}
            onClick={() => setPagina((p) => Math.max(1, p - 1))}
          >
            Más recientes
          </Button>
          <span className={styles.meta}>
            Página {pagina} de {paginas}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={pagina >= paginas || consulta.isFetching}
            onClick={() => setPagina((p) => p + 1)}
          >
            Más viejos
          </Button>
        </div>
      ) : null}
    </div>
  )
}
