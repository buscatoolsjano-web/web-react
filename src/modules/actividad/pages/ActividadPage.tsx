import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button } from '@/components/ui/Button'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { AREAS, conQue, destinoDe, frase, lugarDeRuta, type FilaActividad } from '../lib/frases'
import { POR_PAGINA, equipoDeLaEmpresa, listarActividad, suscribirActividad } from '../services/actividad'
import { presentes, suscribirPresencia } from '../services/presencia'
import styles from './ActividadPage.module.css'

type Periodo = 'hoy' | 'semana' | 'mes' | 'todo'

const PERIODOS: { valor: Periodo; etiqueta: string }[] = [
  { valor: 'hoy', etiqueta: 'Hoy' },
  { valor: 'semana', etiqueta: 'Últimos 7 días' },
  { valor: 'mes', etiqueta: 'Últimos 30 días' },
  { valor: 'todo', etiqueta: 'Todo' },
]

/** Desde cuándo, resuelto al momento de pedir (no al dibujar). */
function desdeDe(periodo: Periodo): string | null {
  if (periodo === 'todo') return null
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  if (periodo === 'semana') d.setDate(d.getDate() - 6)
  if (periodo === 'mes') d.setDate(d.getDate() - 29)
  return d.toISOString()
}

const HORA = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' })
const DIA = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })

function claveDia(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function nombreDia(iso: string, hoy: Date): string {
  const d = new Date(iso)
  const ayer = new Date(hoy)
  ayer.setDate(hoy.getDate() - 1)
  if (claveDia(iso) === claveDia(hoy.toISOString())) return 'Hoy'
  if (claveDia(iso) === claveDia(ayer.toISOString())) return 'Ayer'
  return DIA.format(d)
}

/**
 * Actividad del equipo (2026-12-17).
 *
 * «Cada usuario tiene que saber qué hizo el otro»: quién está conectado y
 * dónde, y la línea de tiempo de lo que hizo cada uno, que se actualiza sola.
 * Lo que hizo el Asistente figura a nombre de quien se lo pidió. No entran la
 * sincronización con STEL ni las casillas de correo privadas.
 */
export function ActividadPage() {
  const { activa } = useEmpresa()
  const rol = activa?.rol
  if (rol !== 'admin' && rol !== 'employee') {
    return (
      <div className={styles.pagina}>
        <PageHeader title="Actividad del equipo" />
        <EmptyState icon="users" title="Esta pantalla es del equipo interno" description="Tu rol no ve la actividad del equipo." />
      </div>
    )
  }
  return <Actividad companyId={activa!.companyId} />
}

function Actividad({ companyId }: { companyId: string }) {
  const qc = useQueryClient()
  const [persona, setPersona] = useState<string | null>(null)
  const [area, setArea] = useState<string | null>(null)
  const [periodo, setPeriodo] = useState<Periodo>('semana')
  const [conectado, setConectado] = useState(false)

  const ahora = useSyncExternalStore(suscribirPresencia, presentes)

  const equipo = useQuery({
    queryKey: ['actividad-equipo-personas', companyId],
    queryFn: () => equipoDeLaEmpresa(companyId),
    staleTime: 10 * 60_000,
  })

  const clave = ['actividad-equipo', companyId, persona, area, periodo] as const
  const actividad = useInfiniteQuery({
    queryKey: clave,
    queryFn: ({ pageParam }) => listarActividad(companyId, { persona, area, desde: desdeDe(periodo) }, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (ultima) => (ultima.length < POR_PAGINA ? undefined : ultima[ultima.length - 1]!.id),
  })

  // En vivo: cualquier cambio en la actividad de la empresa vuelve a pedir.
  useEffect(
    () =>
      suscribirActividad(
        companyId,
        () => void qc.invalidateQueries({ queryKey: ['actividad-equipo', companyId] }),
        setConectado,
      ),
    [companyId, qc],
  )

  const filas = useMemo(() => actividad.data?.pages.flat() ?? [], [actividad.data])
  const grupos = useMemo(() => {
    const hoy = new Date()
    const salida: { clave: string; nombre: string; filas: FilaActividad[] }[] = []
    for (const f of filas) {
      const k = claveDia(f.actualizadoEn)
      const ultimo = salida[salida.length - 1]
      if (ultimo && ultimo.clave === k) ultimo.filas.push(f)
      else salida.push({ clave: k, nombre: nombreDia(f.actualizadoEn, hoy), filas: [f] })
    }
    return salida
  }, [filas])

  const hayFiltros = persona !== null || area !== null || periodo !== 'semana'

  return (
    <div className={styles.pagina}>
      <PageHeader
        title="Actividad del equipo"
        subtitle="Quién está conectado y qué hizo cada uno. Lo que hace el Asistente figura a nombre de quien se lo pidió."
      />

      <section className={styles.seccion} aria-labelledby="actividad-ahora">
        <h2 id="actividad-ahora" className={styles.tituloSeccion}>
          Ahora
        </h2>
        {ahora.length === 0 ? (
          <p className={styles.vacioAhora}>No hay nadie más conectado en este momento.</p>
        ) : (
          <ul className={styles.ahora}>
            {ahora.map((p) => (
              <li key={p.userId} className={styles.persona}>
                <span className={styles.punto} aria-hidden="true" />
                <span>
                  <strong>{p.nombre}</strong> <span className={styles.lugar}>{lugarDeRuta(p.ruta)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.seccion} aria-labelledby="actividad-hecho">
        <h2 id="actividad-hecho" className={styles.tituloSeccion}>
          Lo que se hizo
        </h2>

        <div className={styles.filtros}>
          <label className={styles.control}>
            <span className={styles.controlEtiqueta}>Persona</span>
            <select className={styles.select} value={persona ?? ''} onChange={(e) => setPersona(e.target.value || null)}>
              <option value="">Todo el equipo</option>
              {(equipo.data ?? []).map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.control}>
            <span className={styles.controlEtiqueta}>Área</span>
            <select className={styles.select} value={area ?? ''} onChange={(e) => setArea(e.target.value || null)}>
              <option value="">Todas</option>
              {AREAS.map((a) => (
                <option key={a.valor} value={a.valor}>
                  {a.etiqueta}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.control}>
            <span className={styles.controlEtiqueta}>Período</span>
            <select className={styles.select} value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)}>
              {PERIODOS.map((p) => (
                <option key={p.valor} value={p.valor}>
                  {p.etiqueta}
                </option>
              ))}
            </select>
          </label>
          <span className={styles.enVivo} role="status">
            {conectado ? (
              <>
                <span className={styles.punto} aria-hidden="true" /> En vivo
              </>
            ) : (
              'Conectando…'
            )}
          </span>
        </div>

        {actividad.isPending ? (
          <SkeletonRows rows={6} columns={1} />
        ) : actividad.isError ? (
          <ErrorState
            title="No se pudo leer la actividad del equipo"
            onRetry={() => void actividad.refetch()}
            retrying={actividad.isFetching}
          />
        ) : filas.length === 0 ? (
          <EmptyState
            icon="inbox"
            title={hayFiltros ? 'Nada con estos filtros' : 'Todavía no hay actividad'}
            description="Acá aparece lo que hace cada uno en el ERP: crear, editar, cambiar de estado o borrar documentos, clientes, proveedores y productos, y lo que se hace con los mails de la casilla compartida."
            compact
          />
        ) : (
          <>
            {grupos.map((g) => (
              <div key={g.clave}>
                <h3 className={styles.dia}>{g.nombre}</h3>
                <ul className={styles.lista}>
                  {g.filas.map((f) => (
                    <FilaVista key={f.id} fila={f} />
                  ))}
                </ul>
              </div>
            ))}
            {actividad.hasNextPage ? (
              <Button
                className={styles.mas}
                variant="secondary"
                onClick={() => void actividad.fetchNextPage()}
                loading={actividad.isFetchingNextPage}
              >
                Ver más
              </Button>
            ) : null}
          </>
        )}
      </section>
    </div>
  )
}

function FilaVista({ fila }: { fila: FilaActividad }) {
  const destino = destinoDe(fila)
  const con = conQue(fila.origen)
  return (
    <li className={styles.fila}>
      <time className={styles.hora} dateTime={fila.actualizadoEn}>
        {HORA.format(new Date(fila.actualizadoEn))}
      </time>
      <span className={styles.texto}>
        <span className={styles.quien}>{fila.actor}</span> {frase(fila)}
        {fila.etiqueta ? (
          <>
            {' '}
            {destino ? (
              <Link className={styles.enlace} to={destino}>
                {fila.etiqueta}
              </Link>
            ) : (
              <span className={styles.etiqueta}>{fila.etiqueta}</span>
            )}
          </>
        ) : null}
        {con ? <span className={styles.con}>{con}</span> : null}
      </span>
    </li>
  )
}
