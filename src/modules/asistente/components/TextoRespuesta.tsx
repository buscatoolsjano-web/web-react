import { bloques } from '../lib/bloques'
import { pedazos } from '../lib/formatoRespuesta'
import styles from './TextoRespuesta.module.css'

/** Un renglón con sus negritas y sus enlaces. */
function Linea({ texto }: { texto: string }) {
  return (
    <>
      {pedazos(texto).map((z, k) => {
        /* Un enlace se abre en otra pestaña: la charla queda acá.
           `noopener noreferrer` porque la página es de afuera. */
        const contenido = z.enlace ? (
          <a href={z.enlace} target="_blank" rel="noopener noreferrer" className={styles.enlace}>
            {z.texto}
          </a>
        ) : (
          z.texto
        )
        return z.negrita ? <strong key={k}>{contenido}</strong> : <span key={k}>{contenido}</span>
      })}
    </>
  )
}

/**
 * La respuesta del asistente con su formato: títulos, listas y párrafos.
 *
 * Se arma con elementos de React, no con HTML: el texto del modelo no puede
 * inyectar nada en la página.
 */
export function TextoRespuesta({ texto }: { texto: string }) {
  return (
    <div className={styles.respuesta}>
      {bloques(texto).map((b, i) => {
        if (b.tipo === 'titulo') {
          return (
            <h3 key={i} className={styles.titulo}>
              <Linea texto={b.texto} />
            </h3>
          )
        }
        if (b.tipo === 'parrafo') {
          return (
            <p key={i} className={styles.parrafo}>
              <Linea texto={b.texto} />
            </p>
          )
        }
        const items = b.items.map((it, k) => (
          <li key={k} className={it.nivel === 1 ? styles.cuelga : undefined}>
            <Linea texto={it.texto} />
          </li>
        ))
        return b.numerada ? (
          <ol key={i} start={b.desde} className={styles.lista}>
            {items}
          </ol>
        ) : (
          <ul key={i} className={styles.lista}>
            {items}
          </ul>
        )
      })}
    </div>
  )
}
