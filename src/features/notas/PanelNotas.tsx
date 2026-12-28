import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Alert } from '@/components/feedback/Alert'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Field } from '@/components/forms/Field'
import { Textarea } from '@/components/forms/controls'
import { Button } from '@/components/ui/Button'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { useAuth } from '@/features/auth/useAuth'
import { cx } from '@/utils/cx'
import { alternarMencion, apodoDe, mencionados, partirMenciones, type Persona } from './menciones'
import type { Nota, TipoConNotas } from './servicio'
import { useAgregarNota, useMarcarMencionesVistas, useNotas, usePersonasParaNotas } from './useNotas'
import styles from './PanelNotas.module.css'

/** Lo escrito y no guardado, por documento: cambiar de pestaña no lo pierde. */
const borradores = new Map<string, string>()

const SIN_PERSONAS: Persona[] = []

const fechaHora = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))

export interface PanelNotasProps {
  tipo: TipoConNotas
  documentoId: string
}

/** Lo que el equipo se dice sobre este documento. El cliente no lo ve. */
export function PanelNotas({ tipo, documentoId }: PanelNotasProps) {
  const yo = useAuth().user?.id
  const notas = useNotas(tipo, documentoId, true, true)
  const personas = usePersonasParaNotas().data ?? SIN_PERSONAS
  const agregar = useAgregarNota(tipo, documentoId)
  const { mutate: marcarVistas } = useMarcarMencionesVistas(tipo, documentoId)
  const caja = useRef<HTMLTextAreaElement>(null)

  const claveBorrador = `${yo}:${documentoId}`
  const [texto, setTexto] = useState(() => borradores.get(claveBorrador) ?? '')
  const escribir = (t: string) => {
    setTexto(t)
    if (t.trim()) borradores.set(claveBorrador, t)
    else borradores.delete(claveBorrador)
  }

  const meMencionan = notas.data?.some((n) => n.menciones.some((m) => m.id === yo && !m.visto)) ?? false
  useEffect(() => {
    if (meMencionan) marcarVistas()
  }, [meMencionan, marcarVistas])

  const avisados = mencionados(texto, personas).filter((id) => id !== yo)
  const guardar = (e: FormEvent) => {
    e.preventDefault()
    if (!texto.trim() || agregar.isPending) return
    agregar.mutate({ texto: texto.trim(), menciones: avisados }, { onSuccess: () => escribir('') })
  }

  return (
    <div className={styles.panel}>
      {notas.isPending ? (
        <SkeletonRows rows={2} />
      ) : notas.error ? (
        <ErrorState compact title="No se pudieron leer las notas." onRetry={() => void notas.refetch()} />
      ) : notas.data.length === 0 ? (
        <p className={styles.vacio}>Todavía no hay notas.</p>
      ) : (
        <ul className={styles.lista}>
          {notas.data.map((n) => (
            <FilaNota key={n.id} nota={n} personas={personas} />
          ))}
        </ul>
      )}

      <form className={styles.nueva} onSubmit={guardar}>
        <Field label="Nueva nota" help="Sólo la ve el equipo: el cliente no la ve y no sale en el PDF. Después no se puede editar ni borrar.">
          <Textarea ref={caja} value={texto} maxLength={2000} onChange={(e) => escribir(e.target.value)} />
        </Field>
        {personas.some((p) => p.id !== yo) ? (
          <div className={styles.personas} role="group" aria-label="Avisar a">
            <span className={styles.avisar}>Avisar a:</span>
            {personas
              .filter((p) => p.id !== yo)
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.nombre}
                  className={cx(styles.persona, avisados.includes(p.id) && styles.personaElegida)}
                  aria-pressed={avisados.includes(p.id)}
                  onClick={() => {
                    escribir(alternarMencion(texto, p, personas))
                    caja.current?.focus()
                  }}
                >
                  @{apodoDe(p, personas)}
                </button>
              ))}
          </div>
        ) : null}
        {agregar.error ? (
          <Alert tone="danger" role="alert">
            <p>{agregar.error.message}</p>
          </Alert>
        ) : null}
        <div>
          <Button type="submit" disabled={!texto.trim()} loading={agregar.isPending}>
            Agregar nota
          </Button>
        </div>
      </form>
    </div>
  )
}

function FilaNota({ nota, personas }: { nota: Nota; personas: readonly Persona[] }) {
  return (
    <li className={styles.nota}>
      <p className={styles.cabecera}>
        <strong>{nota.autor}</strong>
        <time dateTime={nota.creada}>{fechaHora(nota.creada)}</time>
      </p>
      <p className={styles.texto}>
        {partirMenciones(nota.texto, personas).map((t, i) =>
          t.personaId ? (
            <span key={i} className={styles.mencion}>
              {t.texto}
            </span>
          ) : (
            t.texto
          ),
        )}
      </p>
      {nota.menciones.length > 0 ? (
        <p className={styles.avisados}>
          {nota.menciones.map((m) => `${m.nombre}: ${m.visto ? 'la vio' : 'sin ver'}`).join(' · ')}
        </p>
      ) : null}
    </li>
  )
}
