import { useState } from 'react'
import { Textarea } from '@/components/forms/controls'
import { Alert } from '@/components/feedback/Alert'
import { Spinner } from '@/components/ui/Spinner'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import borrado from '@/components/modals/ConfirmBorrado.module.css'
import { MINIMO_MOTIVO, MOTIVOS_FRECUENTES } from '@/services/borradoTextos'
import { useDeshacerCompra, usePlanDeshacer } from '../hooks/useCadenaCompra'
import type { AccionDeshacer, PasoDeshacer } from '../services/cadena'
import styles from './ModalDeshacerCompra.module.css'

const QUE: Record<PasoDeshacer['tipo'], string> = {
  pedido: 'Pedido',
  recepcion: 'Nota de entrega',
  factura: 'Factura',
}

/** Qué le pasa a cada documento, en palabras. */
function accionEnPalabras(p: PasoDeshacer): string {
  const textos: Record<AccionDeshacer, string> = {
    descartar: 'se descarta (era un borrador)',
    anular: p.tipo === 'recepcion' ? 'se anula y devuelve el stock que sumó' : 'se anula',
    anular_y_borrar:
      p.tipo === 'recepcion' ? 'se anula (devuelve el stock) y se borra' : 'se anula y se borra',
    borrar: 'se borra',
    cancelar: 'se cancela',
    nada: 'queda como está (ya estaba anulado)',
  }
  return textos[p.accion]
}

export interface ModalDeshacerCompraProps {
  open: boolean
  pedidoId: string
  numero: string
  /** Arranca con «borrar todo» marcado (se abrió desde «Eliminar»). */
  borrarInicial: boolean
  onCerrar: () => void
  /** Después de deshacer. `borrado` dice si el pedido ya no existe. */
  onHecho: (borrado: boolean) => void
}

/**
 * Deshacer una compra entera desde su pedido (2026-12-14).
 *
 * Antes había que ir documento por documento y en el orden justo —anular la
 * factura, después la nota de entrega, después cancelar el pedido—, y una
 * factura anulada igual trababa a la nota de entrega. Acá se ve primero qué
 * le va a pasar a cada documento (la base lo simula), y se hace todo junto.
 */
export function ModalDeshacerCompra({
  open,
  pedidoId,
  numero,
  borrarInicial,
  onCerrar,
  onHecho,
}: ModalDeshacerCompraProps) {
  const ejecutar = useDeshacerCompra(pedidoId)
  const [borrar, setBorrar] = useState(borrarInicial)
  const [motivo, setMotivo] = useState('')
  // El plan lo simula la base; se pide sólo con el diálogo abierto.
  const simular = usePlanDeshacer(pedidoId, borrar, open)

  // Al abrir se limpia. Durante el render (estado derivado), no en un efecto.
  const [abiertoPrevio, setAbiertoPrevio] = useState(false)
  if (abiertoPrevio !== open) {
    setAbiertoPrevio(open)
    if (open) {
      setBorrar(borrarInicial)
      setMotivo('')
    }
  }

  const plan = simular.data
  const limpio = motivo.trim()
  const hayAlgo = plan?.pasos.some((p) => p.accion !== 'nada') ?? false
  const bloqueado = plan?.bloqueo != null
  const devuelveStock = plan?.pasos.some(
    (p) => p.tipo === 'recepcion' && (p.accion === 'anular' || p.accion === 'anular_y_borrar'),
  )

  return (
    <ConfirmDialog
      open={open}
      tone="danger"
      title={borrar ? `¿Eliminar la compra ${numero}?` : `¿Deshacer la compra ${numero}?`}
      description={
        borrar
          ? 'Se anula todo lo que salió de este pedido y después se borra. El motivo y una copia de cada documento quedan en Configuración → Borrados.'
          : 'Se anula todo lo que salió de este pedido, en el orden correcto. Los documentos quedan como anulados.'
      }
      confirmLabel={borrar ? 'Eliminar todo' : 'Deshacer la compra'}
      cancelLabel="Volver"
      busy={ejecutar.isPending}
      confirmDisabled={
        simular.isFetching || !plan || bloqueado || !hayAlgo || limpio.length < MINIMO_MOTIVO
      }
      onCancel={() => {
        ejecutar.reset()
        onCerrar()
      }}
      onConfirm={() =>
        ejecutar.mutate({ borrar, motivo: limpio }, { onSuccess: () => onHecho(borrar) })
      }
    >
      <div className={styles.caja}>
        <label className={styles.opcion}>
          <input type="checkbox" checked={borrar} onChange={(e) => setBorrar(e.target.checked)} />
          <span>
            Además, <strong>borrar</strong> los documentos (no quedan ni como anulados)
          </span>
        </label>

        {simular.isFetching && !simular.data ? (
          <p className={styles.cargando} role="status">
            <Spinner size={16} /> Viendo qué hay que deshacer…
          </p>
        ) : simular.error ? (
          <Alert tone="danger" role="alert">
            <p>{simular.error.message}</p>
          </Alert>
        ) : plan ? (
          <>
            <ul className={styles.pasos}>
              {plan.pasos.map((p) => (
                <li key={p.id} className={p.accion === 'nada' ? styles.sinCambio : undefined}>
                  <strong>
                    {QUE[p.tipo]} {p.numero}
                  </strong>{' '}
                  {accionEnPalabras(p)}
                </li>
              ))}
            </ul>
            {bloqueado ? (
              <Alert tone="warning" role="alert">
                <p>{plan.bloqueo}</p>
              </Alert>
            ) : !hayAlgo ? (
              <Alert tone="neutral">
                <p>No queda nada por deshacer. Marcá «borrar» si querés sacarlo de las listas.</p>
              </Alert>
            ) : devuelveStock ? (
              <Alert tone="info">
                <p>La mercadería recibida sale del stock.</p>
              </Alert>
            ) : null}
          </>
        ) : null}

        {ejecutar.error ? (
          <Alert tone="danger" role="alert" title="No se pudo deshacer">
            <p>{ejecutar.error.message}</p>
          </Alert>
        ) : null}

        <div className={borrado.caja}>
          <p className={borrado.pregunta}>¿Por qué? Queda registrado con tu nombre y la fecha.</p>
          <div className={borrado.motivos}>
            {MOTIVOS_FRECUENTES.map((m) => (
              <button
                key={m}
                type="button"
                className={borrado.chip}
                aria-pressed={limpio === m}
                onClick={() => setMotivo(m)}
              >
                {m}
              </button>
            ))}
          </div>
          <Textarea
            rows={2}
            value={motivo}
            aria-label="Motivo"
            placeholder="Escribí el motivo…"
            onChange={(e) => setMotivo(e.target.value)}
          />
        </div>
      </div>
    </ConfirmDialog>
  )
}
