import { TRATAMIENTOS } from '../lib/tratamientos'
import { netoDeLinea } from '../lib/lineas'
import { formatearImporte } from '../lib/formato'
import type { LineaPedidoCompra, UltimoPrecioCompra } from '../types'
import { IconButton } from '@/components/ui/IconButton'
import styles from './EditorLineas.module.css'

export type CampoLinea =
  | 'sku'
  | 'nombre'
  | 'cantidad'
  | 'precioUnitario'
  | 'descuentoPct'
  | 'tratamientoImpuesto'
  | 'tasaImpuesto'

export interface EditorLineasProps {
  lineas: readonly LineaPedidoCompra[]
  moneda: string
  /** `false` deja la tabla en sólo lectura sin cambiar el layout. */
  editable: boolean
  /** Último precio pagado por producto. Se muestra, nunca se autocompleta. */
  ultimosPrecios: ReadonlyMap<string, UltimoPrecioCompra>
  onCambiar: (lineaId: string, campo: CampoLinea, valor: string | number | null) => void
  onEliminar: (lineaId: string) => void
  onMover: (lineaId: string, direccion: -1 | 1) => void
}

function aNumero(v: string): number {
  const n = Number(v.replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

/**
 * La tabla de líneas del pedido de compra.
 *
 * Cada línea tiene su propio `id` y su `line_no`: el orden es un dato, no la
 * posición en un array. En el legacy el índice ERA la identidad, y de ahí
 * salió el `entregado[idx]` que hubo que reconstruir en Stage 2.5.
 *
 * Los campos son CONTROLADOS, como en Ventas (2026-12): cada tecla actualiza
 * la línea y el neto se recalcula mientras se escribe. Antes se guardaban al
 * salir del control (`onBlur`) y, si se escribía un precio y se tocaba
 * «Guardar cambios» sin salir del campo, el precio no viajaba: quedaba en 0.
 * El neto que se ve es una previsualización; el que vale es el del servidor.
 *
 * La columna **Precio** es el precio de COMPRA y se escribe a mano. Debajo,
 * cuando existe, aparece qué se pagó la última vez por ese producto en esta
 * misma moneda. Es un dato de un pedido confirmado, no una sugerencia
 * automática: nadie autocompleta nada.
 *
 * Al ser controlados, un cambio hecho desde la hoja de la vista previa se ve
 * acá sin más (lo que antes resolvía la `key` de la Fase 241).
 */
export function EditorLineas({
  lineas,
  moneda,
  editable,
  ultimosPrecios,
  onCambiar,
  onEliminar,
  onMover,
}: EditorLineasProps) {
  const cambiar = (l: LineaPedidoCompra, campo: CampoLinea, valor: string | number | null) =>
    onCambiar(l.id, campo, valor)

  return (
    <div className={styles.scroll}>
      <table className={styles.tabla}>
        {/* Anchos fijos como en Ventas (Fase 235): los números y la referencia
            ajustados a lo que llevan, y el producto con todo el sobrante —antes
            se cortaba en «TECNA 9370 - BAL»—. */}
        <colgroup>
          <col className={styles.colNum} />
          <col className={styles.colRef} />
          <col />
          <col className={styles.colCant} />
          <col className={styles.colPrecio} />
          <col className={styles.colDto} />
          <col className={styles.colImp} />
          <col className={styles.colNeto} />
          {editable ? <col className={styles.colAcc} /> : null}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={styles.num}>
              #
            </th>
            <th scope="col">Referencia</th>
            <th scope="col">Producto</th>
            <th scope="col" className={styles.derecha}>
              Cant.
            </th>
            <th scope="col" className={styles.derecha}>
              Precio de compra
            </th>
            <th scope="col" className={styles.derecha}>
              % Dto.
            </th>
            <th scope="col">Impuesto</th>
            <th scope="col" className={styles.derecha}>
              Neto
            </th>
            {editable ? <th scope="col" aria-label="Acciones" /> : null}
          </tr>
        </thead>
        <tbody>
          {lineas.map((l, i) => {
            const ultimo = l.productId ? ultimosPrecios.get(l.productId) : undefined
            return (
              <tr key={l.id} className={l.tipoLinea === 'chapter' ? styles.capitulo : undefined}>
                <td className={styles.num}>{l.numeroLinea}</td>

                {l.tipoLinea === 'chapter' ? (
                  <td colSpan={6}>
                    <input
                      className={styles.texto}
                      value={l.nombre ?? ''}
                      readOnly={!editable}
                      aria-label="Título del capítulo"
                      onChange={(e) => cambiar(l, 'nombre', e.target.value)}
                    />
                  </td>
                ) : (
                  <>
                    <td className={styles.cRef} data-label="Ref.">
                      <input
                        className={styles.sku}
                        value={l.sku ?? ''}
                        // El SKU de un producto del catálogo es su snapshot:
                        // no se edita, o dejaría de coincidir con el producto.
                        readOnly={!editable || l.productId !== null}
                        aria-label="Referencia"
                        onChange={(e) => cambiar(l, 'sku', e.target.value || null)}
                      />
                    </td>
                    <td className={styles.cProd}>
                      <input
                        className={styles.texto}
                        value={l.nombre ?? ''}
                        readOnly={!editable}
                        aria-label="Descripción"
                        onChange={(e) => cambiar(l, 'nombre', e.target.value || null)}
                      />
                      {l.productId === null ? (
                        <span className={styles.libre}>línea libre</span>
                      ) : null}
                      {/* Para qué venta es y cuánto va a stock (Fase 237). */}
                      {l.venta ? (
                        <span className={styles.vinculo}>
                          <span className={styles.chipVenta}>
                            {Math.min(l.venta.cantidad, l.cantidad)} para{' '}
                            {l.venta.documento ?? 'la venta'}
                          </span>
                          {l.cantidad > l.venta.cantidad ? (
                            <span className={styles.chipStock}>
                              {l.cantidad - l.venta.cantidad} para stock
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                      {/* En la tarjeta, el último precio va debajo del nombre:
                          dentro de la cajita del precio no entraba y se salía. */}
                      {ultimo ? (
                        <span
                          className={styles.ultimoTarjeta}
                          title={`${ultimo.numero} · ${ultimo.proveedor} · ${ultimo.fecha}`}
                        >
                          Última compra: {formatearImporte(ultimo.precio, moneda)} · {ultimo.numero}
                        </span>
                      ) : null}
                    </td>
                    <td className={`${styles.derecha} ${styles.cCant}`} data-label="Cant.">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        className={styles.numero}
                        value={l.cantidad}
                        readOnly={!editable}
                        aria-label="Cantidad"
                        onChange={(e) => cambiar(l, 'cantidad', aNumero(e.target.value))}
                      />
                    </td>
                    <td className={`${styles.derecha} ${styles.cPrecio}`} data-label="Precio">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        className={styles.numero}
                        value={l.precioUnitario ?? 0}
                        readOnly={!editable}
                        aria-label="Precio de compra"
                        onChange={(e) => cambiar(l, 'precioUnitario', aNumero(e.target.value))}
                      />
                      {ultimo ? (
                        <span
                          className={styles.ultimo}
                          title={`${ultimo.numero} · ${ultimo.proveedor} · ${ultimo.fecha}`}
                        >
                          última compra {formatearImporte(ultimo.precio, moneda)}
                        </span>
                      ) : null}
                    </td>
                    <td className={`${styles.derecha} ${styles.cDto}`} data-label="% Dto.">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        max="100"
                        className={styles.numero}
                        value={l.descuentoPct}
                        readOnly={!editable}
                        aria-label="Descuento"
                        onChange={(e) => cambiar(l, 'descuentoPct', aNumero(e.target.value))}
                      />
                    </td>
                    <td className={styles.cImp} data-label="Impuesto">
                      <select
                        className={styles.select}
                        value={l.tratamientoImpuesto}
                        disabled={!editable}
                        aria-label="Tratamiento de impuesto"
                        onChange={(e) => onCambiar(l.id, 'tratamientoImpuesto', e.target.value)}
                      >
                        {TRATAMIENTOS.map((t) => (
                          <option key={t.valor} value={t.valor}>
                            {t.etiqueta}
                          </option>
                        ))}
                      </select>
                      {l.tratamientoImpuesto === 'other' ? (
                        <input
                          type="number"
                          step="any"
                          min="0"
                          max="100"
                          className={styles.numero}
                          value={l.tasaImpuesto ?? ''}
                          readOnly={!editable}
                          placeholder="alícuota"
                          aria-label="Alícuota"
                          onChange={(e) =>
                            cambiar(
                              l,
                              'tasaImpuesto',
                              e.target.value === '' ? null : aNumero(e.target.value),
                            )
                          }
                        />
                      ) : null}
                    </td>
                  </>
                )}

                <td
                  className={`${styles.derecha} ${styles.cNeto}`}
                  data-label={moneda.trim() === '' ? 'Neto' : `Neto ${moneda.trim()}`}
                >
                  {/* En la tarjeta la moneda sube al rótulo («NETO USD»): en la
                      caja angosta «USD 1.261,00» no entraba en un renglón. */}
                  {l.tipoLinea === 'chapter' ? null : (
                    <>
                      {moneda.trim() !== '' ? (
                        <span className={styles.monedaNeto}>{moneda.trim()} </span>
                      ) : null}
                      {formatearImporte(netoDeLinea(l), '')}
                    </>
                  )}
                </td>

                {editable ? (
                  <td className={styles.acciones}>
                    <IconButton
                      icon="arrow-up"
                      aria-label="Subir"
                      size="sm"
                      onClick={() => onMover(l.id, -1)}
                      disabled={i === 0}
                    />
                    <IconButton
                      icon="arrow-down"
                      aria-label="Bajar"
                      size="sm"
                      onClick={() => onMover(l.id, 1)}
                      disabled={i === lineas.length - 1}
                    />
                    <IconButton
                      icon="trash"
                      aria-label="Eliminar línea"
                      size="sm"
                      variant="danger"
                      onClick={() => onEliminar(l.id)}
                    />
                  </td>
                ) : null}
              </tr>
            )
          })}
          {lineas.length === 0 ? (
            <tr>
              <td colSpan={editable ? 9 : 8} className={styles.vacio}>
                Todavía no hay líneas.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}
