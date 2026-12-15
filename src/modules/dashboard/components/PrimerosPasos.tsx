import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Icon } from '@/components/icons/Icon'
import { LinkButton } from '@/components/ui/LinkButton'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { leeCatalogoAjeno } from '@/features/empresa/catalogoCompartido'
import { tieneModulo } from '@/features/empresa/modulos'
import { enSegundoPlano, META_SEGUNDO_PLANO } from '@/lib/segundoPlano'
import { primerosPasos } from '../lib/primerosPasos'
import { estadoDeLaEmpresa } from '../services/primerosPasos'
import styles from './PrimerosPasos.module.css'

const LLAVE = 'bt-primeros-pasos-oculto'
const leerOculto = (companyId: string): boolean => {
  try {
    return localStorage.getItem(`${LLAVE}:${companyId}`) === '1'
  } catch {
    return false
  }
}

/**
 * «Primeros pasos» en el Inicio (2026-12-15).
 *
 * Sólo para el admin —es quien arma la empresa— y sólo mientras falte algo:
 * con todo hecho desaparece sola, y una empresa que ya trabaja no la ve nunca.
 * El paso que toca está resaltado y con su botón; los hechos quedan tachados
 * para que se vea el avance. «Ocultar» la esconde en este navegador, por si
 * alguien prefiere arrancar por otro lado.
 */
export function PrimerosPasos() {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  const esAdmin = activa?.rol === 'admin'
  const [oculto, setOculto] = useState(() => (companyId ? leerOculto(companyId) : false))

  const q = useQuery({
    queryKey: ['primeros-pasos', companyId],
    queryFn: () =>
      enSegundoPlano(() => estadoDeLaEmpresa(companyId!, { catalogoAjeno: leeCatalogoAjeno(activa) })),
    meta: META_SEGUNDO_PLANO,
    enabled: companyId !== null && esAdmin && !oculto,
    staleTime: 60_000,
  })

  if (!companyId || !esAdmin || oculto || !q.data) return null
  const pasos = primerosPasos(q.data, { conCompras: tieneModulo(activa?.modulos, 'compras') })
  const hechos = pasos.filter((p) => p.hecho).length
  if (hechos === pasos.length) return null
  const siguiente = pasos.find((p) => !p.hecho)

  const ocultar = () => {
    try {
      localStorage.setItem(`${LLAVE}:${companyId}`, '1')
    } catch {
      // Sin localStorage se oculta hasta recargar, que alcanza.
    }
    setOculto(true)
  }

  return (
    <section className={styles.caja} aria-labelledby="primeros-pasos-titulo">
      <header className={styles.cabecera}>
        <div>
          <h2 id="primeros-pasos-titulo" className={styles.titulo}>
            Primeros pasos
          </h2>
          <p className={styles.bajada}>
            {hechos} de {pasos.length} listos. Se tachan solos a medida que cargás cada cosa.
          </p>
        </div>
        <button type="button" className={styles.ocultar} onClick={ocultar}>
          Ocultar
        </button>
      </header>
      <div
        className={styles.barra}
        role="progressbar"
        aria-label="Avance de los primeros pasos"
        aria-valuemin={0}
        aria-valuemax={pasos.length}
        aria-valuenow={hechos}
      >
        <span style={{ width: `${(hechos / pasos.length) * 100}%` }} />
      </div>
      <ol className={styles.lista}>
        {pasos.map((p) => {
          const actual = p === siguiente
          return (
            <li
              key={p.clave}
              className={`${styles.paso} ${p.hecho ? styles.hecho : ''} ${actual ? styles.actual : ''}`}
            >
              <span className={styles.marca} aria-hidden="true">
                <Icon name={p.hecho ? 'check-circle' : 'circle'} size={20} />
              </span>
              <div className={styles.texto}>
                <span className={styles.pasoTitulo}>
                  {p.titulo}
                  {p.hecho ? <span className="sr-only"> (listo)</span> : null}
                </span>
                {actual ? <span className={styles.ayuda}>{p.ayuda}</span> : null}
              </div>
              {!p.hecho ? (
                <LinkButton to={p.ruta} size="sm" variant={actual ? 'primary' : 'ghost'}>
                  {p.boton}
                </LinkButton>
              ) : null}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
