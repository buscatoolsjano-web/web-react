import { useState } from 'react'
import { Field } from '@/components/forms/Field'
import { Input, Textarea } from '@/components/forms/controls'
import { Alert } from '@/components/feedback/Alert'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { useEditarFactura } from '../hooks/useFacturas'
import type { LineaAFacturar } from '../services/facturas'
import type { FacturaDetalle, LineaFactura } from '../types'
import styles from './ModalEditarFactura.module.css'

interface LineaEditable {
  base: LineaFactura
  nombre: string
  detalle: string
  cantidad: string
  precio: string
}

const aNumero = (s: string) => Number(s.replace(',', '.'))

export interface ModalEditarFacturaProps {
  open: boolean
  factura: FacturaDetalle
  lineas: readonly LineaFactura[]
  onCerrar: () => void
}

/**
 * Editar una factura de proveedor (2026-12-14).
 *
 * En **borrador** se edita todo lo que se carga a mano: número del proveedor,
 * fechas, condición de pago, notas, y de cada línea el nombre, la
 * descripción, la cantidad y el precio. **Registrada**, sólo lo que no es
 * contable —número del proveedor, vencimiento, condición de pago y notas—:
 * es lo que suele faltar cuando llega el papel. Lo impone el trigger
 * `app.proteger_factura_registrada()`, no este formulario.
 */
export function ModalEditarFactura({ open, factura, lineas, onCerrar }: ModalEditarFacturaProps) {
  const acciones = useEditarFactura(factura.id)
  const borrador = factura.estado === 'draft'

  const [numeroProveedor, setNumeroProveedor] = useState('')
  const [fecha, setFecha] = useState('')
  const [vencimiento, setVencimiento] = useState('')
  const [tipoCambio, setTipoCambio] = useState('')
  const [formaPago, setFormaPago] = useState('')
  const [notas, setNotas] = useState('')
  const [filas, setFilas] = useState<LineaEditable[]>([])
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  // Al abrir se carga lo guardado. Durante el render (estado derivado).
  const [abiertoPrevio, setAbiertoPrevio] = useState(false)
  if (abiertoPrevio !== open) {
    setAbiertoPrevio(open)
    if (open) {
      setNumeroProveedor(factura.numeroProveedor ?? '')
      setFecha(factura.fecha)
      setVencimiento(factura.vencimiento ?? '')
      setTipoCambio(factura.tipoCambio === null ? '' : String(factura.tipoCambio))
      setFormaPago(factura.formaPago ?? '')
      setNotas(factura.notas ?? '')
      setFilas(
        lineas.map((l) => ({
          base: l,
          nombre: l.descripcion ?? '',
          detalle: l.detalle ?? '',
          cantidad: String(l.cantidad),
          precio: String(l.precioUnitario),
        })),
      )
      setError(null)
    }
  }

  const cambiarFila = (i: number, cambios: Partial<LineaEditable>) =>
    setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, ...cambios } : f)))

  const problemas: string[] = []
  if (borrador) {
    if (fecha === '') problemas.push('La fecha es obligatoria.')
    if (filas.some((f) => !(aNumero(f.cantidad) > 0)))
      problemas.push('Cada línea necesita una cantidad mayor a cero.')
    if (filas.some((f) => !(aNumero(f.precio) >= 0))) problemas.push('Revisá los precios.')
    if (filas.some((f) => f.nombre.trim() === '')) problemas.push('Cada línea necesita un nombre.')
  }

  const guardar = async () => {
    setError(null)
    setGuardando(true)
    try {
      if (borrador) {
        await acciones.cabecera.mutateAsync({
          proveedorId: factura.proveedorId,
          numeroProveedor,
          moneda: factura.moneda,
          tipoCambio,
          fecha,
          vencimiento,
          formaPago,
          notas,
        })
        await acciones.lineas.mutateAsync(
          filas.map((f): LineaAFacturar => ({
            goodsReceiptLineId: f.base.goodsReceiptLineId,
            purchaseOrderLineId: f.base.purchaseOrderLineId,
            productId: f.base.productId,
            sku: f.base.sku,
            descripcion: f.nombre,
            detalle: f.detalle,
            cantidad: aNumero(f.cantidad),
            precioUnitario: aNumero(f.precio),
            descuentoPct: f.base.descuentoPct,
            tratamientoImpuesto: f.base.tratamientoImpuesto,
            tasaImpuesto: f.base.tasaImpuesto,
          })),
        )
      } else {
        await acciones.datos.mutateAsync({ numeroProveedor, vencimiento, formaPago, notas })
      }
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      title={`Editar la factura ${factura.numero}`}
      description={
        borrador
          ? 'Está en borrador: se puede cambiar todo lo que se cargó a mano.'
          : 'Está registrada: se pueden completar los datos que no cambian importes.'
      }
      confirmLabel="Guardar"
      cancelLabel="Volver"
      busy={guardando}
      confirmDisabled={problemas.length > 0}
      onCancel={onCerrar}
      onConfirm={() => void guardar()}
    >
      <div className={styles.form}>
        <div className={styles.grilla}>
          <Field label="Número del proveedor">
            <Input value={numeroProveedor} onChange={(e) => setNumeroProveedor(e.target.value)} />
          </Field>
          {borrador ? (
            <Field label="Fecha" required>
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </Field>
          ) : null}
          <Field label="Vencimiento">
            <Input
              type="date"
              value={vencimiento}
              onChange={(e) => setVencimiento(e.target.value)}
            />
          </Field>
          {borrador ? (
            <Field label="Tipo de cambio">
              <Input
                inputMode="decimal"
                value={tipoCambio}
                onChange={(e) => setTipoCambio(e.target.value)}
              />
            </Field>
          ) : null}
          <Field label="Condición de pago">
            <Input value={formaPago} onChange={(e) => setFormaPago(e.target.value)} />
          </Field>
        </div>
        <Field label="Notas">
          <Textarea rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} />
        </Field>

        {borrador ? (
          <div className={styles.lineas}>
            {filas.map((f, i) => (
              <fieldset key={f.base.id} className={styles.linea}>
                <legend>
                  Línea {f.base.numeroLinea}
                  {f.base.sku ? ` · ${f.base.sku}` : ''}
                </legend>
                <Input
                  aria-label={`Nombre de la línea ${f.base.numeroLinea}`}
                  value={f.nombre}
                  placeholder="Nombre"
                  onChange={(e) => cambiarFila(i, { nombre: e.target.value })}
                />
                <Textarea
                  rows={2}
                  aria-label={`Descripción de la línea ${f.base.numeroLinea}`}
                  value={f.detalle}
                  placeholder="Descripción (opcional)"
                  onChange={(e) => cambiarFila(i, { detalle: e.target.value })}
                />
                <div className={styles.numeros}>
                  <Field label="Cantidad">
                    <Input
                      inputMode="decimal"
                      value={f.cantidad}
                      onChange={(e) => cambiarFila(i, { cantidad: e.target.value })}
                    />
                  </Field>
                  <Field label={`Precio (${factura.moneda})`}>
                    <Input
                      inputMode="decimal"
                      value={f.precio}
                      onChange={(e) => cambiarFila(i, { precio: e.target.value })}
                    />
                  </Field>
                </div>
              </fieldset>
            ))}
          </div>
        ) : null}

        {problemas.length > 0 ? (
          <Alert tone="warning">
            <ul>
              {problemas.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {error ? (
          <Alert tone="danger" role="alert" title="No se pudo guardar">
            <p>{error}</p>
          </Alert>
        ) : null}
      </div>
    </ConfirmDialog>
  )
}
