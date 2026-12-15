import { useMemo, useState } from 'react'
import { Dialog } from '@/components/modals/Dialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/forms/Field'
import { Input, Select } from '@/components/forms/controls'
import { Alert } from '@/components/feedback/Alert'
import { Spinner } from '@/components/ui/Spinner'
import { motivoSerieStel } from '../lib/autoridad'
import { formatearCantidad } from '../lib/formato'
import type { SerieDeDocumento } from '../services/documentos'
import type { LineaParaEntregar } from '../services/entregas'
import styles from './ModalEntregaParcial.module.css'

export interface ModalEntregaParcialProps {
  lineas: readonly LineaParaEntregar[]
  cargando: boolean
  guardando: boolean
  error: string | null
  /**
   * Las series de remito configuradas (Fase 19 · E5). Con una sola no se
   * ofrece nada: no hay qué elegir. Con más, el remito sale en la que se elija
   * y la de por defecto viene puesta.
   */
  series: readonly SerieDeDocumento[]
  onConfirmar: (cantidades: Map<string, number>, fecha: string, serie: string) => void
  onCerrar: () => void
}

const HOY = () => new Date().toISOString().slice(0, 10)

/**
 * Elegir qué se entrega.
 *
 * Cada fila ofrece **el pendiente real**, no la cantidad pedida: si de 100 ya
 * se entregaron 70, acá se ofrecen 30. El campo está acotado a ese pendiente
 * y el servidor lo vuelve a validar con un trigger — el legacy recortaba en
 * silencio con `Math.min`, que entrega una cantidad distinta de la pedida sin
 * decir nada.
 *
 * El stock se muestra, pero **no bloquea**: el sistema anterior descontaba sin
 * mirar el saldo y dejaba que quedara negativo. Migrar el circuito no es el
 * momento de cambiar esa regla, así que se avisa y se deja seguir.
 *
 * Fase 13: sobre `Dialog` (foco atrapado, Escape, retorno de foco). Mientras
 * se genera, no se cierra.
 */
export function ModalEntregaParcial({
  lineas,
  cargando,
  guardando,
  error,
  series,
  onConfirmar,
  onCerrar,
}: ModalEntregaParcialProps) {
  const conPendiente = useMemo(() => lineas.filter((l) => l.pendiente > 0), [lineas])
  const [cantidades, setCantidades] = useState<Map<string, number>>(new Map())
  const [fecha, setFecha] = useState(HOY)
  // La serie. Arranca SIEMPRE en la de por defecto —en Buscatools, RT, que
  // numera STEL—; a RT-ERP se llega eligiéndola.
  const [serie, setSerie] = useState('')
  const porDefecto = series.find((x) => x.esPorDefecto) ?? null
  const serieVisible = serie || porDefecto?.codigo || ''
  const serieElegida = series.find((x) => x.codigo === serieVisible) ?? null
  const serieBloquea = serieElegida?.autoridad === 'STEL'

  // Arranca con todo el pendiente cargado, que es el caso habitual: entregar
  // todo lo que falta. Ajustar hacia abajo es un caso, no el punto de partida.
  //
  // Se ajusta DURANTE el render y no en un useEffect: llamar a setState dentro
  // de un efecto provoca un render en cascada. Las líneas llegan por una
  // consulta, así que el primer render las tiene vacías y el segundo ya no.
  const [lineasPrevias, setLineasPrevias] = useState(conPendiente)
  if (lineasPrevias !== conPendiente) {
    setLineasPrevias(conPendiente)
    setCantidades(new Map(conPendiente.map((l) => [l.orderLineId, l.pendiente])))
  }

  const poner = (id: string, valor: number, tope: number) =>
    setCantidades((m) => new Map(m).set(id, Math.max(0, Math.min(valor, tope))))

  const total = [...cantidades.values()].reduce((s, n) => s + n, 0)
  const sinStock = conPendiente.filter(
    (l) => l.stockLibre !== null && (cantidades.get(l.orderLineId) ?? 0) > l.stockLibre,
  )

  return (
    <Dialog
      open
      onClose={onCerrar}
      title="Generar nota de entrega"
      size="lg"
      busy={guardando}
      closeOnOverlay={false}
      footer={
        <>
          <Button variant="secondary" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Button>
          <Button
            loading={guardando}
            disabled={total <= 0 || conPendiente.length === 0 || serieBloquea}
            aria-describedby={serieBloquea ? 'motivo-serie-remito' : undefined}
            onClick={() => onConfirmar(cantidades, fecha, serieVisible)}
          >
            {guardando ? 'Generando…' : 'Generar nota de entrega'}
          </Button>
        </>
      }
    >
        <div className={styles.cuerpo}>
          {cargando ? (
            <p className={styles.nota} role="status">
              <Spinner size={16} /> Calculando pendientes…
            </p>
          ) : conPendiente.length === 0 ? (
            <p className={styles.nota}>
              Este pedido ya está entregado por completo: no queda nada pendiente.
            </p>
          ) : (
            <>
              {series.length > 1 ? (
                <Field
                  label="Serie de la nota de entrega"
                  className={styles.fecha}
                  help="Define qué numeración lleva la nota de entrega. Una serie que numera STEL no se puede emitir desde el ERP."
                >
                  <Select value={serieVisible} onChange={(e) => setSerie(e.target.value)}>
                    {series.map((x) => (
                      <option key={x.codigo} value={x.codigo}>
                        {x.codigo} — {x.autoridad === 'ERP' ? 'se emite desde el ERP' : 'la numera STEL'}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              {serieBloquea ? (
                <p id="motivo-serie-remito" className={styles.nota}>
                  {motivoSerieStel(serieVisible)}
                </p>
              ) : null}

              <Field label="Fecha de la nota de entrega" className={styles.fecha}>
                <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
              </Field>

              <div className={styles.scroll}>
                <table className={styles.tabla}>
                  <thead>
                    <tr>
                      <th scope="col">Referencia</th>
                      <th scope="col" className={styles.derecha}>
                        Pedido
                      </th>
                      <th scope="col" className={styles.derecha}>
                        Entregado
                      </th>
                      <th scope="col" className={styles.derecha}>
                        Pendiente
                      </th>
                      <th scope="col" className={styles.derecha}>
                        Stock libre
                      </th>
                      <th scope="col" className={styles.derecha}>
                        A entregar
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {conPendiente.map((l) => {
                      const valor = cantidades.get(l.orderLineId) ?? 0
                      const falta = l.stockLibre !== null && valor > l.stockLibre
                      return (
                        <tr key={l.orderLineId}>
                          <td>
                            <span className={styles.sku}>{l.sku ?? '—'}</span>
                            <span className={styles.nombre}>{l.nombre ?? ''}</span>
                          </td>
                          <td className={styles.derecha}>{formatearCantidad(l.pedida)}</td>
                          <td className={styles.derecha}>{formatearCantidad(l.entregada)}</td>
                          <td className={styles.derecha}>{formatearCantidad(l.pendiente)}</td>
                          <td className={styles.derecha}>
                            {l.stockLibre === null ? (
                              <span className={styles.sinDato}>sin dato</span>
                            ) : falta ? (
                              <span className={styles.alerta}>{formatearCantidad(l.stockLibre)}</span>
                            ) : (
                              formatearCantidad(l.stockLibre)
                            )}
                          </td>
                          <td className={styles.derecha}>
                            <input
                              type="number"
                              className={styles.numero}
                              min="0"
                              max={l.pendiente}
                              step="any"
                              value={valor}
                              aria-label={`Cantidad a entregar de ${l.sku ?? 'la línea'}`}
                              onChange={(e) =>
                                poner(l.orderLineId, Number(e.target.value), l.pendiente)
                              }
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {sinStock.length > 0 ? (
                <Alert tone="warning">
                  <p>
                    {sinStock.length === 1
                      ? 'Una línea supera el stock libre.'
                      : `${sinStock.length} líneas superan el stock libre.`}{' '}
                    El sistema anterior tampoco lo impedía: la nota de entrega se puede emitir igual y el
                    saldo queda en negativo.
                  </p>
                </Alert>
              ) : null}
            </>
          )}

          {error ? (
            <Alert tone="danger" role="alert">
              <p>{error}</p>
            </Alert>
          ) : null}
        </div>

    </Dialog>
  )
}
