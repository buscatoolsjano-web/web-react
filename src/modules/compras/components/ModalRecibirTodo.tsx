import { useState } from 'react'
import { Field } from '@/components/forms/Field'
import { Checkbox, Input, Select } from '@/components/forms/controls'
import { Alert } from '@/components/feedback/Alert'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { useDepositos } from '../hooks/useRecepciones'
import { useAccionesCompra } from '../hooks/useCadenaCompra'
import type { ResultadoRecibirTodo } from '../services/cadena'
import styles from './ModalEditarFactura.module.css'

const hoy = () => new Date().toISOString().slice(0, 10)

export interface ModalRecibirTodoProps {
  open: boolean
  pedidoId: string
  numero: string
  /** El pedido está en borrador: se confirma antes de recibir. */
  enBorrador: boolean
  /** Arranca con «armar también la factura» marcado (la compra directa). */
  facturarInicial: boolean
  onCerrar: () => void
  onHecho: (r: ResultadoRecibirTodo) => void
}

/**
 * Recibir todo lo que falta de un pedido en un paso (2026-12-14).
 *
 * Antes eran tres pantallas: armar la nota de entrega, cargar cantidades y
 * confirmarla. Acá la base arma la nota con todo lo pendiente y la confirma
 * (el stock entra). Para recibir una parte sigue estando la pantalla de
 * siempre. Con «armar también la factura» es la compra directa: queda la
 * factura en borrador con los precios del pedido, lista para registrar.
 */
export function ModalRecibirTodo({
  open,
  pedidoId,
  numero,
  enBorrador,
  facturarInicial,
  onCerrar,
  onHecho,
}: ModalRecibirTodoProps) {
  const acciones = useAccionesCompra()
  const depositos = useDepositos()
  const [deposito, setDeposito] = useState<string | null>(null)
  const [fecha, setFecha] = useState(hoy())
  const [documento, setDocumento] = useState('')
  const [facturar, setFacturar] = useState(facturarInicial)

  const [abiertoPrevio, setAbiertoPrevio] = useState(false)
  if (abiertoPrevio !== open) {
    setAbiertoPrevio(open)
    if (open) {
      setDeposito(null)
      setFecha(hoy())
      setDocumento('')
      setFacturar(facturarInicial)
    }
  }

  const lista = depositos.data ?? []
  const depositoElegido = deposito ?? lista[0]?.id ?? null

  return (
    <ConfirmDialog
      open={open}
      title={facturarInicial ? `Ya llegó todo el ${numero}` : `Recibir todo el ${numero}`}
      description={
        <>
          {enBorrador ? 'El pedido se confirma, ' : ''}
          {enBorrador ? 's' : 'S'}e arma la nota de entrega con{' '}
          <strong>todo lo que falta recibir</strong> y se confirma: el stock entra ahora. Para
          recibir sólo una parte, usá «Recibir una parte».
        </>
      }
      confirmLabel={facturar ? 'Recibir y armar la factura' : 'Recibir todo'}
      cancelLabel="Volver"
      busy={acciones.recibirTodo.isPending}
      confirmDisabled={depositoElegido === null || fecha === ''}
      onCancel={() => {
        acciones.recibirTodo.reset()
        onCerrar()
      }}
      onConfirm={() =>
        acciones.recibirTodo.mutate(
          { pedidoId, depositoId: depositoElegido, fecha, documentoProveedor: documento, facturar },
          { onSuccess: onHecho },
        )
      }
    >
      <div className={styles.form}>
        <div className={styles.grilla}>
          {lista.length > 1 ? (
            <Field label="Depósito">
              <Select value={depositoElegido ?? ''} onChange={(e) => setDeposito(e.target.value)}>
                {lista.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Fecha de llegada">
            <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </Field>
          <Field label="Nota de entrega del proveedor" optional>
            <Input value={documento} onChange={(e) => setDocumento(e.target.value)} />
          </Field>
        </div>
        <Checkbox
          label="Armar también la factura"
          help="Queda en borrador con los precios del pedido: completás el número del proveedor y la registrás."
          checked={facturar}
          onChange={(e) => setFacturar(e.target.checked)}
        />
        {lista.length === 0 && !depositos.isPending ? (
          <Alert tone="warning">
            <p>No hay ningún depósito activo para recibir la mercadería.</p>
          </Alert>
        ) : null}
        {acciones.recibirTodo.error ? (
          <Alert tone="danger" role="alert" title="No se pudo recibir">
            <p>{acciones.recibirTodo.error.message}</p>
          </Alert>
        ) : null}
      </div>
    </ConfirmDialog>
  )
}
