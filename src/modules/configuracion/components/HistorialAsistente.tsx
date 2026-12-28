import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Field } from '@/components/forms/Field'
import { Input, Select } from '@/components/forms/controls'
import { Pagination } from '@/components/tables/Pagination'
import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { useDebounce } from '@/hooks/useDebounce'
import { TextoRespuesta } from '@/modules/asistente/components/TextoRespuesta'
import { useUsuarios } from '../hooks/useUsuarios'
import { formatearMomento } from '../lib/borrados'
import { etiquetaEstado, etiquetaHerramienta } from '../services/agentes'
import {
  type AccionTurno,
  type EstadoTurno,
  listarHistorial,
  POR_PAGINA_HISTORIAL,
  type TurnoAsistente,
} from '../services/historialAsistente'
import propios from '../pages/AgentesPage.module.css'

const PEDIDOS = { singular: 'pedido', plural: 'pedidos' }

const ESTADO: Record<EstadoTurno, { texto: string; tono: BadgeTone }> = {
  ok: { texto: 'Contestado', tono: 'success' },
  en_curso: { texto: 'En curso', tono: 'info' },
  error: { texto: 'Falló', tono: 'danger' },
  cortado: { texto: 'Se cortó', tono: 'warning' },
}

/** Qué se le pidió al Asistente, quién, cuándo, qué contestó y qué hizo. */
export function HistorialAsistente({ companyId }: { companyId: string }) {
  const [texto, setTexto] = useState('')
  const [usuarioId, setUsuarioId] = useState('')
  const [offset, setOffset] = useState(0)
  const buscar = useDebounce(texto)
  const usuarios = useUsuarios()

  const historial = useQuery({
    queryKey: ['configuracion', companyId, 'agentes', 'historial', buscar, usuarioId, offset],
    queryFn: () => listarHistorial({ companyId, buscar, usuarioId: usuarioId || null, offset }),
    placeholderData: keepPreviousData,
  })
  const filtrando = buscar.trim() !== '' || usuarioId !== ''

  return (
    <>
      <div className={propios.filtros}>
        <Field label="Buscar">
          <Input
            type="search"
            value={texto}
            placeholder="Lo que se pidió o se contestó"
            onChange={(e) => {
              setTexto(e.target.value)
              setOffset(0)
            }}
          />
        </Field>
        <Field label="Quién">
          <Select
            value={usuarioId}
            onChange={(e) => {
              setUsuarioId(e.target.value)
              setOffset(0)
            }}
          >
            <option value="">Todos</option>
            {(usuarios.data ?? []).map((u) => (
              <option key={u.userId} value={u.userId}>
                {u.nombre}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {historial.isError ? (
        <ErrorState
          title="No se pudo leer el historial."
          onRetry={() => void historial.refetch()}
          retrying={historial.isFetching}
        />
      ) : historial.isPending ? (
        <p className={propios.ayuda}>Cargando…</p>
      ) : historial.data.filas.length === 0 ? (
        <EmptyState title={filtrando ? 'No hay pedidos con ese filtro.' : 'Todavía no hay conversaciones guardadas.'} />
      ) : (
        <>
          <ul className={propios.lista}>
            {historial.data.filas.map((t) => (
              <li key={t.id}>
                <Turno t={t} />
              </li>
            ))}
          </ul>
          <Pagination
            label="Páginas del historial"
            offset={offset}
            pageSize={POR_PAGINA_HISTORIAL}
            total={historial.data.total}
            noun={PEDIDOS}
            loading={historial.isFetching}
            onChange={setOffset}
          />
        </>
      )}
    </>
  )
}

function Turno({ t }: { t: TurnoAsistente }) {
  const [abierta, setAbierta] = useState(false)
  const estado = ESTADO[t.estado]
  return (
    <article className={propios.pedido}>
      <header className={propios.cabecera}>
        <span className={propios.meta}>
          <strong>{t.quien ?? 'Sin nombre'}</strong> · {formatearMomento(t.cuando)}
          {t.segundos === null ? '' : ` · tardó ${Math.round(t.segundos)} s`}
        </span>
        <Badge tone={estado.tono}>{estado.texto}</Badge>
      </header>
      <p className={propios.dicho}>{t.pregunta}</p>
      {t.adjunto ? <p className={propios.meta}>Adjuntó {t.adjunto}</p> : null}

      {t.acciones.length > 0 ? (
        <ul className={propios.acciones} aria-label="Lo que hizo">
          {t.acciones.map((a) => (
            <li key={a.id}>
              <Accion a={a} />
            </li>
          ))}
        </ul>
      ) : null}

      {t.tapada ? (
        <p className={propios.meta}>La respuesta usó un correo personal: sólo la ve su dueño.</p>
      ) : t.respuesta ? (
        <>
          <button type="button" className={propios.ver} aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}>
            {abierta ? 'Ocultar la respuesta' : 'Ver la respuesta'}
          </button>
          {abierta ? <TextoRespuesta texto={t.respuesta} /> : null}
        </>
      ) : null}
    </article>
  )
}

function Accion({ a }: { a: AccionTurno }) {
  const nombre = etiquetaHerramienta(a.herramienta)
  if (a.aprobacionId !== null) {
    const como = etiquetaEstado(a.aprobacionEstado ?? 'pendiente').toLowerCase()
    return (
      <Badge tone="warning">
        {nombre} · n.º {a.aprobacionId}, {como}
      </Badge>
    )
  }
  return (
    <span title={a.error ?? undefined}>
      <Badge tone={a.ok ? 'neutral' : 'danger'}>{a.ok ? nombre : `${nombre} · falló`}</Badge>
    </span>
  )
}
