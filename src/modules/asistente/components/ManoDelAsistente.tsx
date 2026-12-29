import { createPortal } from 'react-dom'
import type { Mano } from '../lib/enPantalla'
import styles from './ManoDelAsistente.module.css'

/** Lo que el Asistente hace, a la vista: el borde encendido y su cursor (2026-12-29). */
export function ManoDelAsistente({ mano }: { mano: Mano | null }) {
  return createPortal(
    <div className={styles.capa} aria-hidden="true">
      <span className={styles.borde} />
      {mano?.marco ? (
        <span
          className={styles.marco}
          style={{ left: mano.marco.x - 6, top: mano.marco.y - 6, width: mano.marco.ancho + 12, height: mano.marco.alto + 12 }}
        />
      ) : null}
      {mano ? (
        <span className={styles.mano} style={{ transform: `translate(${mano.x}px, ${mano.y}px)` }}>
          <svg className={mano.tocando ? styles.tocando : undefined} width="26" height="26" viewBox="0 0 24 24">
            <path d="M4 2l15 11-6.6 1L16 21l-3 1.4-3.5-7L4 20z" fill="#a21caf" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
          {mano.texto !== '' ? <span className={styles.cartel}>{mano.texto}</span> : null}
        </span>
      ) : null}
    </div>,
    document.body,
  )
}
