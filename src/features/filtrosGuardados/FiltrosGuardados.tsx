import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert } from '@/components/feedback/Alert'
import { Field } from '@/components/forms/Field'
import { Input } from '@/components/forms/controls'
import { Icon } from '@/components/icons/Icon'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { Dialog } from '@/components/modals/Dialog'
import { Button } from '@/components/ui/Button'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { aplicarConsulta, consultaParaGuardar } from './consulta'
import { borrarFiltro, guardarFiltro, listarFiltros, type FiltroGuardado, type ListadoConFiltros } from './servicio'
import styles from './FiltrosGuardados.module.css'

export interface FiltrosGuardadosProps {
  listado: ListadoConFiltros
  hayFiltros: boolean
  onLimpiar: () => void
  /** Parámetros de la URL que en este listado no son filtros. */
  ignorar?: readonly string[]
}

/**
 * Los filtros que la persona guardó en este listado, a un clic.
 *
 * Sin filtros guardados ni aplicados no ocupa lugar. Si no se pueden leer
 * tampoco se muestra nada: es un atajo, y el listado funciona igual.
 */
export function FiltrosGuardados({ listado, hayFiltros, onLimpiar, ignorar }: FiltrosGuardadosProps) {
  const { activa } = useEmpresa()
  const companyId = activa?.companyId
  const [params, setParams] = useSearchParams()
  const [guardando, setGuardando] = useState(false)
  const [aBorrar, setABorrar] = useState<FiltroGuardado | null>(null)
  const queryClient = useQueryClient()
  const queryKey = ['filtros-guardados', companyId, listado]

  const { data: filtros = [], isSuccess } = useQuery({
    queryKey,
    queryFn: () => listarFiltros(companyId!, listado),
    enabled: companyId !== undefined,
    staleTime: 5 * 60_000,
    retry: false,
  })

  const actual = consultaParaGuardar(params, ignorar)
  const aplicado = filtros.find((f) => f.consulta === actual)
  const releer = () => queryClient.invalidateQueries({ queryKey })

  const guardar = useMutation({
    mutationFn: (nombre: string) => guardarFiltro(companyId!, listado, nombre, actual),
    onSuccess: () => {
      setGuardando(false)
      return releer()
    },
  })
  const borrar = useMutation({
    mutationFn: (id: string) => borrarFiltro(id),
    onSuccess: () => {
      setABorrar(null)
      return releer()
    },
  })

  const puedeGuardar = isSuccess && hayFiltros && !aplicado
  if (filtros.length === 0 && !puedeGuardar) return null

  return (
    <div className={styles.fila} role="group" aria-label="Filtros guardados">
      {filtros.map((f) => (
        <span key={f.id} className={f === aplicado ? styles.chipActivo : styles.chip}>
          <button
            type="button"
            className={styles.nombre}
            aria-pressed={f === aplicado}
            onClick={() =>
              // Volver a tocar el que está puesto lo saca.
              f === aplicado ? onLimpiar() : setParams(aplicarConsulta(params, f.consulta, ignorar), { replace: true })
            }
          >
            {f.nombre}
          </button>
          <button
            type="button"
            className={styles.borrar}
            aria-label={`Borrar el filtro ${f.nombre}`}
            onClick={() => {
              borrar.reset()
              setABorrar(f)
            }}
          >
            <Icon name="x" size={16} />
          </button>
        </span>
      ))}
      {puedeGuardar ? (
        <Button
          variant="ghost"
          icon={<Icon name="star" size={16} />}
          onClick={() => {
            guardar.reset()
            setGuardando(true)
          }}
        >
          Guardar este filtro
        </Button>
      ) : null}

      {guardando ? (
        <DialogoGuardar
          ocupado={guardar.isPending}
          error={guardar.error?.message}
          onGuardar={(nombre) => guardar.mutate(nombre)}
          onCerrar={() => setGuardando(false)}
        />
      ) : null}
      {aBorrar ? (
        <ConfirmDialog
          open
          title={`Borrar «${aBorrar.nombre}»`}
          description="Se borra sólo el atajo. Los documentos no cambian."
          confirmLabel="Borrar filtro"
          busy={borrar.isPending}
          onConfirm={() => borrar.mutate(aBorrar.id)}
          onCancel={() => setABorrar(null)}
        >
          {borrar.error ? (
            <Alert tone="danger" role="alert">
              <p>{borrar.error.message}</p>
            </Alert>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </div>
  )
}

interface DialogoGuardarProps {
  ocupado: boolean
  error: string | undefined
  onGuardar: (nombre: string) => void
  onCerrar: () => void
}

function DialogoGuardar({ ocupado, error, onGuardar, onCerrar }: DialogoGuardarProps) {
  const [nombre, setNombre] = useState('')
  const limpio = nombre.trim()
  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (limpio !== '' && !ocupado) onGuardar(limpio)
  }
  return (
    <Dialog
      open
      size="sm"
      title="Guardar este filtro"
      description="Queda como un botón arriba del listado. Sólo lo ves vos, en cualquier computadora."
      busy={ocupado}
      onClose={onCerrar}
      footer={
        <>
          <Button variant="secondary" onClick={onCerrar} disabled={ocupado}>
            Cancelar
          </Button>
          <Button type="submit" form="guardar-filtro" loading={ocupado} disabled={limpio === ''}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="guardar-filtro" onSubmit={enviar}>
        <Field label="Nombre" error={error}>
          <Input
            value={nombre}
            maxLength={40}
            placeholder="Por ejemplo: Mis cotizaciones abiertas"
            onChange={(e) => setNombre(e.target.value)}
          />
        </Field>
      </form>
    </Dialog>
  )
}
