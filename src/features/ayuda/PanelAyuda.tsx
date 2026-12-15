import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CajonDerecho } from '@/components/modals/CajonDerecho'
import { manualDe, terminosEn } from '../../../supabase/functions/_shared/manual'
import styles from './PanelAyuda.module.css'

/**
 * La ayuda de la pantalla en la que estás (2026-12-15).
 *
 * Se abre con el «?» del encabezado y dice dos cosas: para qué sirve esta
 * pantalla y cómo se hace lo principal, paso por paso. El texto sale del
 * manual (`supabase/functions/_shared/manual.ts`), el mismo que lee el
 * Asistente: lo que dice el «?» y lo que contesta el Asistente no se pueden
 * contradecir.
 *
 * Es un cajón a la derecha y no una página porque se lee MIENTRAS se mira la
 * pantalla: los pasos nombran botones que están ahí atrás.
 */
export function PanelAyuda({
  onCerrar,
  onPreguntar,
}: {
  onCerrar: () => void
  /** Abre el Asistente; no está si la empresa no lo tiene. */
  onPreguntar?: (() => void) | undefined
}) {
  const { pathname } = useLocation()
  const pagina = manualDe(pathname)
  /*
   * Las palabras raras que hay en la pantalla de atrás. Se leen UNA vez, al
   * abrir: el panel se monta al abrirse, y lo de atrás no cambia mientras se
   * lo lee.
   */
  const [terminos] = useState(() => terminosEn(document.querySelector('main')?.innerText ?? ''))

  return (
    <CajonDerecho
      titulo={pagina ? pagina.titulo : 'Ayuda'}
      subtitulo="Para qué sirve esta pantalla y cómo se usa"
      icono="help-circle"
      onCerrar={onCerrar}
    >
      <div className={styles.cuerpo}>
        {pagina ? (
          <>
            <p className={styles.queEs}>{pagina.queEs}</p>
            <h3 className={styles.subtitulo}>Cómo se hace</h3>
            <ol className={styles.pasos}>
              {pagina.pasos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
            {pagina.ver?.length ? (
              <>
                <h3 className={styles.subtitulo}>Ver también</h3>
                <ul className={styles.ver}>
                  {pagina.ver.map((v) => (
                    <li key={v.ruta}>
                      <Link to={v.ruta} onClick={onCerrar}>
                        {v.rotulo} →
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        ) : (
          <>
            <p className={styles.queEs}>
              Esta pantalla todavía no tiene su explicación. En general: arriba está el título y los botones
              de lo que se puede hacer; el botón azul es la acción principal, y «Más» guarda las demás.
            </p>
            <p className={styles.queEs}>
              Para empezar por el principio, volvé al <Link to="/inicio" onClick={onCerrar}>Inicio</Link>.
            </p>
          </>
        )}

        {terminos.length > 0 ? (
          <>
            <h3 className={styles.subtitulo}>Palabras de esta pantalla</h3>
            <dl className={styles.glosario}>
              {terminos.map((t) => (
                <div key={t.termino}>
                  <dt>{t.termino}</dt>
                  <dd>{t.significa}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}

        <div className={styles.pie}>
          <p className={styles.pieTexto}>
            ¿No encontrás lo que buscás? Preguntale al Asistente cómo se hace, con tus palabras: por ejemplo
            «¿cómo cargo una factura de un proveedor?».
          </p>
          {onPreguntar ? (
            <button type="button" className={styles.preguntar} onClick={onPreguntar}>
              Preguntarle al Asistente
            </button>
          ) : null}
        </div>
      </div>
    </CajonDerecho>
  )
}
