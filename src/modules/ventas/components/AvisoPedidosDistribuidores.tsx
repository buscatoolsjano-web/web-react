import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/feedback/Alert'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { enSegundoPlano, META_SEGUNDO_PLANO } from '@/lib/segundoPlano'
import { pedidosDeDistribuidoresPendientes } from '../services/pedidosDistribuidores'
import styles from './AvisoPedidosDistribuidores.module.css'

const A_LA_VISTA = 5

/**
 * El aviso en el inicio cuando un distribuidor nos hizo un pedido (2026-12-01).
 *
 * Arriba de todo, como el de preventivos: es algo para hacer (confirmarlo), no
 * un número para mirar. Si no hay pedidos a confirmar, no existe. Lo ve quien
 * trabaja con pedidos de la empresa dueña; un distribuidor nunca tiene.
 */
export function AvisoPedidosDistribuidores() {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  // Sólo en la empresa que recibe pedidos (completa) y para roles internos.
  const aplica = companyId !== null && activa?.modulos == null && (activa?.esInterno ?? false)

  const q = useQuery({
    queryKey: ['ventas', companyId, 'pedidos-distribuidores-pendientes'],
    queryFn: ({ queryKey }) => enSegundoPlano(() => pedidosDeDistribuidoresPendientes(companyId!), queryKey),
    meta: META_SEGUNDO_PLANO,
    enabled: aplica,
    staleTime: 2 * 60_000,
  })

  const pedidos = q.data ?? []
  if (!aplica || pedidos.length === 0) return null

  return (
    <Alert
      tone="info"
      role="status"
      title={
        pedidos.length === 1
          ? `${pedidos[0]!.distribuidor} te hizo un pedido para confirmar`
          : `${pedidos.length} pedidos de distribuidores para confirmar`
      }
    >
      <ul className={styles.lista}>
        {pedidos.slice(0, A_LA_VISTA).map((p) => (
          <li key={p.pedidoId} className={styles.item}>
            <Link to={`/ventas/pedidos/${p.pedidoId}`}>{p.numero}</Link>
            <span>{p.distribuidor}</span>
            {p.total !== null && p.moneda ? (
              <span className={styles.monto}>
                {p.moneda} {p.total.toLocaleString('es-AR', { maximumFractionDigits: 2 })}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {pedidos.length > A_LA_VISTA ? <p className={styles.mas}>Y {pedidos.length - A_LA_VISTA} más en Pedidos.</p> : null}
    </Alert>
  )
}
