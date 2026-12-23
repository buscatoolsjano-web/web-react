import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { FiltrosGuardados } from '@/features/filtrosGuardados/FiltrosGuardados'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/icons/Icon'
import { LinkButton } from '@/components/ui/LinkButton'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { FilterBar } from '@/components/filters/FilterBar'
import { Field } from '@/components/forms/Field'
import { Input, Select } from '@/components/forms/controls'
import { contar } from '@/components/tables/rango'
import doc from '@/components/document/Document.module.css'
import { permisosDe } from '../lib/permisos'
import { descargarCsv, recepcionesACsv } from '../lib/csv'
import { borrarRecepcion, exportarRecepciones } from '../services/recepciones'
import { EliminarSeleccionados } from '@/components/document/EliminarSeleccionados'
import { avisoDeBorradoMasivo } from '@/components/document/borradoMasivo'
import { ListadoRecepciones } from '../components/ListadoRecepciones'
import { Paginador } from '../components/Paginador'
import { useDepositos, useRecepciones } from '../hooks/useRecepciones'
import { useFiltrosRecepciones } from '../hooks/useFiltrosRecepciones'
import { useProveedores } from '../hooks/useProveedores'
import { FILTROS_INICIALES, type FiltrosRecepciones, type OrdenRecepciones } from '../types'

const RECEPCIONES = { singular: 'recepción', plural: 'recepciones' }

/** Cuántos filtros hay puestos, sin contar el buscador que está a la vista. */
function contarActivos(f: FiltrosRecepciones): number {
  return [
    f.proveedorId !== null,
    f.pedidoId !== null,
    f.estado !== '',
    f.depositoId !== null,
    f.desde !== '',
    f.hasta !== '',
  ].filter(Boolean).length
}

/**
 * El listado de recepciones.
 *
 * Sin columna de importe: una recepción **no está valorizada** en el schema y
 * no se inventó una. Los filtros se pliegan en mobile, igual que en pedidos.
 */
export function RecepcionesPage() {
  const { filtros, aplicar, limpiar, hayFiltros } = useFiltrosRecepciones()
  const { data, isPending, isFetching, error, refetch } = useRecepciones(filtros)
  const { activa } = useEmpresa()
  const permisos = permisosDe(activa)
  const depositos = useDepositos()
  const proveedores = useProveedores({
    ...FILTROS_INICIALES,
    porPagina: 100,
    orden: 'nombre',
    direccion: 'asc',
  })

  const [texto, setTexto] = useState(filtros.q)
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set())
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)

  // Si el filtro cambia desde afuera hay que reflejarlo en el input. Se ajusta
  // DURANTE el render, no en un useEffect.
  const [qPrevia, setQPrevia] = useState(filtros.q)
  if (qPrevia !== filtros.q) {
    setQPrevia(filtros.q)
    setTexto(filtros.q)
  }

  useEffect(() => {
    if (texto === filtros.q) return
    const id = setTimeout(() => aplicar({ q: texto }), 300)
    return () => clearTimeout(id)
  }, [texto, filtros.q, aplicar])

  /**
   * Exportar.
   *
   * Se lleva lo que muestran los filtros. **Sin importes**: la recepción no
   * está valorizada y no se le inventa un precio para llenar una columna.
   *
   * Va acá arriba, antes del `return` por permisos: un hook después de un
   * retorno temprano cambia el orden de los hooks entre renders.
   */
  const exportar = useMutation({
    // Con notas marcadas se llevan ésas, igual que en ventas.
    mutationFn: async () =>
      seleccionados.size > 0
        ? { filas: (data?.filas ?? []).filter((r) => seleccionados.has(r.id)) }
        : exportarRecepciones(activa!.companyId, filtros),
    onSuccess: ({ filas }) =>
      descargarCsv(
        `recepciones-${new Date().toISOString().slice(0, 10)}.csv`,
        recepcionesACsv(filas),
      ),
  })

  const ordenar = (columna: OrdenRecepciones) => {
    aplicar(
      columna === filtros.orden
        ? { direccion: filtros.direccion === 'asc' ? 'desc' : 'asc' }
        : { orden: columna, direccion: 'desc' },
    )
  }

  if (!permisos.verProveedores) {
    return (
      <div className={doc.listado}>
        <PageHeader title="Notas de entrega de proveedor" />
        <Alert tone="neutral">
          <p>Tu rol no tiene acceso a Compras. La sección es de administradores y empleados.</p>
        </Alert>
      </div>
    )
  }

  const total = data?.total ?? 0
  const filas = data?.filas ?? []
  // Sólo un borrador se borra: una confirmada ya movió stock.
  const marcados = filas.filter((r) => seleccionados.has(r.id))
  const borrables = marcados.filter((r) => r.estado === 'draft')

  const marcar = (id: string, marcado: boolean) =>
    setSeleccionados((s) => {
      const n = new Set(s)
      if (marcado) n.add(id)
      else n.delete(id)
      return n
    })
  const marcarTodos = (marcado: boolean) =>
    setSeleccionados((s) => {
      const n = new Set(s)
      for (const r of filas) {
        if (marcado) n.add(r.id)
        else n.delete(r.id)
      }
      return n
    })

  return (
    <div className={doc.listado}>
      <PageHeader
        title="Notas de entrega de proveedor"
        subtitle={isPending ? 'Cargando…' : contar(total, RECEPCIONES)}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Icon name="download" size={16} />}
              loading={exportar.isPending}
              disabled={total === 0}
              onClick={() => exportar.mutate()}
            >
              {exportar.isPending
                ? 'Exportando…'
                : seleccionados.size > 0
                  ? `Exportar ${seleccionados.size} a CSV`
                  : 'Exportar a CSV'}
            </Button>
            {permisos.editarProveedor && marcados.length > 0 ? (
              <EliminarSeleccionados
                elegidos={borrables}
                noSePueden={marcados.length - borrables.length}
                plural={RECEPCIONES.plural}
                motivoNoSePueden="sólo se borran las que están en borrador (una confirmada ya movió stock)."
                borrar={borrarRecepcion}
                onListo={(r) => {
                  setSeleccionados(new Set())
                  setAviso({ ok: r.fallas.length === 0, texto: avisoDeBorradoMasivo(r, RECEPCIONES.plural) })
                  void refetch()
                }}
              />
            ) : null}
            {seleccionados.size > 0 ? (
              <Button variant="ghost" onClick={() => setSeleccionados(new Set())}>
                Limpiar selección
              </Button>
            ) : null}
          </>
        }
      />

      {aviso ? (
        <Alert tone={aviso.ok ? 'success' : 'warning'} role="status">
          <p>{aviso.texto}</p>
        </Alert>
      ) : null}

      <Alert tone="info">
        <p>Una nota de entrega de proveedor se crea desde un pedido de compra confirmado, con el botón «Recibir mercadería».</p>
      </Alert>

      {exportar.error ? (
        <Alert tone="danger" role="alert" title="No se pudo exportar">
          <p>{exportar.error.message}</p>
        </Alert>
      ) : null}

      <FilterBar
        activeCount={contarActivos(filtros)}
        hasFilters={hayFiltros}
        onClear={limpiar}
        search={
          <Field label="Buscar por número, proveedor, documento o pedido" hideLabel>
            <Input type="search" placeholder="Número, proveedor, documento o pedido…" value={texto} onChange={(e) => setTexto(e.target.value)} />
          </Field>
        }
      >
        <Field label="Proveedor" hideLabel>
          <Select value={filtros.proveedorId ?? ''} onChange={(e) => aplicar({ proveedorId: e.target.value || null })}>
            <option value="">Todos los proveedores</option>
            {(proveedores.data?.filas ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.razonSocial}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Estado" hideLabel>
          <Select value={filtros.estado} onChange={(e) => aplicar({ estado: e.target.value })}>
            <option value="">Borradores y confirmadas</option>
            <option value="draft">Borradores</option>
            <option value="confirmed">Confirmadas</option>
          </Select>
        </Field>

        {(depositos.data ?? []).length > 1 ? (
          <Field label="Depósito" hideLabel>
            <Select value={filtros.depositoId ?? ''} onChange={(e) => aplicar({ depositoId: e.target.value || null })}>
              <option value="">Todos los depósitos</option>
              {(depositos.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        <Field label="Desde">
          <Input type="date" value={filtros.desde} onChange={(e) => aplicar({ desde: e.target.value })} />
        </Field>
        <Field label="Hasta">
          <Input type="date" value={filtros.hasta} onChange={(e) => aplicar({ hasta: e.target.value })} />
        </Field>
      </FilterBar>
      <FiltrosGuardados listado="recepciones" hayFiltros={hayFiltros} onLimpiar={limpiar} />

      {error ? (
        <ErrorState title="No se pudo leer el listado." description="Revisá la conexión y volvé a intentar." onRetry={() => void refetch()} retrying={isFetching} />
      ) : !isPending && filas.length === 0 ? (
        hayFiltros ? (
          <EmptyState
            icon="search"
            title="Sin resultados para estos filtros"
            description="No hay notas de entrega de proveedor que coincidan. Probá con otro proveedor, estado o fecha."
            action={
              <Button variant="secondary" onClick={limpiar}>
                Limpiar filtros
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon="package"
            title="Todavía no hay notas de entrega de proveedor"
            description="Registran la mercadería que te llega de un proveedor y suman el stock. Se generan desde un pedido de compra confirmado, con «Recibir mercadería»."
            action={
              <LinkButton to="/compras/pedidos" variant="secondary" icon={<Icon name="arrow-right" size={16} />}>
                Ir a los pedidos de compra
              </LinkButton>
            }
          />
        )
      ) : (
        <>
          <ListadoRecepciones
            filas={filas}
            orden={filtros.orden}
            direccion={filtros.direccion}
            onOrdenar={ordenar}
            cargando={isPending}
            seleccionados={seleccionados}
            onSeleccionar={marcar}
            onSeleccionarTodos={marcarTodos}
          />
          <Paginador
            pagina={filtros.pagina}
            porPagina={filtros.porPagina}
            total={total}
            cargando={isFetching}
            onIr={(pagina) => aplicar({ pagina })}
            onTamano={(porPagina) => aplicar({ porPagina })}
            sustantivo={RECEPCIONES}
          />
        </>
      )}
    </div>
  )
}
