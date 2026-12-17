import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/icons/Icon'
import { IconButton } from '@/components/ui/IconButton'
import { ChatAsistente } from '@/modules/asistente/components/ChatAsistente'
import styles from './PanelAsistente.module.css'

/**
 * El Asistente, en una columna al costado (2026-12-17; antes Fase 33/35).
 *
 * NO ES UN MODAL. Antes era un cajón con velo que dejaba la pantalla de atrás
 * inerte y se cerraba al navegar. Ahora es parte del layout, como la
 * extensión de Claude: se trabaja con la pantalla Y con el Asistente a la vez,
 * y lo que el Asistente abre —un producto, una cotización— aparece en la
 * pantalla de al lado mientras él sigue contando qué hace.
 *
 * QUEDA MONTADO AUNQUE SE CIERRE. Se esconde con `hidden` en vez de
 * desmontarse, así cerrarlo y volver a abrirlo no borra la charla. Lo único
 * que la borra es «Empezar una conversación nueva».
 */
export interface PanelAsistenteProps {
  abierto: boolean
  onCerrar: () => void
}

/** Si la pantalla sigue lo que el Asistente abre. Se recuerda por navegador. */
const LLAVE_SEGUIR = 'bt-asistente-seguir'

function leerSeguir(): boolean {
  try {
    return localStorage.getItem(LLAVE_SEGUIR) !== '0'
  } catch {
    return true
  }
}

export function PanelAsistente({ abierto, onCerrar }: PanelAsistenteProps) {
  /**
   * Empezar de cero se hace cambiando la `key`, que es la forma que React ya
   * tiene de reiniciar algo: el componente se desmonta y vuelve limpio.
   *
   * Y hace falta de verdad: el hilo ENTERO viaja en cada consulta, así que una
   * charla larga sobre otro tema se vuelve contexto que confunde —y se paga—.
   */
  const [vuelta, setVuelta] = useState(0)

  /**
   * «Seguir en pantalla»: cuando el Asistente abre o crea algo, la pantalla de
   * al lado va ahí. Se puede apagar —por ejemplo, si estás llenando un
   * formulario y no querés que te saque de él—.
   */
  const [seguir, setSeguir] = useState(leerSeguir)
  const alternarSeguir = () => {
    setSeguir((antes) => {
      try {
        localStorage.setItem(LLAVE_SEGUIR, antes ? '0' : '1')
      } catch {
        /* sin storage no se recuerda; el botón anda igual */
      }
      return !antes
    })
  }

  /* Al abrir, el foco va a la caja de la pregunta: se abre para escribir. */
  const caja = useRef<HTMLElement>(null)
  useEffect(() => {
    if (abierto) caja.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus()
  }, [abierto])

  return (
    <aside
      ref={caja}
      className={styles.panel}
      hidden={!abierto}
      aria-label="Asistente Digital"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCerrar()
      }}
    >
      <header className={styles.cabecera}>
        <span className={styles.icono} aria-hidden="true">
          <Icon name="sparkles" size={16} />
        </span>
        <div className={styles.textos}>
          <h2 className={styles.titulo}>Asistente Digital</h2>
          <p className={styles.subtitulo}>Trabaja en el ERP mientras vos seguís</p>
        </div>
        <IconButton
          icon={seguir ? 'eye' : 'eye-off'}
          aria-label={seguir ? 'La pantalla sigue al Asistente: apagar' : 'La pantalla no sigue al Asistente: prender'}
          aria-pressed={seguir}
          title={
            seguir
              ? 'Seguir en pantalla: prendido. Lo que el Asistente abre o crea se muestra a la izquierda.'
              : 'Seguir en pantalla: apagado. La pantalla de la izquierda no se mueve.'
          }
          onClick={alternarSeguir}
        />
        <IconButton
          icon="refresh"
          aria-label="Empezar una conversación nueva"
          title="Empezar una conversación nueva"
          onClick={() => setVuelta((v) => v + 1)}
        />
        <IconButton icon="x" aria-label="Cerrar el Asistente" onClick={onCerrar} />
      </header>
      <div className={styles.cuerpo}>
        <ChatAsistente key={vuelta} seguirEnPantalla={seguir} />
      </div>
    </aside>
  )
}
