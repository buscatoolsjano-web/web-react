import { useQuery } from '@tanstack/react-query'
import { Dialog } from '@/components/modals/Dialog'
import { EmptyState } from '@/components/feedback/EmptyState'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { fichaCompartida } from '../services/compartido'
import { formatearPrecio } from '../lib/formato'
import styles from './CatalogoCompartido.module.css'

/**
 * Lo propio del catálogo de un distribuidor (2026-11-30). La pantalla es la
 * MISMA que la nuestra (CatalogoPage); acá sólo viven las dos piezas que cambian:
 * la celda de precio y la ficha del producto.
 */

/** PVP sugerido (grande) y lo que le cuesta a él (chico, debajo). */
export function PrecioDistribuidor({ pvp, costo, moneda }: { pvp: number | null; costo: number | null; moneda: string | null }) {
  return (
    <span className={styles.precios}>
      <span className={styles.precio}>{pvp === null ? 'Consultar' : formatearPrecio(pvp, moneda)}</span>
      {costo !== null ? <span className={styles.costo}>Tu costo {formatearPrecio(costo, moneda)}</span> : null}
    </span>
  )
}

/**
 * La ficha de un producto compartido: fotos, descripción, características, su
 * costo y el PVP sugerido. Nunca los costos del proveedor ni su stock.
 */
export function FichaCompartida({ companyId, productId, onCerrar }: { companyId: string; productId: string; onCerrar: () => void }) {
  const q = useQuery({
    queryKey: ['catalogo-compartido', companyId, 'ficha', productId],
    queryFn: () => fichaCompartida(companyId, productId),
    staleTime: 5 * 60_000,
  })
  const f = q.data
  return (
    <Dialog
      open
      onClose={onCerrar}
      size="lg"
      title={f ? f.nombre : 'Producto'}
      description={f ? `${f.sku}${f.marca ? ` · ${f.marca.nombre}` : ''}` : undefined}
    >
      {q.isPending ? (
        <SkeletonRows rows={4} columns={2} label="Cargando el producto…" />
      ) : !f ? (
        <EmptyState icon="package" title="Este producto ya no está disponible" compact />
      ) : (
        <div className={styles.ficha}>
          {f.imagenes.length > 0 ? (
            <div className={styles.fotos}>
              {f.imagenes.map((url) => (
                <img key={url} src={url} alt="" loading="lazy" />
              ))}
            </div>
          ) : null}
          <dl className={styles.preciosFicha}>
            <div>
              <dt>PVP sugerido</dt>
              <dd className={styles.precio}>{f.pvp === null ? 'Consultar' : formatearPrecio(f.pvp, f.moneda)}</dd>
            </div>
            <div>
              <dt>Tu costo</dt>
              <dd>{f.precio === null ? 'Consultar' : formatearPrecio(f.precio, f.moneda)}</dd>
            </div>
          </dl>
          {f.descripcion ? <p>{f.descripcion}</p> : null}
          {f.atributos.length > 0 ? (
            <dl className={styles.atributos}>
              {f.atributos.map((a) => (
                <div key={a.etiqueta}>
                  <dt>{a.etiqueta}</dt>
                  <dd>
                    {a.valor}
                    {a.unidad ? ` ${a.unidad}` : ''}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {f.descripcionLarga ? <p className={styles.larga}>{f.descripcionLarga}</p> : null}
        </div>
      )}
    </Dialog>
  )
}
