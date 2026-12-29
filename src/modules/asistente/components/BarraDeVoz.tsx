import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/icons/Icon'
import type { CharlaEnVivo, FaseVoz } from '../lib/charla'
import styles from './BarraDeVoz.module.css'

const FASE: Record<FaseVoz, string> = {
  conectando: 'Conectando…',
  escuchando: 'Te escucho',
  buscando: 'Trabajando en el ERP…',
  hablando: 'Hablando · podés interrumpir',
}

/** Lo que reemplaza al cuadro de escribir mientras se habla (2026-12-29). */
export function BarraDeVoz({ charla, onTerminar }: { charla: CharlaEnVivo; onTerminar: () => void }) {
  return (
    <section className={styles.barra} aria-label="Charla por voz" data-en-llamada="">
      <span className={`${styles.punto} ${styles[charla.fase]}`} aria-hidden="true">
        <Icon name="mic" size={20} />
      </span>
      <div className={styles.texto}>
        <p className={styles.fase} role="status">
          {FASE[charla.fase]}
        </p>
        {charla.pregunta.trim() !== '' ? <p className={styles.dicho}>{charla.pregunta}</p> : null}
        {charla.respuesta.trim() !== '' ? <p className={styles.respuesta}>{charla.respuesta}</p> : null}
      </div>
      <Button variant="secondary" onClick={onTerminar}>
        Terminar
      </Button>
    </section>
  )
}
