import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/icons/Icon'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { Field } from '@/components/forms/Field'
import { Input } from '@/components/forms/controls'
import { etiquetaCondicionIva } from '@/modules/clientes/lib/condicionIva'
import { ModalImpresionFactura } from '../components/ModalImpresionFactura'
import { PageHeader } from '@/components/layout/PageHeader'
import doc from '@/components/document/Document.module.css'
import { ActionBar } from '@/components/document/ActionBar'
import { DocSection } from '@/components/document/DocSection'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { ResponsiveTable } from '@/components/tables/ResponsiveTable'
import type { Column } from '@/components/tables/types'
import { Badge } from '@/components/ui/Badge'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { useAccionesFactura, useFacturaVenta } from '../hooks/useFacturasVenta'
import { useCadenaDocumento } from '../hooks/useDocumentos'
import { cadenaVacia } from '../lib/cadena'
import { CadenaDocumento } from '../components/CadenaDocumento'
import { NotaPasoSiguienteVenta } from '../components/NotaPasoSiguiente'
import { pasoSiguienteVenta } from '../lib/pasoSiguiente'
import { formatearCantidad, formatearFecha, formatearImporte } from '../lib/formato'
import type { LineaFactura } from '../services/facturas'

const ESTADO: Record<string, { texto: string; tono: 'neutral' | 'info' | 'success' | 'danger' }> = {
  draft: { texto: 'Borrador', tono: 'neutral' },
  issued: { texto: 'Emitida', tono: 'info' },
  paid: { texto: 'Cobrada', tono: 'success' },
  cancelled: { texto: 'Anulada', tono: 'danger' },
}

function columnas(moneda: string): Column<LineaFactura>[] {
  return [
    { key: 'sku', header: 'Ref.', width: '130px' },
    { key: 'nombre', header: 'Producto', mobile: 'title' },
    {
      key: 'cantidad',
      header: 'Uds.',
      align: 'right',
      width: '90px',
      render: (l) => formatearCantidad(l.cantidad),
    },
    {
      key: 'precio',
      header: 'Precio',
      align: 'right',
      width: '130px',
      render: (l) => formatearImporte(l.precioUnitario, moneda),
    },
    {
      key: 'descuento',
      header: '% Dto.',
      align: 'right',
      width: '90px',
      hideBelow: 'lg',
      render: (l) => (l.descuentoPct > 0 ? `${l.descuentoPct} %` : '—'),
    },
    {
      key: 'subtotal',
      header: 'Subtotal',
      align: 'right',
      width: '140px',
      render: (l) =>
        formatearImporte(l.cantidad * l.precioUnitario * (1 - l.descuentoPct / 100), moneda),
    },
  ]
}

/**
 * Una factura de venta (Fase 29 · E7).
 *
 * De sólo lectura por ahora, y a propósito: la factura se emite desde el
 * pedido y el número fiscal lo pone AFIP por Tango. Editarla acá daría la
 * impresión de que este documento manda, y no manda.
 */
export function FacturaVentaDetallePage() {
  const { id } = useParams<{ id: string }>()
  const factura = useFacturaVenta(id)
  const acciones = useAccionesFactura(id ?? '')
  const navegar = useNavigate()
  // Qué diálogo está abierto: imprimir, cargar el número fiscal, anular o cobrar.
  const [abierto, setAbierto] = useState<null | 'imprimir' | 'emitir' | 'anular' | 'cobrar'>(null)
  const [numeroFiscal, setNumeroFiscal] = useState('')
  const [fechaFiscal, setFechaFiscal] = useState('')

  /**
   * El circuito se pide por el PEDIDO, no por la factura (Fase 29 · E17).
   *
   * `cadena_de_documento` recibe cotización, pedido o remito: la factura no es
   * una entrada válida. Pero toda factura sale de un pedido y lo guarda en
   * `order_id`, y la cadena de ese pedido ya trae los cuatro pasos —incluida
   * esta misma factura—. Así se muestra el circuito real sin tocar la RPC.
   *
   * El hook va antes de los `return` tempranos porque es un hook: no puede
   * quedar detrás de un `if`.
   */
  const cadena = useCadenaDocumento('pedido', factura.data?.pedidoId ?? undefined)

  if (factura.isPending) {
    return (
      <div className={doc.listado}>
        <PageHeader title="Factura" />
        <SkeletonRows rows={6} columns={3} label="Cargando la factura…" />
      </div>
    )
  }

  if (factura.error) {
    return (
      <div className={doc.listado}>
        <PageHeader title="Factura" />
        <ErrorState
          title="No se pudo leer la factura."
          description={factura.error.message}
          onRetry={() => void factura.refetch()}
          retrying={factura.isFetching}
        />
      </div>
    )
  }

  const f = factura.data
  if (!f) {
    return (
      <div className={doc.listado}>
        <PageHeader title="Factura" />
        <EmptyState
          icon="inbox"
          title="Esa factura no existe"
          description="Puede que la hayan anulado, o que el enlace esté viejo."
        />
      </div>
    )
  }

  const estado = ESTADO[f.estado] ?? { texto: f.estado, tono: 'neutral' as const }
  /* Qué sigue con la venta, dicho en palabras (2026-12-14). */
  const pasoVenta = cadena.data ? pasoSiguienteVenta('factura', f.estado, cadena.data) : null

  return (
    <div className={doc.listado}>
      <PageHeader
        title={f.numero}
        subtitle={`${f.cliente} · ${formatearFecha(f.fecha)}`}
        actions={<Badge tone={estado.tono}>{estado.texto}</Badge>}
      />

      <ActionBar
        volver={{ to: '/ventas/facturas', label: 'Facturas' }}
        titulo={f.numero}
        primary={
          f.estado === 'draft' ? (
            <Button icon={<Icon name="check" size={16} />} onClick={() => { setNumeroFiscal(''); setFechaFiscal(f.fecha); acciones.emitir.reset(); setAbierto('emitir') }}>
              Cargar número fiscal
            </Button>
          ) : f.estado === 'issued' ? (
            <Button icon={<Icon name="check" size={16} />} onClick={() => { acciones.cobrar.reset(); setAbierto('cobrar') }}>
              Marcar cobrada
            </Button>
          ) : null
        }
        secondary={
          <>
            <Button variant="secondary" icon={<Icon name="printer" size={16} />} onClick={() => setAbierto('imprimir')}>
              Ver / Imprimir
            </Button>
            {f.estado === 'draft' ? (
              <Button variant="ghost" onClick={() => { acciones.anular.reset(); setAbierto('anular') }}>
                Anular borrador
              </Button>
            ) : null}
          </>
        }
        /* Si la factura no tuviera pedido —hoy no pasa, pero la columna
           admite null— la cadena no llega. Se arma una con esta factura
           adentro: decir «Factura: todavía no existe» parado ENCIMA de la
           factura sería mentira. */
        pasos={
          <CadenaDocumento
            cadena={
              cadena.data ?? {
                ...cadenaVacia(),
                factura: { id: f.id, numero: f.numero, estado: f.estado, cuantos: 1 },
              }
            }
            actual="factura"
          />
        }
        note={<NotaPasoSiguienteVenta paso={pasoVenta} />}
      />

      {/* Mientras no esté la API, toda factura vive sólo en el ERP. Decirlo
          acá evita que alguien la mande creyendo que es el comprobante. */}
      {f.numeroExterno === null ? (
        <Alert tone="info" role="status" title="Todavía no está en Tango">
          <p>
            Esta factura existe sólo en el ERP y su número es interno. El comprobante fiscal lo
            emite AFIP a través de Tango Factura.
          </p>
        </Alert>
      ) : null}

      <DocSection title="Datos de la factura">
        <dl className={doc.datos}>
          <div>
            <dt>Cliente</dt>
            <dd>{f.cliente}</dd>
          </div>
          <div>
            <dt>Fecha</dt>
            <dd>{formatearFecha(f.fecha)}</dd>
          </div>
          <div>
            <dt>Pedido de origen</dt>
            <dd>
              {f.pedidoId && f.pedidoNumero ? (
                <Link to={`/ventas/pedidos/${f.pedidoId}`} className={doc.enlace}>
                  {f.pedidoNumero}
                </Link>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt>Nº en Tango</dt>
            <dd>{f.numeroExterno ?? 'Sin replicar'}</dd>
          </div>
          {f.numeroInterno ? (
            <div>
              <dt>Nº interno</dt>
              <dd>{f.numeroInterno}</dd>
            </div>
          ) : null}
          <div>
            <dt>Vencimiento</dt>
            <dd>{f.vencimiento ? formatearFecha(f.vencimiento) : 'Sin vencimiento (la forma de pago no dice días)'}</dd>
          </div>
          <div>
            <dt>Condición IVA del cliente</dt>
            <dd>{etiquetaCondicionIva(f.clienteCondicionIva) ?? 'Sin cargar'}</dd>
          </div>
          <div>
            <dt>CUIT</dt>
            <dd>{f.clienteCuit ?? 'Sin cargar'}</dd>
          </div>
        </dl>
      </DocSection>

      {abierto === 'imprimir' ? <ModalImpresionFactura factura={f} onCerrar={() => setAbierto(null)} /> : null}

      <ConfirmDialog
        open={abierto === 'emitir'}
        title="Cargar el número fiscal"
        description="Emití la factura en Tango y cargá acá el número que te dio AFIP. Queda como emitida y deja de ser un borrador."
        confirmLabel="Marcar emitida"
        busy={acciones.emitir.isPending}
        confirmDisabled={numeroFiscal.trim() === ''}
        onCancel={() => setAbierto(null)}
        onConfirm={() =>
          acciones.emitir.mutate(
            { numero: numeroFiscal.trim(), fecha: fechaFiscal || null },
            { onSuccess: () => setAbierto(null) },
          )
        }
      >
        <Field label="Número fiscal" required help="Como figura en el comprobante, por ejemplo A-0001-00001234.">
          <Input value={numeroFiscal} onChange={(e) => setNumeroFiscal(e.target.value)} autoFocus />
        </Field>
        <Field label="Fecha de emisión">
          <Input type="date" value={fechaFiscal} onChange={(e) => setFechaFiscal(e.target.value)} />
        </Field>
        {acciones.emitir.error ? (
          <Alert tone="danger" role="alert">
            <p>{acciones.emitir.error.message}</p>
          </Alert>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={abierto === 'anular'}
        tone="danger"
        title={`¿Anular el borrador ${f.numero}?`}
        description="Se borra el borrador y el pedido vuelve a quedar para facturar. Una factura ya emitida no se anula acá: lleva nota de crédito."
        confirmLabel="Anular borrador"
        busy={acciones.anular.isPending}
        onCancel={() => setAbierto(null)}
        onConfirm={() =>
          acciones.anular.mutate(undefined, {
            onSuccess: (r) => void navegar(r.pedidoId ? `/ventas/pedidos/${r.pedidoId}` : '/ventas/facturas', { replace: true }),
          })
        }
      >
        {acciones.anular.error ? (
          <Alert tone="danger" role="alert">
            <p>{acciones.anular.error.message}</p>
          </Alert>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={abierto === 'cobrar'}
        title={`¿Marcar cobrada ${f.numero}?`}
        description={`Por ${formatearImporte(f.total, f.moneda)}. El pedido queda como pagado.`}
        confirmLabel="Marcar cobrada"
        busy={acciones.cobrar.isPending}
        onCancel={() => setAbierto(null)}
        onConfirm={() => acciones.cobrar.mutate(undefined, { onSuccess: () => setAbierto(null) })}
      >
        {acciones.cobrar.error ? (
          <Alert tone="danger" role="alert">
            <p>{acciones.cobrar.error.message}</p>
          </Alert>
        ) : null}
      </ConfirmDialog>

      <DocSection title="Líneas">
        <ResponsiveTable
          columns={columnas(f.moneda)}
          rows={f.lineas}
          rowKey={(l) => l.id}
          emptyMessage="La factura no tiene líneas."
        />
        <dl className={doc.totales}>
          <div>
            <dt>Subtotal</dt>
            <dd>{formatearImporte(f.subtotal, f.moneda)}</dd>
          </div>
          <div>
            <dt>Impuestos</dt>
            <dd>{formatearImporte(f.impuestos, f.moneda)}</dd>
          </div>
          <div>
            <dt>Total</dt>
            <dd>{formatearImporte(f.total, f.moneda)}</dd>
          </div>
        </dl>
      </DocSection>
    </div>
  )
}
