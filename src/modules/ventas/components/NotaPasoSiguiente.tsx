import { Link } from 'react-router-dom'
import { Icon } from '@/components/icons/Icon'
import type { PasoSiguienteVenta } from '../lib/pasoSiguiente'
import styles from './NotaPasoSiguiente.module.css'

/**
 * «Paso siguiente: …» en la barra de un documento de venta (2026-12-14).
 *
 * Cuando el paso se hace en otro documento de la venta, lleva el enlace para
 * ir: una persona nueva no tiene por qué saber que se toca el circulito.
 */
export function NotaPasoSiguienteVenta({ paso }: { paso: PasoSiguienteVenta | null }) {
  if (!paso) return null
  return (
    <p className={styles.nota}>
      <Icon name={paso.listo ? 'check' : 'arrow-right'} size={16} />
      <span>
        {paso.listo ? null : <strong>Paso siguiente: </strong>}
        {paso.texto}
        {paso.destino ? (
          <Link to={paso.destino.ruta} className={styles.ir}>
            {paso.destino.rotulo} →
          </Link>
        ) : null}
      </span>
    </p>
  )
}
