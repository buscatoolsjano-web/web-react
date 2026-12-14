import { Link } from 'react-router-dom'
import { cx } from '@/utils/cx'
import { Icon } from '@/components/icons/Icon'
import styles from '@/modules/ventas/components/CadenaDocumento.module.css'
import type { CadenaCompra as Cadena, EslabonCompra, TipoDocumentoCompra } from '../services/cadena'
import type { PasoSiguiente } from '../lib/pasoSiguiente'
import propios from './CadenaCompra.module.css'

const PASOS: { tipo: TipoDocumentoCompra; nombre: string; emoji: string; ruta: string }[] = [
  { tipo: 'pedido', nombre: 'Pedido', emoji: '📋', ruta: '/compras/pedidos' },
  { tipo: 'recepcion', nombre: 'Nota de entrega', emoji: '📦', ruta: '/compras/recepciones' },
  { tipo: 'factura', nombre: 'Factura', emoji: '🧾', ruta: '/compras/facturas' },
]

/** El documento que representa el paso: el vivo más reciente; si no hay, el último. */
function principal(docs: readonly EslabonCompra[]): EslabonCompra | null {
  const vivos = docs.filter((d) => d.estado !== 'cancelled')
  return vivos.at(-1) ?? docs.at(-1) ?? null
}

export interface CadenaCompraProps {
  cadena: Cadena
  /** En qué paso está parado el usuario. */
  actual: TipoDocumentoCompra
  /** El paso siguiente: si cae en un paso que todavía no existe, ese círculo lo ofrece. */
  siguiente: PasoSiguiente | null
}

/**
 * La cadena de la compra: pedido → nota de entrega → factura (2026-12-14).
 *
 * La misma barra que en Ventas (mismos estilos), con tres pasos. Cada círculo
 * lleva al documento; el que todavía no existe y es el paso siguiente se
 * ofrece con un «+».
 */
export function CadenaCompra({ cadena, actual, siguiente }: CadenaCompraProps) {
  const docs: Record<TipoDocumentoCompra, EslabonCompra | null> = {
    pedido: cadena.pedido,
    recepcion: principal(cadena.recepciones),
    factura: principal(cadena.facturas),
  }
  const cuantos: Record<TipoDocumentoCompra, number> = {
    pedido: cadena.pedido ? 1 : 0,
    recepcion: cadena.recepciones.length,
    factura: cadena.facturas.length,
  }
  const generable: Partial<Record<TipoDocumentoCompra, string>> = {}
  if (siguiente?.destino && siguiente.tipo === 'recibir') generable.recepcion = siguiente.destino
  if (siguiente?.destino && siguiente.tipo === 'facturar') generable.factura = siguiente.destino

  return (
    <nav className={styles.cadena} aria-label="Circuito de la compra">
      <ol className={styles.pasos}>
        {PASOS.map(({ tipo, nombre, emoji, ruta }) => {
          const doc = docs[tipo]
          const esActual = tipo === actual
          const anulado = doc?.estado === 'cancelled'
          const crear = doc ? null : (generable[tipo] ?? null)
          const descripcion = doc
            ? `${nombre} ${doc.numero}${cuantos[tipo] > 1 ? ` y ${cuantos[tipo] - 1} más` : ''}${anulado ? ' (anulado)' : ''}`
            : crear
              ? `Generar ${nombre.toLowerCase()}`
              : `${nombre}: todavía no existe`
          const clases = cx(
            styles.circulo,
            doc && !anulado && styles.hecho,
            esActual && styles.actual,
            !doc && !crear && !esActual && styles.pendiente,
            anulado && propios.anulado,
          )
          const cara = (
            <>
              <span className={styles.emoji} aria-hidden="true">
                {emoji}
              </span>
              <span className="sr-only">{descripcion}</span>
            </>
          )
          return (
            <li key={tipo} className={cx(styles.paso, doc && !anulado && styles.pasoHecho)}>
              {doc && !esActual ? (
                <Link to={`${ruta}/${doc.id}`} className={clases} title={descripcion}>
                  {cara}
                </Link>
              ) : crear ? (
                <Link to={crear} className={cx(clases, styles.generable)} title={descripcion}>
                  {cara}
                  <span className={styles.mas} aria-hidden="true">
                    +
                  </span>
                </Link>
              ) : (
                <span
                  className={clases}
                  title={descripcion}
                  aria-current={esActual ? 'step' : undefined}
                >
                  {cara}
                </span>
              )}
              <span className={styles.rotulo} aria-hidden="true">
                {nombre}
              </span>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** La frase del paso siguiente, para la nota de la barra de acciones. */
export function NotaPasoSiguiente({ paso }: { paso: PasoSiguiente | null }) {
  if (!paso || paso.tipo === 'cancelado') return null
  return (
    <p className={propios.nota}>
      <Icon name={paso.tipo === 'listo' ? 'check' : 'arrow-right'} size={16} />
      <span>
        {paso.tipo === 'listo' ? null : <strong>Paso siguiente: </strong>}
        {paso.texto}
      </span>
    </p>
  )
}
