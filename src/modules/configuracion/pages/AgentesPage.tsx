import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Field } from '@/components/forms/Field'
import { Textarea } from '@/components/forms/controls'
import { Pagination } from '@/components/tables/Pagination'
import { ResponsiveTable } from '@/components/tables/ResponsiveTable'
import type { Column } from '@/components/tables/types'
import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { TabPanel, Tabs } from '@/components/ui/Tabs'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { formatearMomento } from '../lib/borrados'
import {
  type Accion,
  type Aprobacion,
  decidir,
  ErrorDecision,
  errorDeResultado,
  etiquetaEstado,
  etiquetaHerramienta,
  etiquetaOrigen,
  listarAprobaciones,
  listarRegistro,
  POR_PAGINA_REGISTRO,
} from '../services/agentes'
import { HistorialAsistente } from '../components/HistorialAsistente'
import styles from '../components/Configuracion.module.css'
import propios from './AgentesPage.module.css'

type Pestana = 'pendientes' | 'historial' | 'decididas' | 'registro'

const TONO: Record<string, BadgeTone> = {
  pendiente: 'warning',
  ejecutando: 'info',
  hecha: 'success',
  fallida: 'danger',
  rechazada: 'neutral',
}

const ACCIONES = { singular: 'acción', plural: 'acciones' }

/**
 * Configuración → Agentes (2026-12-16). Sólo administradores.
 *
 * Cada persona puede tener su agente (Muse, ChatGPT, Grok) conectado al ERP
 * con su propio usuario. Lo que ese agente pide y es sensible —mandar algo a
 * un cliente, tocar precios, stock o facturas— no se hace solo: llega acá y un
 * administrador lo aprueba o lo rechaza. Y todo lo que cualquier agente hizo
 * queda en el registro, que nadie puede editar ni borrar.
 */
export function AgentesPage() {
  const { activa } = useEmpresa()
  // Sólo administradores: el registro tampoco se lee sin serlo (RLS).
  const esAdmin = activa?.rol === 'admin'
  const companyId = esAdmin ? (activa?.companyId ?? null) : null
  const id = useId()
  const [pestana, setPestana] = useState<Pestana>('pendientes')
  const [pagina, setPagina] = useState(1)

  const pendientes = useQuery({
    queryKey: ['configuracion', companyId, 'agentes', 'pendientes'],
    queryFn: () => listarAprobaciones(companyId!, true),
    enabled: companyId !== null,
    refetchInterval: 30_000,
  })
  const decididas = useQuery({
    queryKey: ['configuracion', companyId, 'agentes', 'decididas'],
    queryFn: () => listarAprobaciones(companyId!, false),
    enabled: companyId !== null && pestana === 'decididas',
  })
  const registro = useQuery({
    queryKey: ['configuracion', companyId, 'agentes', 'registro', pagina],
    queryFn: () => listarRegistro(companyId!, pagina),
    enabled: companyId !== null && pestana === 'registro',
  })

  if (!esAdmin) {
    return (
      <>
        <PageHeader title="Agentes" />
        <EmptyState
          title="Sin acceso a Agentes"
          description="Lo ven sólo los administradores de la empresa. Lo que pidió tu agente lo podés consultar preguntándole «¿cómo quedaron mis aprobaciones?»."
        />
      </>
    )
  }

  const cuantasPendientes = pendientes.data?.filter((a) => a.estado === 'pendiente').length ?? 0

  return (
    <>
      <PageHeader
        title="Agentes"
        subtitle={`Lo que los agentes de cada persona pidieron e hicieron en ${activa?.companyName ?? 'la empresa'}.`}
      />

      <Tabs
        id={id}
        label="Secciones de agentes"
        value={pestana}
        onChange={setPestana}
        items={[
          { key: 'pendientes', label: 'Por aprobar', count: cuantasPendientes },
          { key: 'historial', label: 'Historial' },
          { key: 'decididas', label: 'Ya decididas' },
          { key: 'registro', label: 'Registro' },
        ]}
      />

      {pestana === 'pendientes' ? (
        <TabPanel tabsId={id} tabKey="pendientes">
          <p className={propios.ayuda}>
            Cuando el agente de alguien que no es administrador quiere mandar un documento o un WhatsApp, cambiar
            un estado, un precio o el stock, o facturar, no lo hace: queda acá. «Aprobar» lo ejecuta en el acto con
            tu usuario; «Rechazar» lo descarta y la persona ve el motivo.
          </p>
          {pendientes.isError ? (
            <ErrorState title="No se pudieron leer los pedidos." onRetry={() => void pendientes.refetch()} retrying={pendientes.isFetching} />
          ) : pendientes.isPending ? (
            <p className={propios.ayuda}>Cargando…</p>
          ) : pendientes.data.length === 0 ? (
            <EmptyState title="No hay nada por aprobar." description="Cuando un agente pida algo que necesita tu OK, aparece acá." />
          ) : (
            <ul className={propios.lista}>
              {pendientes.data.map((a) => (
                <li key={a.id}>
                  <TarjetaPedido a={a} companyId={companyId!} />
                </li>
              ))}
            </ul>
          )}
        </TabPanel>
      ) : null}

      {pestana === 'historial' ? (
        <TabPanel tabsId={id} tabKey="historial">
          <HistorialAsistente key={companyId} companyId={companyId!} />
        </TabPanel>
      ) : null}

      {pestana === 'decididas' ? (
        <TabPanel tabsId={id} tabKey="decididas">
          {decididas.isError ? (
            <ErrorState title="No se pudieron leer los pedidos." onRetry={() => void decididas.refetch()} retrying={decididas.isFetching} />
          ) : decididas.isPending ? (
            <p className={propios.ayuda}>Cargando…</p>
          ) : decididas.data.length === 0 ? (
            <EmptyState title="Todavía no se decidió ningún pedido." />
          ) : (
            <ul className={propios.lista}>
              {decididas.data.map((a) => (
                <li key={a.id}>
                  <TarjetaPedido a={a} companyId={companyId!} />
                </li>
              ))}
            </ul>
          )}
        </TabPanel>
      ) : null}

      {pestana === 'registro' ? (
        <TabPanel tabsId={id} tabKey="registro">
          <p className={propios.ayuda}>
            Cada herramienta que usó un agente, de quién era y cómo salió. Es de sólo lectura: nadie lo puede editar
            ni borrar.
          </p>
          {registro.isError ? (
            <ErrorState title="No se pudo leer el registro." onRetry={() => void registro.refetch()} retrying={registro.isFetching} />
          ) : (
            <>
              <ResponsiveTable
                columns={COLUMNAS}
                rows={registro.data?.filas ?? []}
                rowKey={(f) => String(f.id)}
                isLoading={registro.isPending}
                emptyMessage="Todavía ningún agente usó el sistema en esta empresa."
                renderCard={(f) => (
                  <article className={styles.card}>
                    <div className={styles.cardCabecera}>
                      <strong>{etiquetaHerramienta(f.herramienta)}</strong> <Resultado f={f} />
                    </div>
                    <dl className={styles.cardDatos}>
                      <dt>Cuándo</dt>
                      <dd>{formatearMomento(f.cuando)}</dd>
                      <dt>Quién</dt>
                      <dd>{f.quien ?? 'Sin nombre'}</dd>
                      <dt>Desde</dt>
                      <dd>{etiquetaOrigen(f.origen)}</dd>
                    </dl>
                  </article>
                )}
              />
              <Pagination
                label="Páginas del registro"
                offset={(pagina - 1) * POR_PAGINA_REGISTRO}
                pageSize={POR_PAGINA_REGISTRO}
                total={registro.data?.total ?? 0}
                noun={ACCIONES}
                loading={registro.isFetching}
                onChange={(offset) => setPagina(Math.floor(offset / POR_PAGINA_REGISTRO) + 1)}
              />
            </>
          )}
        </TabPanel>
      ) : null}
    </>
  )
}

const COLUMNAS: Column<Accion>[] = [
  { key: 'cuando', header: 'Cuándo', render: (f) => formatearMomento(f.cuando) },
  { key: 'quien', header: 'Quién', render: (f) => f.quien ?? 'Sin nombre' },
  { key: 'origen', header: 'Desde', render: (f) => etiquetaOrigen(f.origen) },
  { key: 'herramienta', header: 'Qué', render: (f) => etiquetaHerramienta(f.herramienta) },
  { key: 'resultado', header: 'Cómo salió', render: (f) => <Resultado f={f} /> },
]

function Resultado({ f }: { f: Accion }) {
  if (f.aprobacionId !== null && f.origen !== 'aprobacion') {
    return <Badge tone="warning">Pidió aprobación (n.º {f.aprobacionId})</Badge>
  }
  if (f.ok) return <Badge tone="success">Bien</Badge>
  return (
    <span title={f.error ?? undefined}>
      <Badge tone="danger">Falló</Badge>
    </span>
  )
}

function TarjetaPedido({ a, companyId }: { a: Aprobacion; companyId: string }) {
  const qc = useQueryClient()
  const [rechazando, setRechazando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [verDatos, setVerDatos] = useState(false)

  const decision = useMutation({
    mutationFn: (d: 'aprobar' | 'rechazar') => decidir(a.id, d, d === 'rechazar' ? motivo : undefined),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['configuracion', companyId, 'agentes'] }),
  })

  const fallo = a.estado === 'fallida' ? errorDeResultado(a.resultado) : null
  const errorDecision =
    decision.error instanceof ErrorDecision && decision.error.codigo === 'no_disponible'
      ? 'Otro administrador ya lo decidió. La lista se actualizó.'
      : decision.error
        ? 'No se pudo completar. Revisá la conexión y probá de nuevo.'
        : null

  return (
    <article className={propios.pedido}>
      <header className={propios.cabecera}>
        <strong>n.º {a.id} · {etiquetaHerramienta(a.herramienta)}</strong>
        <Badge tone={TONO[a.estado] ?? 'neutral'}>{etiquetaEstado(a.estado)}</Badge>
      </header>
      <p className={propios.resumen}>{a.resumen}</p>
      <p className={propios.meta}>
        Lo pidió {a.pedidaPor ?? 'alguien sin nombre'} desde {etiquetaOrigen(a.origen).toLowerCase()} ·{' '}
        {formatearMomento(a.pedida)}
        {a.decidida ? ` · Decidió ${a.decididaPor ?? 'un administrador'}, ${formatearMomento(a.decidida)}` : ''}
      </p>
      {a.motivo ? <p className={propios.meta}>Motivo: {a.motivo}</p> : null}
      {fallo ? (
        <Alert tone="danger" role="note">
          {fallo}
        </Alert>
      ) : null}

      <button type="button" className={propios.ver} aria-expanded={verDatos} onClick={() => setVerDatos((v) => !v)}>
        {verDatos ? 'Ocultar los datos' : 'Ver los datos completos'}
      </button>
      {verDatos ? <pre className={propios.datos}>{JSON.stringify(a.argumentos, null, 2)}</pre> : null}

      {decision.data ? (
        <Alert tone={decision.data.estado === 'hecha' ? 'success' : 'danger'} role="status">
          {decision.data.estado === 'hecha'
            ? 'Listo: se hizo.'
            : decision.data.estado === 'rechazada'
              ? 'Rechazado.'
              : `No se pudo hacer: ${decision.data.error ?? 'error desconocido'}`}
        </Alert>
      ) : null}
      {errorDecision ? (
        <Alert tone="danger" role="alert">
          {errorDecision}
        </Alert>
      ) : null}

      {a.estado === 'pendiente' && !decision.data ? (
        rechazando ? (
          <div className={propios.rechazo}>
            <Field label="Motivo (opcional)">
              <Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            </Field>
            <div className={propios.botones}>
              <Button variant="danger" loading={decision.isPending} onClick={() => decision.mutate('rechazar')}>
                Rechazar
              </Button>
              <Button variant="ghost" disabled={decision.isPending} onClick={() => setRechazando(false)}>
                Volver
              </Button>
            </div>
          </div>
        ) : (
          <div className={propios.botones}>
            <Button variant="primary" loading={decision.isPending} onClick={() => decision.mutate('aprobar')}>
              Aprobar
            </Button>
            <Button variant="secondary" disabled={decision.isPending} onClick={() => setRechazando(true)}>
              Rechazar…
            </Button>
          </div>
        )
      ) : null}
    </article>
  )
}
