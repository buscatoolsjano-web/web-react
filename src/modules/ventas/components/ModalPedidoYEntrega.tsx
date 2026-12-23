import { useState } from 'react'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { Alert } from '@/components/feedback/Alert'
import { Field } from '@/components/forms/Field'
import { Input, Select } from '@/components/forms/controls'
import { motivoSerieStel } from '../lib/autoridad'
import { formatearCantidad } from '../lib/formato'
import type { OpcionesPedidoYEntrega } from '../services/cotizacionAEntrega'
import type { SerieDeDocumento } from '../services/documentos'
import type { LineaDocumento } from '../types'
import styles from './ModalEntregaParcial.module.css'

export interface ModalPedidoYEntregaProps {
  lineas: readonly LineaDocumento[]
  /** Stock libre por producto; sin dato, no se avisa nada. */
  disponibilidad: ReadonlyMap<string, { libre: number }> | undefined
  seriesPedido: readonly SerieDeDocumento[]
  seriesEntrega: readonly SerieDeDocumento[]
  guardando: boolean
  error: string | null
  onConfirmar: (opciones: OpcionesPedidoYEntrega) => void
  onCerrar: () => void
}

/** Los productos que no alcanzan, sumando las líneas que repiten producto. */
function sinStock(
  lineas: readonly LineaDocumento[],
  disponibilidad: ReadonlyMap<string, { libre: number }> | undefined,
) {
  const pedido = new Map<string, { nombre: string; cantidad: number }>()
  for (const l of lineas) {
    if (!l.productId) continue
    const previo = pedido.get(l.productId)
    pedido.set(l.productId, {
      nombre: l.sku ?? l.nombre ?? 'Producto',
      cantidad: (previo?.cantidad ?? 0) + l.cantidad,
    })
  }
  return [...pedido].flatMap(([id, { nombre, cantidad }]) => {
    const libre = disponibilidad?.get(id)?.libre
    return libre !== undefined && cantidad > libre ? [{ id, nombre, cantidad, libre }] : []
  })
}

function SelectorSerie({
  etiqueta,
  series,
  valor,
  onCambiar,
}: {
  etiqueta: string
  series: readonly SerieDeDocumento[]
  valor: string
  onCambiar: (codigo: string) => void
}) {
  // Con una sola no hay qué elegir.
  if (series.length < 2) return null
  return (
    <Field label={etiqueta}>
      <Select value={valor} onChange={(e) => onCambiar(e.target.value)}>
        {series.map((x) => (
          <option key={x.codigo} value={x.codigo}>
            {x.codigo} — {x.autoridad === 'ERP' ? 'se emite desde el ERP' : 'la numera STEL'}
          </option>
        ))}
      </Select>
    </Field>
  )
}

/**
 * Pedido y nota de entrega juntos, para cuando se entrega TODO lo cotizado.
 *
 * Si se entrega una parte, el camino es el de siempre: generar el pedido y
 * elegir las cantidades ahí. Por eso acá no se editan.
 */
export function ModalPedidoYEntrega({
  lineas,
  disponibilidad,
  seriesPedido,
  seriesEntrega,
  guardando,
  error,
  onConfirmar,
  onCerrar,
}: ModalPedidoYEntregaProps) {
  const [fecha, setFecha] = useState(() => new Date().toLocaleDateString('sv-SE'))
  const inicial = (s: readonly SerieDeDocumento[]) =>
    (s.find((x) => x.esPorDefecto) ?? s[0])?.codigo ?? ''
  const [elegidaPedido, setSeriePedido] = useState('')
  const [elegidaEntrega, setSerieEntrega] = useState('')
  const seriePedido = elegidaPedido || inicial(seriesPedido)
  const serieEntrega = elegidaEntrega || inicial(seriesEntrega)

  const deStel = [
    seriesPedido.find((x) => x.codigo === seriePedido),
    seriesEntrega.find((x) => x.codigo === serieEntrega),
  ].filter((x) => x?.autoridad === 'STEL')

  // Las alternativas no pasan al pedido.
  const seEntregan = lineas.filter((l) => !l.alternativa)
  const faltantes = sinStock(seEntregan, disponibilidad)

  return (
    <ConfirmDialog
      open
      title="Pedido y nota de entrega"
      description="Se genera el pedido ya confirmado y su nota de entrega con todo lo cotizado. La nota queda en borrador: el stock se descuenta cuando la despachás."
      confirmLabel="Generar los dos"
      busy={guardando}
      confirmDisabled={deStel.length > 0 || fecha === '' || seEntregan.length === 0}
      onConfirm={() =>
        onConfirmar({
          seriePedido: seriesPedido.length > 1 ? seriePedido : null,
          serieEntrega: seriesEntrega.length > 1 ? serieEntrega : null,
          fecha,
        })
      }
      onCancel={onCerrar}
    >
      <div className={styles.cuerpo}>
        <SelectorSerie
          etiqueta="Serie del pedido"
          series={seriesPedido}
          valor={seriePedido}
          onCambiar={setSeriePedido}
        />
        <SelectorSerie
          etiqueta="Serie de la nota de entrega"
          series={seriesEntrega}
          valor={serieEntrega}
          onCambiar={setSerieEntrega}
        />
        {deStel.map((x) => (
          <p key={x!.codigo} className={styles.nota}>
            {motivoSerieStel(x!.codigo)}
          </p>
        ))}
        <Field label="Fecha de la nota de entrega" className={styles.fecha}>
          <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </Field>
        {faltantes.length > 0 ? (
          <Alert tone="warning">
            <p>
              No alcanza el stock libre:{' '}
              {faltantes
                .map(
                  (f) =>
                    `${f.nombre} (van ${formatearCantidad(f.cantidad)}, hay ${formatearCantidad(f.libre)})`,
                )
                .join(', ')}
              . Podés seguir igual, o usar «Generar pedido» y entregar una parte.
            </p>
          </Alert>
        ) : null}
        {error ? (
          <Alert tone="danger" role="alert">
            <p>{error}</p>
          </Alert>
        ) : null}
      </div>
    </ConfirmDialog>
  )
}
