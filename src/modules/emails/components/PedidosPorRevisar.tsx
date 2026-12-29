import { LinkButton } from '@/components/ui/LinkButton'
import { Alert } from '@/components/feedback/Alert'
import { usePedidosPorRevisar } from '../hooks/usePedidosMail'
import styles from './Emails.module.css'

/** Arriba de la bandeja: los pedidos de cotización ya leídos. Sin ninguno, nada. */
export function PedidosPorRevisar() {
  const { data } = usePedidosPorRevisar()
  const lista = (data ?? []).filter((p) => p.hiloId !== null)
  if (lista.length === 0) return null
  return (
    <Alert
      tone="info"
      role="status"
      title={lista.length === 1 ? '1 pedido de cotización para revisar' : `${lista.length} pedidos de cotización para revisar`}
    >
      <ul className={styles.pedidos}>
        {lista.slice(0, 5).map((p) => (
          <li key={p.id} className={styles.pedido}>
            <span>
              {p.resumen ?? 'Pedido de cotización'}
              {p.renglones.length > 0 ? ` · ${p.renglones.length} ${p.renglones.length === 1 ? 'producto' : 'productos'}` : ''}
            </span>
            <LinkButton size="sm" to={`/emails/${p.hiloId}`} aria-label={`Revisar: ${p.resumen ?? 'pedido'}`}>
              Revisar
            </LinkButton>
          </li>
        ))}
      </ul>
    </Alert>
  )
}
