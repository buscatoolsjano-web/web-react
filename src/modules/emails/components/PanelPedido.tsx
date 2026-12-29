import { useId } from 'react'
import { Link } from 'react-router-dom'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { escribeVentas } from '@/modules/ventas/lib/permisos'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { LinkButton } from '@/components/ui/LinkButton'
import { Spinner } from '@/components/ui/Spinner'
import { useDecidirPedido, useLeerMail, usePedidoDelHilo } from '../hooks/usePedidosMail'
import { rutaPedido } from '../lib/formato'
import type { PedidoMail } from '../services/pedidos'
import type { EstadoHilo, HiloIndice } from '../types'
import styles from './Emails.module.css'

export interface PanelPedidoProps {
  hilo: HiloIndice
  estado: EstadoHilo | undefined
  /** El hilo es de MI casilla: la única que hoy lee la IA. */
  casillaPropia: boolean
}

/**
 * Lo que pide el mail, ya buscado en el catálogo (2026-12-28).
 *
 * Es para revisar: «Revisar y crear» abre la cotización nueva con todo
 * cargado, y ahí se corrige y se crea. Acá no se crea ni se manda nada.
 */
export function PanelPedido({ hilo, estado, casillaPropia }: PanelPedidoProps) {
  const id = useId()
  const { activa } = useEmpresa()
  const pedido = usePedidoDelHilo(hilo)
  const leer = useLeerMail(hilo)
  const decidir = useDecidirPedido()
  const p = pedido.data ?? null

  if (pedido.isPending || pedido.isError || !escribeVentas(activa?.rol)) return null
  // En una casilla que la IA no lee, sin nada leído no hay qué mostrar.
  if (!casillaPropia && p === null) return null

  const leyendo = leer.isPending || p?.estado === 'leyendo'
  const botonLeer = (etiqueta: string, variante: 'secondary' | 'ghost' = 'secondary') =>
    casillaPropia ? (
      <Button variant={variante} size="sm" className={styles.botonInicio} onClick={() => leer.mutate()}>
        {etiqueta}
      </Button>
    ) : null

  return (
    <section className={styles.panel} aria-labelledby={id}>
      <h2 id={id} className={styles.panelTitulo}>
        Pedido de cotización
      </h2>
      {leyendo ? (
        <p className={styles.cargandoTexto} role="status">
          <Spinner size={16} />
          Leyendo el mail…
        </p>
      ) : p === null ? (
        botonLeer('Leer con IA')
      ) : p.estado === 'listo' ? (
        <>
          <Propuesta p={p} />
          <LinkButton
            variant="primary"
            size="sm"
            className={styles.botonInicio}
            to={rutaPedido(p.id, estado?.clienteId ?? null, hilo.asunto, estado?.contactoId)}
          >
            Revisar y crear
          </LinkButton>
          <div className={styles.accionesPedido}>
            {botonLeer('Volver a leer', 'ghost')}
            <Button
              variant="ghost"
              size="sm"
              loading={decidir.isPending}
              onClick={() => decidir.mutate({ id: p.id, accion: 'descartar' })}
            >
              Descartar
            </Button>
          </div>
        </>
      ) : p.estado === 'cotizado' ? (
        p.cotizacionId ? (
          <Link to={`/ventas/cotizaciones/${p.cotizacionId}`} className={styles.enlace}>
            Ver la cotización
          </Link>
        ) : (
          <p className={styles.nota}>Ya se cotizó.</p>
        )
      ) : p.estado === 'descartado' ? (
        <Button
          variant="ghost"
          size="sm"
          className={styles.botonInicio}
          loading={decidir.isPending}
          onClick={() => decidir.mutate({ id: p.id, accion: 'recuperar' })}
        >
          Recuperar el descartado
        </Button>
      ) : (
        <>
          <p className={styles.nota}>{p.estado === 'error' ? (p.error ?? 'No se pudo leer.') : 'No parece un pedido.'}</p>
          {botonLeer('Volver a leer')}
        </>
      )}
      {(leer.error ?? decidir.error) ? (
        <p className={styles.errorTexto} role="alert">
          {(leer.error ?? decidir.error)?.message}
        </p>
      ) : null}
    </section>
  )
}

function Propuesta({ p }: { p: PedidoMail }) {
  return (
    <>
      {p.resumen ? <p className={styles.nota}>{p.resumen}</p> : null}
      {p.renglones.length === 0 ? (
        <p className={styles.nota}>No dice qué productos.</p>
      ) : (
        <ul className={styles.sugerencias} aria-label="Productos pedidos">
          {p.renglones.map((r, i) => (
            <li key={i} className={styles.sugerencia}>
              <span className={styles.sugerenciaTexto}>
                <span className={styles.sugerenciaNombre}>
                  {r.cantidad} × {r.sku ?? r.codigo ?? r.descripcion}
                  {r.productId ? null : <Badge tone="warning">Sin reconocer</Badge>}
                  {r.sinCantidad ? <Badge tone="neutral">Sin cantidad</Badge> : null}
                </span>
                {/* Lo que escribieron, siempre: es contra lo que se revisa. */}
                <span className={styles.nota}>{r.nombre ? `${r.nombre} · pidió: ${r.descripcion}` : r.descripcion}</span>
                {r.opciones.length > 0 ? (
                  <span className={styles.nota}>Puede ser: {r.opciones.map((o) => o.sku).join(', ')}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {p.avisos.map((a) => (
        <p key={a} className={styles.errorTexto}>
          {a}
        </p>
      ))}
    </>
  )
}
