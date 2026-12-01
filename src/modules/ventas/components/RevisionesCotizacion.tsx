import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/icons/Icon'
import { Dialog } from '@/components/modals/Dialog'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { compararLineas, letraRevision, type CambioDeLinea } from '../lib/revisiones'
import { listarRevisiones, nuevaRevision, type RevisionCotizacion } from '../services/revisiones'
import type { DocumentoDetalle } from '../types'
import styles from './RevisionesCotizacion.module.css'

const claveRevisiones = (quoteId: string) => ['ventas', 'cotizacion', quoteId, 'revisiones'] as const

const importe = (n: number | null, moneda: string | null) =>
  n === null ? '—' : `${moneda ?? ''} ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim()

/**
 * «Nueva revisión» (2026-12-01): cuando el cliente pide cambios, la versión
 * actual se guarda tal cual (Rev. A, B…) y la cotización sigue como la
 * siguiente, que se edita normalmente. Va en el menú «Más».
 */
export function BotonNuevaRevision({ doc, onHecho }: { doc: DocumentoDetalle; onHecho: () => void }) {
  const qc = useQueryClient()
  const [abierto, setAbierto] = useState(false)
  const actual = doc.revision ?? 0
  const crear = useMutation({
    mutationFn: () => nuevaRevision(doc.id, doc.actualizadoEn ?? null),
    onSuccess: () => {
      setAbierto(false)
      void qc.invalidateQueries({ queryKey: claveRevisiones(doc.id) })
      onHecho()
    },
  })
  return (
    <>
      <Button variant="secondary" icon={<Icon name="refresh" size={16} />} onClick={() => setAbierto(true)}>
        Nueva revisión
      </Button>
      <ConfirmDialog
        open={abierto}
        title={`¿Pasar a la Rev. ${letraRevision(actual + 1)}?`}
        description={`La versión de hoy queda guardada como Rev. ${letraRevision(actual)}, para ver después qué se había cotizado. Después editás la nueva con «Editar».`}
        confirmLabel={`Crear Rev. ${letraRevision(actual + 1)}`}
        busy={crear.isPending}
        onConfirm={() => crear.mutate()}
        onCancel={() => setAbierto(false)}
      >
        {crear.error ? <p role="alert">{crear.error.message}</p> : null}
      </ConfirmDialog>
    </>
  )
}

/**
 * Las revisiones anteriores, debajo de la cotización. Si no hay, no existe.
 * Cada una se abre con sus líneas y lo que cambió desde entonces.
 */
export function PanelRevisiones({ doc }: { doc: DocumentoDetalle }) {
  const q = useQuery({
    queryKey: claveRevisiones(doc.id),
    queryFn: () => listarRevisiones(doc.id),
    enabled: (doc.revision ?? 0) > 0,
    staleTime: 60_000,
  })
  const [abierta, setAbierta] = useState<RevisionCotizacion | null>(null)
  const revisiones = q.data ?? []
  if ((doc.revision ?? 0) === 0 || revisiones.length === 0) return null

  return (
    <section className={styles.panel} aria-label="Revisiones anteriores">
      <h2 className={styles.titulo}>Revisiones anteriores</h2>
      <ul className={styles.lista}>
        {revisiones.map((r) => (
          <li key={r.revision} className={styles.item}>
            <strong>Rev. {letraRevision(r.revision)}</strong>
            <span className={styles.chico}>guardada el {new Date(r.fecha).toLocaleDateString('es-AR')}</span>
            <span>{importe(r.total, r.moneda)}</span>
            <Button size="sm" variant="ghost" onClick={() => setAbierta(r)}>
              Ver qué cambió
            </Button>
          </li>
        ))}
      </ul>
      {abierta ? <DialogoRevision revision={abierta} doc={doc} onCerrar={() => setAbierta(null)} /> : null}
    </section>
  )
}

function DialogoRevision({ revision, doc, onCerrar }: { revision: RevisionCotizacion; doc: DocumentoDetalle; onCerrar: () => void }) {
  const cambios = compararLineas(revision.lineas, doc.lineas)
  const letra = letraRevision(revision.revision)
  const ahora = letraRevision(doc.revision ?? 0)
  return (
    <Dialog
      open
      onClose={onCerrar}
      size="lg"
      title={`${doc.numero} · Rev. ${letra}`}
      description={`Guardada el ${new Date(revision.fecha).toLocaleDateString('es-AR')} · total ${importe(revision.total, revision.moneda)} (hoy, Rev. ${ahora}: ${importe(doc.total, doc.moneda)})`}
    >
      <h3 className={styles.subtitulo}>Qué cambió hasta la Rev. {ahora}</h3>
      {cambios.length === 0 ? (
        <p className={styles.chico}>Las líneas son iguales (pudieron cambiar datos de la cabecera).</p>
      ) : (
        <ul className={styles.cambios}>
          {cambios.map((c, i) => (
            <li key={i} className={styles[c.tipo]}>
              {textoCambio(c)}
            </li>
          ))}
        </ul>
      )}

      <h3 className={styles.subtitulo}>Cómo era la Rev. {letra}</h3>
      <div className={styles.tablaScroll}>
        <table className={styles.tabla}>
          <thead>
            <tr>
              <th>Producto</th>
              <th className={styles.num}>Cant.</th>
              <th className={styles.num}>Precio</th>
              <th className={styles.num}>Desc.</th>
            </tr>
          </thead>
          <tbody>
            {revision.lineas.map((l, i) =>
              l.tipoLinea === 'chapter' ? (
                <tr key={i}>
                  <td colSpan={4} className={styles.capitulo}>
                    {l.nombre}
                  </td>
                </tr>
              ) : (
                <tr key={i} className={l.alternativa ? styles.alternativa : undefined}>
                  <td>
                    {l.sku ? <span className={styles.chico}>{l.sku} · </span> : null}
                    {l.nombre}
                    {l.alternativa ? <span className={styles.chico}> (alternativa)</span> : null}
                  </td>
                  <td className={styles.num}>{l.cantidad.toLocaleString('es-AR')}</td>
                  <td className={styles.num}>{importe(l.precioUnitario, revision.moneda)}</td>
                  <td className={styles.num}>{l.descuentoPct ? `${l.descuentoPct} %` : '—'}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </Dialog>
  )
}

function nombre(l: { sku: string | null; nombre: string | null }): string {
  return [l.sku, l.nombre].filter(Boolean).join(' · ') || 'Línea sin nombre'
}

function textoCambio(c: CambioDeLinea): string {
  if (c.tipo === 'agregada') return `Se agregó ${nombre(c.linea)}`
  if (c.tipo === 'quitada') return `Se quitó ${nombre(c.linea)}`
  return `${nombre(c.ahora)}: ${c.detalles.join(', ')}`
}
