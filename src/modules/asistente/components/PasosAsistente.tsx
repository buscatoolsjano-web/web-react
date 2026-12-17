import { Icon } from '@/components/icons/Icon'
import type { Destino } from '../services/asistente'
import { detalleDelPaso, fraseDelPaso, type PasoVisto } from '../lib/enVivo'
import styles from './PasosAsistente.module.css'

/**
 * Lo que el Asistente va haciendo, paso por paso (2026-12-17).
 *
 * «Quiero ver en tiempo real qué es lo que hace: si tiene que ir a leer el
 * catálogo, si tiene que armar una cotización». Cada renglón es un paso real
 * —una búsqueda, una consulta a un colega, un alta—, con lo que buscó y cómo
 * terminó. Lo que abrió o creó trae su «Ver», que lleva la pantalla ahí.
 *
 * Las consultas a otro agente y lo que ese agente hizo van con sangría: se lee
 * como «le pregunté a Catálogo, y Catálogo buscó PH2».
 */
export function PasosAsistente({
  pasos,
  titulo,
  onVer,
}: {
  pasos: readonly PasoVisto[]
  /** El nombre de pantalla de un agente: «catalogo» → «Catálogo». */
  titulo: (id: string) => string
  onVer: (d: Destino) => void
}) {
  if (pasos.length === 0) return null
  return (
    <ol className={styles.lista}>
      {pasos.map((p) => {
        const detalle = detalleDelPaso(p)
        return (
          <li
            key={p.id}
            className={`${styles.paso} ${p.agente !== '' && p.agente !== 'general' ? styles.anidado : ''}`}
          >
            <span className={`${styles.marca} ${styles[p.estado]}`} aria-hidden="true">
              <Icon name={p.estado === 'hecho' ? 'check' : p.estado === 'error' ? 'alert-circle' : 'circle'} size={16} />
            </span>
            <span className={styles.texto}>
              <span className={styles.frase}>{fraseDelPaso({ clase: p.clase, nombre: p.nombre }, titulo)}</span>
              {detalle !== '' ? <span className={styles.detalle}>{detalle}</span> : null}
              {p.resumen !== '' ? (
                <span className={p.estado === 'error' ? styles.resumenError : styles.resumen}>→ {p.resumen}</span>
              ) : null}
              <span className="sr-only">
                {p.estado === 'corriendo' ? ' (en curso)' : p.estado === 'error' ? ' (falló)' : ' (listo)'}
              </span>
            </span>
            {p.destino ? (
              <button type="button" className={styles.ver} onClick={() => onVer(p.destino!)}>
                Ver
              </button>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}
