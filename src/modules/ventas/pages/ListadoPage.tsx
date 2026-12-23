import { Suspense, lazy, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { FiltrosGuardados } from '@/features/filtrosGuardados/FiltrosGuardados'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { LinkButton } from '@/components/ui/LinkButton'
import { Icon } from '@/components/icons/Icon'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Pagination } from '@/components/tables/Pagination'
import { contar } from '@/components/tables/rango'
import doc from '@/components/document/Document.module.css'
import { AvisoAutoridadStel } from '../components/AvisoAutoridadStel'
import { FiltrosDocumentos } from '../components/FiltrosDocumentos'
import { ListadoDocumentos } from '../components/ListadoDocumentos'
import { useAperturaDeAlta } from '../hooks/useAperturaDeAlta'
import { useAutoridadNumeracion } from '../hooks/useAutoridadNumeracion'
import { useDocumentos } from '../hooks/useDocumentos'
import { TAMANOS_DE_PAGINA, useFiltrosVentas } from '../hooks/useFiltrosVentas'
import { DOC_TYPE_DE, motivoBloqueo, TITULO_BANNER_STEL_SERIE_DEFECTO } from '../lib/autoridad'
import { aCsv, descargarCsv } from '../lib/csv'
import { escribeVentas } from '../lib/permisos'
import { borrarDocumento, exportarCsv } from '../services/acciones'
import { EliminarSeleccionados } from '@/components/document/EliminarSeleccionados'
import { avisoDeBorradoMasivo } from '@/components/document/borradoMasivo'

/**
 * El modal de importar OC, en carga diferida (Fase 30 · E6).
 *
 * Arrastra el visor de PDF y los servicios de IA, y la mayoría de las visitas
 * al listado no lo abren nunca. Además, importarlo de forma estática hacía que
 * el test de esta página levantara el cliente de Supabase al cargar el módulo,
 * y eso ROMPE la suite aislada —la que corre sin `.env`—.
 */
const ModalImportarOc = lazy(() =>
  import('../components/ModalImportarOc').then((m) => ({ default: m.ModalImportarOc })),
)
import { ETIQUETA_DE, type OrdenVentas, type TipoDocumento } from '../types'

export interface ListadoPageProps {
  tipo: TipoDocumento
  titulo: string
  /** Encabezado de la columna «Origen»; `null` en cotizaciones, que no tienen. */
  etiquetaOrigen: string | null
  /** Ruta de alta. Sin ella no se muestra el botón: todavía no se puede crear. */
  rutaNuevo?: string
  /** Texto del botón de alta («Nueva cotización»). */
  etiquetaNuevo?: string
}

/**
 * El listado, uno solo para los tres documentos.
 *
 * Todo pasa por el servidor: filtros, orden, página y el total exacto. Con
 * 636 documentos el legacy los traía todos para mostrar diez.
 */
/**
 * Qué es cada documento y de dónde sale, para la lista vacía (2026-12-14).
 *
 * Una persona que entra por primera vez ve «Todavía no hay notas de entrega»
 * y no tiene cómo saber que no se crean acá sino desde el pedido. Cuando el
 * documento nace en otro lado, `irA` lleva ahí.
 */
const QUE_ES: Record<TipoDocumento, { texto: string; irA?: { ruta: string; rotulo: string } }> = {
  cotizacion: {
    texto:
      'Una cotización es el presupuesto que le mandás al cliente: productos, cantidades y precios. Cuando la acepta, se convierte en pedido con un botón.',
  },
  pedido: {
    texto:
      'Un pedido es lo que el cliente ya te compró. Nace de una cotización aceptada («Generar pedido») o se carga directo acá. Desde el pedido salen la nota de entrega y la factura.',
    irA: { ruta: '/ventas/cotizaciones', rotulo: 'Ver las cotizaciones' },
  },
  entrega: {
    texto:
      'La nota de entrega dice qué mercadería se lleva el cliente y descuenta el stock. No se crea acá: se genera desde un pedido confirmado, con «Generar nota de entrega».',
    irA: { ruta: '/ventas/pedidos', rotulo: 'Ir a los pedidos' },
  },
}

const LISTADO_DE = { cotizacion: 'cotizaciones', pedido: 'pedidos', entrega: 'notas-de-entrega' } as const

export function ListadoPage({ tipo, titulo, etiquetaOrigen, rutaNuevo, etiquetaNuevo = 'Nuevo' }: ListadoPageProps) {
  const { filtros, aplicar, limpiar, hayFiltros } = useFiltrosVentas()
  const { data, isPending, isFetching, error, refetch } = useDocumentos(tipo, filtros)
  const { activa } = useEmpresa()
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set())
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)
  // El botón se muestra a quien puede escribir (admin y employee, el mismo
  // conjunto que `quotes_write`/`orders_write`). Lo que IMPIDE crear no es
  // esconder el botón: es RLS.
  const puedeCrear = rutaNuevo !== undefined && escribeVentas(activa?.rol)

  /**
   * Importar la OC del cliente (Fase 30 · E6).
   *
   * Va en la barra de los TRES listados —cotizaciones, pedidos y notas de
   * entrega— y no en el menú: es una forma de empezar una venta, así que
   * tiene que estar donde se empiezan las ventas. Como `ListadoPage` es la
   * misma para los tres, el botón se escribe una vez.
   */
  const [importando, setImportando] = useState(false)
  const puedeImportar = escribeVentas(activa?.rol)
  // Fase 12 E2.5: con STEL como autoridad no se emite. Lo impone la base.
  const autoridad = useAutoridadNumeracion()
  const docType = DOC_TYPE_DE[tipo]
  const stel = autoridad.stel(docType)
  /**
   * Fase 19 · E3: la autoridad decide si se puede CREAR, no si se puede ABRIR
   * el alta. Con una serie del ERP configurada —`COT-ERP`— el botón lleva al
   * formulario, donde la serie elegida decide: con la de por defecto «Crear»
   * sigue bloqueado con su motivo.
   */
  const apertura = useAperturaDeAlta(tipo, puedeCrear)
  const abreElAlta = apertura.abierta && !apertura.cargando
  const etiquetas = ETIQUETA_DE[tipo]

  const ordenar = (columna: OrdenVentas) => {
    // Click en la columna activa invierte; en otra, empieza descendente.
    aplicar(
      columna === filtros.orden
        ? { direccion: filtros.direccion === 'asc' ? 'desc' : 'asc' }
        : { orden: columna, direccion: 'desc' },
    )
  }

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
      for (const d of data?.filas ?? []) {
        if (marcado) n.add(d.id)
        else n.delete(d.id)
      }
      return n
    })

  const hoy = () => new Date().toISOString().slice(0, 10)

  /**
   * Exportar.
   *
   * Con documentos seleccionados exporta ésos, y son los que ya están en
   * pantalla. Sin selección exporta **lo que muestran los filtros**, pidiendo
   * las páginas al servidor: no se baja la tabla entera para filtrar después.
   */
  const exportar = useMutation({
    mutationFn: async () => {
      if (seleccionados.size > 0) {
        const filas = (data?.filas ?? []).filter((d) => seleccionados.has(d.id))
        return { contenido: aCsv(tipo, filas), filas: filas.length }
      }
      return exportarCsv(tipo, activa!.companyId, filtros)
    },
    onSuccess: ({ contenido }) => {
      descargarCsv(`${etiquetas.plural}-${hoy()}.csv`, contenido)
    },
  })

  const total = data?.total ?? 0
  // La misma regla que «Eliminar» en la ficha: no un histórico de STEL ni un
  // remito despachado. Lo demás lo decide la base, documento por documento.
  const marcados = (data?.filas ?? []).filter((d) => seleccionados.has(d.id))
  const borrables = marcados.filter(
    (d) => !d.esHistorico && !(tipo === 'entrega' && (d.estado === 'shipped' || d.estado === 'delivered')),
  )
  const filas = data?.filas ?? []
  const vacio = !isPending && !error && filas.length === 0

  const acciones = (
    <>
      {puedeImportar ? (
        <Button
          variant="info"
          icon={<Icon name="upload" size={16} />}
          onClick={() => setImportando(true)}
        >
          Importar OC
        </Button>
      ) : null}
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
      {escribeVentas(activa?.rol) && marcados.length > 0 ? (
        <EliminarSeleccionados
          elegidos={borrables}
          noSePueden={marcados.length - borrables.length}
          plural={etiquetas.plural}
          motivoNoSePueden="los históricos (de STEL) y las notas de entrega ya despachadas no se borran."
          borrar={(id, motivo) => borrarDocumento(tipo, id, motivo)}
          onListo={(r) => {
            setSeleccionados(new Set())
            setAviso({ ok: r.fallas.length === 0, texto: avisoDeBorradoMasivo(r, etiquetas.plural) })
            void refetch()
          }}
        />
      ) : null}
      {seleccionados.size > 0 ? (
        <Button variant="ghost" onClick={() => setSeleccionados(new Set())}>
          Limpiar selección
        </Button>
      ) : null}
      {puedeCrear && abreElAlta ? (
        <LinkButton to={rutaNuevo} variant="primary" icon={<Icon name="plus" size={16} />}>
          {etiquetaNuevo}
        </LinkButton>
      ) : null}
      {puedeCrear && !abreElAlta ? (
        <Button
          icon={<Icon name="plus" size={16} />}
          disabled
          aria-describedby={stel && !apertura.cargando ? 'motivo-nueva' : undefined}
        >
          {etiquetaNuevo}
        </Button>
      ) : null}
    </>
  )

  return (
    <div className={doc.listado}>
      {importando ? (
        <Suspense fallback={null}>
          <ModalImportarOc onCerrar={() => setImportando(false)} />
        </Suspense>
      ) : null}
      <PageHeader
        title={titulo}
        subtitle={isPending ? 'Cargando…' : contar(total, etiquetas)}
        actions={acciones}
      />

      {stel ? (
        // Con el alta abierta el banner NO puede decir que crear está
        // bloqueado: lo que está en STEL es la serie por defecto (Fase 19 · E3).
        <AvisoAutoridadStel
          {...(abreElAlta ? { titulo: TITULO_BANNER_STEL_SERIE_DEFECTO } : {})}
          detalle={
            abreElAlta
              ? 'Podés consultar, buscar, filtrar y exportar. La serie por defecto la numera STEL: para emitir desde el ERP hay que elegir una serie del ERP al crear.'
              : 'Podés consultar, buscar, filtrar y exportar. Crear, emitir, confirmar o despachar desde el ERP está bloqueado hasta completar la migración.'
          }
        />
      ) : null}
      {puedeCrear && stel && !abreElAlta && !apertura.cargando ? (
        <p id="motivo-nueva" className={doc.motivo}>
          {motivoBloqueo(docType)}
        </p>
      ) : null}

      {exportar.error ? (
        <Alert tone="danger" role="alert" title="No se pudo exportar">
          <p>{exportar.error.message}</p>
        </Alert>
      ) : null}
      {aviso ? (
        <Alert tone={aviso.ok ? 'success' : 'warning'} role="status">
          <p>{aviso.texto}</p>
        </Alert>
      ) : null}

      <FiltrosDocumentos
        tipo={tipo}
        filtros={filtros}
        hayFiltros={hayFiltros}
        onAplicar={aplicar}
        onLimpiar={limpiar}
      />
      <FiltrosGuardados listado={LISTADO_DE[tipo]} hayFiltros={hayFiltros} onLimpiar={limpiar} />

      {error ? (
        <ErrorState
          title="No se pudo leer el listado."
          description="Revisá la conexión y volvé a intentar."
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : vacio ? (
        hayFiltros ? (
          <EmptyState
            icon="search"
            title="Sin resultados para estos filtros"
            description={`No hay ${etiquetas.plural} que coincidan. Probá con otro cliente, estado o fecha.`}
            action={
              <Button variant="secondary" onClick={limpiar}>
                Limpiar filtros
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon="inbox"
            title={`Todavía no hay ${etiquetas.plural}`}
            description={QUE_ES[tipo].texto}
            action={
              puedeCrear && abreElAlta ? (
                <LinkButton to={rutaNuevo} variant="primary" icon={<Icon name="plus" size={16} />}>
                  {etiquetaNuevo}
                </LinkButton>
              ) : QUE_ES[tipo].irA ? (
                <LinkButton to={QUE_ES[tipo].irA.ruta} variant="secondary" icon={<Icon name="arrow-right" size={16} />}>
                  {QUE_ES[tipo].irA.rotulo}
                </LinkButton>
              ) : undefined
            }
          />
        )
      ) : (
        <>
          <ListadoDocumentos
            filas={filas}
            orden={filtros.orden}
            direccion={filtros.direccion}
            onOrdenar={ordenar}
            etiquetaOrigen={etiquetaOrigen}
            cargando={isPending}
            seleccionados={seleccionados}
            onSeleccionar={marcar}
            onSeleccionarTodos={marcarTodos}
          />
          <Pagination
            offset={(filtros.pagina - 1) * filtros.porPagina}
            pageSize={filtros.porPagina}
            total={total}
            noun={etiquetas}
            loading={isFetching}
            onChange={(offset) => aplicar({ pagina: Math.floor(offset / filtros.porPagina) + 1 })}
            pageSizeOptions={TAMANOS_DE_PAGINA}
            onPageSizeChange={(porPagina) => aplicar({ porPagina })}
          />
        </>
      )}
    </div>
  )
}
