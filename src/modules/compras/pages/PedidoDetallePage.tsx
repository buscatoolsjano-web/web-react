import { Suspense, lazy, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { LinkButton } from '@/components/ui/LinkButton'
import { Spinner } from '@/components/ui/Spinner'
import { Icon } from '@/components/icons/Icon'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { ActionBar } from '@/components/document/ActionBar'
import docUi from '@/components/document/Document.module.css'
import { ChipEstado, ChipRecepcion } from '../components/ChipEstado'
import { FormularioPedido } from '../components/FormularioPedido'
import { ModalImpresionCompras } from '../components/ModalImpresionCompras'
import { PanelAdjuntosCompras } from '../components/PanelAdjuntosCompras'
import { PanelRelacionadosPedido } from '../components/PanelRelacionadosPedido'
import { CadenaCompra, NotaPasoSiguiente } from '../components/CadenaCompra'
import { ModalDeshacerCompra } from '../components/ModalDeshacerCompra'
import { ModalRecibirTodo } from '../components/ModalRecibirTodo'
import { useAccionesCompra, useCadenaCompra } from '../hooks/useCadenaCompra'
import { pasoSiguiente } from '../lib/pasoSiguiente'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import editor from '@/modules/ventas/pages/EditorCotizacion.module.css'
import { VistaPreviaPedidoCompra } from '../components/VistaPreviaPedidoCompra'
import { editabilidadDe } from '../lib/estados'
import { problemasDeLinea } from '../lib/lineas'
import { formatearFecha, formatearFechaHora, formatearImporte } from '../lib/formato'
import { permisosDe } from '../lib/permisos'
import { imprimiblePedido } from '../lib/impresion'
import { historialDeEntidad } from '../services/auditoria'
import { etiquetaDeTratamiento } from '../lib/tratamientos'
import { CLASES_PEDIDO } from '../services/adjuntosCompras'
import { validarPedido, type DatosPedidoCompra, type ErrorDePedido } from '../lib/validacion'
import {
  useEstadoPedido,
  useGuardarPedido,
  useLineasDePedido,
  usePedido,
  useRelacionadosDePedido,
} from '../hooks/usePedidos'
import { obtenerProveedorBreve, type ProveedorBuscado } from '../services/catalogo'
import type { LineaPedidoCompra, PedidoCompraDetalle } from '../types'
import styles from './ProveedorDetallePage.module.css'

// El composer de Emails pesa: se baja recién al tocar «Enviar al proveedor».
const ModalEnviarPedidoCompra = lazy(() =>
  import('../components/ModalEnviarPedidoCompra').then((m) => ({
    default: m.ModalEnviarPedidoCompra,
  })),
)

type Pestana = 'pedido' | 'adjuntos' | 'relacionados'

const PESTANAS: { clave: Pestana; etiqueta: string }[] = [
  { clave: 'pedido', etiqueta: 'Pedido' },
  { clave: 'adjuntos', etiqueta: 'Adjuntos' },
  { clave: 'relacionados', etiqueta: 'Relacionados' },
]

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className={styles.dato}>
      <dt className={styles.datoEtiqueta}>{etiqueta}</dt>
      <dd className={styles.datoValor}>{children}</dd>
    </div>
  )
}

function Falta({ children }: { children: ReactNode }) {
  return <span className={styles.falta}>{children}</span>
}

function aFormulario(p: PedidoCompraDetalle): DatosPedidoCompra {
  return {
    proveedorId: p.proveedorId,
    moneda: p.moneda,
    tipoCambio: p.tipoCambio === null ? '' : String(p.tipoCambio),
    fecha: p.fecha,
    fechaEstimada: p.fechaEstimada ?? '',
    formaPago: p.formaPago ?? '',
    notas: p.notas ?? '',
  }
}

/**
 * La ficha del pedido de compra.
 *
 * Qué se puede tocar lo decide el estado, y lo decide **el servidor**: los
 * triggers `app.proteger_estado_pedido_compra()` y
 * `app.proteger_lineas_pedido_compra()` rechazan lo que no corresponde aunque
 * la escritura venga de un script. Los controles deshabilitados de acá son
 * para no ofrecer una acción que va a fallar.
 *
 * **Confirmar no mueve stock.** Es una transición comercial: el pedido se le
 * mandó al proveedor. El stock entra recién con la nota de entrega de proveedor.
 */
export function PedidoDetallePage() {
  const { id } = useParams<{ id: string }>()
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  const permisos = permisosDe(activa)
  const navegar = useNavigate()

  const { data: pedido, isPending, error } = usePedido(id)
  const lineasServidor = useLineasDePedido(id)
  const relacionados = useRelacionadosDePedido(id)
  const guardar = useGuardarPedido(id ?? '')
  const estado = useEstadoPedido(id ?? '')
  const cadena = useCadenaCompra('pedido', id)
  const acciones = useAccionesCompra()
  // «Recibir todo» (false) o «Ya llegó todo» con la factura (true).
  const [recibiendo, setRecibiendo] = useState<boolean | null>(null)

  const [pestana, setPestana] = useState<Pestana>('pedido')
  const [editando, setEditando] = useState(false)
  const [datos, setDatos] = useState<DatosPedidoCompra | null>(null)
  const [lineas, setLineas] = useState<LineaPedidoCompra[] | null>(null)
  // El proveedor elegido mientras se edita: el de la consulta es el guardado.
  const [proveedorEditado, setProveedorEditado] = useState<ProveedorBuscado | null>(null)
  const [errores, setErrores] = useState<ErrorDePedido[]>([])
  const [confirmando, setConfirmando] = useState(false)
  // Deshacer la compra entera (null = cerrado; true = además borrar).
  const [deshaciendo, setDeshaciendo] = useState<boolean | null>(null)
  // La hoja al costado (Fase 236): sola con 1280 px o más, salvo que la
  // persona la abra o la cierre.
  const pantallaAncha = useMediaQuery('(min-width: 1280px)')
  const [previaPedida, setPreviaPedida] = useState<boolean | null>(null)
  const verPrevia = previaPedida ?? pantallaAncha
  const [aviso, setAviso] = useState<string | null>(null)
  const [imprimiendo, setImprimiendo] = useState(false)
  const [enviando, setEnviando] = useState(false)

  const proveedor = useQuery<ProveedorBuscado | null>({
    queryKey: ['compras', companyId, 'proveedor-breve', pedido?.proveedorId],
    queryFn: () => obtenerProveedorBreve(companyId!, pedido!.proveedorId),
    enabled: companyId !== null && !!pedido,
    staleTime: 5 * 60_000,
  })

  // El último envío al proveedor (queda en la auditoría del pedido).
  const envios = useQuery({
    queryKey: ['compras', companyId, 'envios-pedido', id],
    queryFn: async () =>
      (await historialDeEntidad(companyId!, 'purchase_order', id!, 50)).filter(
        (e) => e.accion === 'emailed',
      ),
    enabled: companyId !== null && !!id,
    staleTime: 30_000,
  })
  const ultimoEnvio = envios.data?.[0] ?? null
  const paraUltimoEnvio = (ultimoEnvio?.diff as { para?: string[] } | null)?.para ?? []

  if (isPending) {
    return (
      <p className={styles.nota} role="status">
        <Spinner size={20} /> Cargando pedido de compra…
      </p>
    )
  }

  if (error) {
    return <ErrorState title="No se pudo leer el pedido de compra." description={error.message} />
  }

  if (!pedido) {
    return (
      <EmptyState
        headingLevel={1}
        icon="search"
        title="No se encontró el pedido de compra"
        description="Puede que no exista o que no tengas acceso: Compras es de administradores y empleados."
        action={
          <LinkButton to="/compras/pedidos" icon={<Icon name="arrow-left" size={16} />}>
            Volver a Pedidos de compra
          </LinkButton>
        }
      />
    )
  }

  const puede = editabilidadDe(pedido.estado, pedido.conRecepcion)
  const escribe = permisos.editarProveedor
  const datosActuales = datos ?? aFormulario(pedido)
  const lineasActuales = lineas ?? lineasServidor.data ?? []
  const sinGuardar = editando && (datos !== null || lineas !== null)
  const proveedorActual = (editando ? proveedorEditado : null) ?? proveedor.data ?? null
  const cambiarCabecera = (cambios: Partial<DatosPedidoCompra>) => {
    const siguiente = { ...datosActuales, ...cambios }
    setDatos(siguiente)
    if (errores.length > 0) setErrores(validarPedido(siguiente))
  }
  const elegirProveedor = (p: ProveedorBuscado | null) => {
    setProveedorEditado(p)
    setDatos({ ...datosActuales, proveedorId: p?.id ?? '' })
  }

  const empezarEdicion = () => {
    setDatos(aFormulario(pedido))
    setLineas([...(lineasServidor.data ?? [])])
    setErrores([])
    setEditando(true)
  }

  const salirDeEdicion = () => {
    setDatos(null)
    setLineas(null)
    setProveedorEditado(null)
    setErrores([])
    setEditando(false)
  }

  const problemas = lineasActuales.flatMap((l) => problemasDeLinea(l))

  const guardarTodo = async () => {
    const encontrados = validarPedido(datosActuales)
    setErrores(encontrados)
    if (encontrados.length > 0 || problemas.length > 0) return
    try {
      await guardar.cabecera.mutateAsync({
        datos: datosActuales,
        puedeIdentidad: puede.identidad,
      })
      if (puede.lineas)
        await guardar.lineas.mutateAsync({
          lineas: lineasActuales,
          guardadas: pedido.conRecepcion ? (lineasServidor.data ?? []) : undefined,
        })
      salirDeEdicion()
    } catch {
      // El mensaje ya queda en `guardar.*.error`; no se sale de edición para
      // no perder lo escrito.
    }
  }

  const errorAlGuardar = guardar.cabecera.error?.message ?? guardar.lineas.error?.message ?? null

  // Qué sigue en la compra (2026-12-14): el botón principal y la nota lo dicen.
  const siguiente = cadena.data ? pasoSiguiente(cadena.data) : null
  const irAlSiguiente =
    escribe && siguiente?.destino && siguiente.boton && siguiente.tipo !== 'confirmar'
      ? { to: siguiente.destino, label: siguiente.boton }
      : null
  const tieneDocumentos =
    (cadena.data?.recepciones.length ?? 0) > 0 || (cadena.data?.facturas.length ?? 0) > 0
  // Volver a borrador: confirmado y sin nada vivo que haya salido de él.
  const sinDocumentosVivos =
    !!cadena.data &&
    cadena.data.recepciones.every((r) => r.estado === 'cancelled') &&
    cadena.data.facturas.every((f) => f.estado === 'cancelled')
  const puedeVolverABorrador = escribe && pedido.estado === 'confirmed' && sinDocumentosVivos
  const facturarTodo = () =>
    acciones.facturarPedido.mutate(pedido.id, {
      onSuccess: (r) => void navegar(`/compras/facturas/${r.facturaId}`),
    })
  const errorDeAccion =
    acciones.facturarPedido.error?.message ?? acciones.pedidoABorrador.error?.message ?? null

  return (
    <div className={docUi.pagina}>
      {enviando ? (
        <Suspense fallback={null}>
          <ModalEnviarPedidoCompra
            pedidoId={pedido.id}
            proveedorId={pedido.proveedorId}
            doc={imprimiblePedido(pedido, lineasServidor.data ?? [], etiquetaDeTratamiento)}
            onCerrar={() => setEnviando(false)}
          />
        </Suspense>
      ) : null}

      {imprimiendo ? (
        <ModalImpresionCompras
          doc={imprimiblePedido(pedido, lineasServidor.data ?? [], etiquetaDeTratamiento)}
          onCerrar={() => setImprimiendo(false)}
        />
      ) : null}

      <PageHeader
        back={{ to: '/compras/pedidos', label: 'Pedidos de compra' }}
        title={pedido.numero}
        status={
          <>
            <ChipEstado estado={pedido.estado} />
            <ChipRecepcion estado={pedido.estadoRecepcion} />
          </>
        }
        subtitle={
          <>
            <Link className={docUi.enlace} to={`/compras/proveedores/${pedido.proveedorId}`}>
              {pedido.proveedor}
            </Link>
            {' · '}
            {formatearFecha(pedido.fecha)}
            {ultimoEnvio ? (
              <>
                {' · '}
                Enviado al proveedor el {formatearFechaHora(ultimoEnvio.fecha)}
                {paraUltimoEnvio.length > 0 ? ` a ${paraUltimoEnvio.join(', ')}` : ''}
              </>
            ) : null}
          </>
        }
        actions={
          <div className={docUi.importe}>
            <span className={docUi.importeValor}>
              {formatearImporte(pedido.total, pedido.moneda)}
            </span>
            <span className={docUi.importeLabel}>Total</span>
          </div>
        }
      />

      {pedido.estado === 'cancelled' ? (
        <Alert tone="neutral">
          <p>
            Este pedido está <strong>cancelado</strong>: no se modifica ni se reabre. Si hace falta
            uno parecido, duplicalo. Si no tiene que quedar, eliminalo junto con lo que salió de él:
            el motivo queda en Configuración → Borrados.
          </p>
        </Alert>
      ) : null}

      {pedido.conRecepcion ? (
        <Alert tone="info">
          <p>
            Este pedido ya tiene mercadería recibida. Con «Editar» se pueden{' '}
            <strong>agregar productos</strong> y cambiar lo que todavía no llegó; lo recibido no se
            saca ni baja de lo que entró. Para volver atrás, «Deshacer compra» anula todo lo que
            salió del pedido, en orden.
          </p>
        </Alert>
      ) : pedido.estado === 'confirmed' ? (
        <Alert tone="info">
          <p>
            Este pedido está confirmado: el proveedor ya lo tiene. El proveedor, la moneda y la
            fecha no se cambian (para eso, «Volver a borrador»), y{' '}
            <strong>cada cambio queda registrado</strong>.
          </p>
        </Alert>
      ) : null}

      {errorDeAccion ? (
        <Alert tone="danger" role="alert" title="No se pudo completar la acción">
          <p>{errorDeAccion}</p>
        </Alert>
      ) : null}
      {aviso ? (
        <Alert tone="warning" role="alert">
          <p>{aviso}</p>
        </Alert>
      ) : null}
      {estado.confirmar.error ||
      estado.cancelar.error ||
      estado.duplicar.error ||
      estado.borrar.error ? (
        <Alert tone="danger" role="alert" title="No se pudo completar la acción">
          <p>
            {estado.confirmar.error?.message ??
              estado.cancelar.error?.message ??
              estado.borrar.error?.message ??
              estado.duplicar.error?.message}
          </p>
        </Alert>
      ) : null}

      {!editando ? (
        <ActionBar
          pasos={
            cadena.data ? (
              <CadenaCompra cadena={cadena.data} actual="pedido" siguiente={siguiente} />
            ) : null
          }
          note={<NotaPasoSiguiente paso={siguiente} />}
          primary={
            irAlSiguiente && siguiente?.tipo === 'recibir' ? (
              // Recibir todo de una: arma la nota de entrega y la confirma.
              <Button icon={<Icon name="check" size={16} />} onClick={() => setRecibiendo(false)}>
                Recibir todo
              </Button>
            ) : irAlSiguiente && siguiente?.tipo === 'facturar' ? (
              // Facturar todo lo recibido: queda la factura en borrador.
              <Button
                icon={<Icon name="arrow-right" size={16} />}
                loading={acciones.facturarPedido.isPending}
                onClick={facturarTodo}
              >
                Facturar todo
              </Button>
            ) : irAlSiguiente ? (
              // El paso siguiente de la compra: recibir, confirmar la nota de
              // entrega, facturar lo recibido o registrar la factura.
              <LinkButton
                to={irAlSiguiente.to}
                variant="primary"
                icon={<Icon name="arrow-right" size={16} />}
              >
                {irAlSiguiente.label}
              </LinkButton>
            ) : escribe && puede.confirmar ? (
              <Button icon={<Icon name="check" size={16} />} onClick={() => setConfirmando(true)}>
                Confirmar pedido
              </Button>
            ) : null
          }
          secondary={
            <>
              {irAlSiguiente && siguiente?.tipo === 'recibir' ? (
                <LinkButton to={irAlSiguiente.to} variant="secondary">
                  Recibir una parte
                </LinkButton>
              ) : null}
              {irAlSiguiente && siguiente?.tipo === 'facturar' ? (
                <LinkButton to={irAlSiguiente.to} variant="secondary">
                  Elegir qué facturar
                </LinkButton>
              ) : null}
              {escribe && puede.confirmar ? (
                // Compra directa: la mercadería ya está acá.
                <Button variant="secondary" onClick={() => setRecibiendo(true)}>
                  Ya llegó todo
                </Button>
              ) : null}
              {puedeVolverABorrador ? (
                <Button
                  variant="secondary"
                  loading={acciones.pedidoABorrador.isPending}
                  onClick={() => acciones.pedidoABorrador.mutate(pedido.id)}
                >
                  Volver a borrador
                </Button>
              ) : null}
              {escribe && puede.cabecera ? (
                <Button
                  variant="secondary"
                  icon={<Icon name="edit" size={16} />}
                  onClick={empezarEdicion}
                >
                  Editar
                </Button>
              ) : null}
              {/* Imprimir: el pedido es lo que se le manda al proveedor. Se
                  arma con los snapshots guardados, nunca con el catálogo de hoy. */}
              <Button
                variant="secondary"
                icon={<Icon name="printer" size={16} />}
                onClick={() => setImprimiendo(true)}
              >
                Imprimir
              </Button>
              {/* La hoja al costado, como en Ventas (Fase 236). */}
              <Button
                variant="secondary"
                icon={<Icon name={verPrevia ? 'eye-off' : 'eye'} size={16} />}
                onClick={() => setPreviaPedida(!verPrevia)}
                aria-expanded={verPrevia}
                aria-label={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
                title={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
              />
              {escribe && pedido.estado !== 'cancelled' ? (
                <Button
                  variant="secondary"
                  icon={<Icon name="mail" size={16} />}
                  onClick={() => setEnviando(true)}
                >
                  Enviar al proveedor
                </Button>
              ) : null}
              {escribe ? (
                <Button
                  variant="secondary"
                  loading={estado.duplicar.isPending}
                  onClick={() =>
                    estado.duplicar.mutate(undefined, {
                      onSuccess: (nuevo) => void navegar(`/compras/pedidos/${nuevo}`),
                    })
                  }
                >
                  {estado.duplicar.isPending ? 'Duplicando…' : 'Duplicar'}
                </Button>
              ) : null}
            </>
          }
          danger={
            escribe ? (
              <>
                {pedido.estado !== 'cancelled' ? (
                  <Button variant="secondary" onClick={() => setDeshaciendo(false)}>
                    {tieneDocumentos ? 'Deshacer compra' : 'Cancelar pedido'}
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  icon={<Icon name="trash" size={16} />}
                  onClick={() => setDeshaciendo(true)}
                >
                  Eliminar
                </Button>
              </>
            ) : null
          }
        />
      ) : null}

      <nav className={styles.pestanas} aria-label="Secciones del pedido">
        {PESTANAS.map((p) => (
          <button
            key={p.clave}
            type="button"
            className={p.clave === pestana ? styles.pestanaActiva : styles.pestana}
            aria-current={p.clave === pestana ? 'true' : undefined}
            onClick={() => setPestana(p.clave)}
          >
            {p.etiqueta}
          </button>
        ))}
      </nav>

      <div
        className={
          pestana === 'pedido' && verPrevia && pantallaAncha ? editor.conPrevia : undefined
        }
      >
        <section className={`${styles.bloque} ${editor.columnaEditor}`}>
          {pestana === 'pedido' && editando ? (
            <>
              {sinGuardar ? (
                <Alert tone="warning">
                  <p>
                    Hay cambios sin guardar. Los totales que se ven son una cuenta provisoria; el
                    que vale lo calcula el servidor al guardar.
                  </p>
                </Alert>
              ) : null}

              <FormularioPedido
                datos={datosActuales}
                errores={errores}
                lineas={lineasActuales}
                proveedor={proveedorActual}
                moneda={datosActuales.moneda}
                editaIdentidad={puede.identidad}
                editaLogistica={puede.logistica}
                editaLineas={puede.lineas}
                totalesServidor={{
                  subtotal: pedido.subtotal,
                  impuesto: pedido.impuesto,
                  total: pedido.total,
                }}
                sinGuardar={sinGuardar}
                onCambiarCabecera={cambiarCabecera}
                onProveedor={elegirProveedor}
                onCambiarLineas={setLineas}
              />

              {errorAlGuardar ? (
                <Alert tone="danger" role="alert" title="No se pudo guardar">
                  <p>{errorAlGuardar}</p>
                </Alert>
              ) : null}

              <div className={styles.acciones}>
                <Button
                  icon={<Icon name="check" size={16} />}
                  loading={guardar.cabecera.isPending || guardar.lineas.isPending}
                  onClick={() => void guardarTodo()}
                >
                  {guardar.cabecera.isPending || guardar.lineas.isPending
                    ? 'Guardando…'
                    : 'Guardar cambios'}
                </Button>
                <Button variant="ghost" onClick={salirDeEdicion}>
                  Cancelar
                </Button>
              </div>
            </>
          ) : null}

          {pestana === 'pedido' && !editando ? (
            <>
              <dl className={styles.datos}>
                <Dato etiqueta="Proveedor">
                  <Link className={styles.enlace} to={`/compras/proveedores/${pedido.proveedorId}`}>
                    {pedido.proveedor}
                  </Link>
                </Dato>
                <Dato etiqueta="Fecha del pedido">{formatearFecha(pedido.fecha)}</Dato>
                <Dato etiqueta="Llegada estimada">
                  {pedido.fechaEstimada ? (
                    formatearFecha(pedido.fechaEstimada)
                  ) : (
                    <Falta>todavía no se sabe</Falta>
                  )}
                </Dato>
                <Dato etiqueta="Moneda">{pedido.moneda}</Dato>
                <Dato etiqueta="Tipo de cambio">
                  {pedido.tipoCambio ?? <Falta>sin tipo de cambio</Falta>}
                </Dato>
                <Dato etiqueta="Condición de pago">
                  {pedido.formaPago ?? <Falta>no definida</Falta>}
                </Dato>
                <Dato etiqueta="Creado por">{pedido.autor ?? <Falta>—</Falta>}</Dato>
                <Dato etiqueta="Última modificación">
                  {formatearFechaHora(pedido.actualizadoEn)}
                </Dato>
              </dl>

              {pedido.notas ? <p className={styles.notas}>{pedido.notas}</p> : null}

              <FormularioPedido
                datos={datosActuales}
                errores={[]}
                lineas={lineasActuales}
                proveedor={proveedor.data ?? null}
                moneda={pedido.moneda}
                editaIdentidad={false}
                editaLogistica={false}
                editaLineas={false}
                mostrarCabecera={false}
                totalesServidor={{
                  subtotal: pedido.subtotal,
                  impuesto: pedido.impuesto,
                  total: pedido.total,
                }}
                sinGuardar={false}
                onCambiarCabecera={() => {}}
                onProveedor={() => {}}
                onCambiarLineas={() => {}}
              />
            </>
          ) : null}

          {pestana === 'adjuntos' ? (
            <PanelAdjuntosCompras
              entidad="purchase_order"
              entidadId={pedido.id}
              clases={CLASES_PEDIDO}
              puedeEditar={escribe && pedido.estado !== 'cancelled'}
            />
          ) : null}

          {pestana === 'relacionados' ? (
            <PanelRelacionadosPedido
              pedido={pedido}
              datos={relacionados.data}
              cargando={relacionados.isPending}
            />
          ) : null}
        </section>

        {pestana === 'pedido' && verPrevia ? (
          <div className={editor.columnaPrevia}>
            <VistaPreviaPedidoCompra
              numero={pedido.numero}
              datos={datosActuales}
              proveedor={proveedorActual}
              lineas={lineasActuales}
              /* Editando, la hoja completa el mismo pedido (Fase 241). */
              edicion={
                editando
                  ? {
                      identidad: puede.identidad,
                      logistica: puede.logistica,
                      lineas: puede.lineas,
                      onCabecera: cambiarCabecera,
                      onProveedor: elegirProveedor,
                      onLineas: setLineas,
                    }
                  : null
              }
            />
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirmando}
        title={`¿Confirmar el pedido ${pedido.numero}?`}
        description="Queda como enviado al proveedor: el proveedor, la moneda y la fecha ya no se cambian. Confirmar no mueve stock."
        confirmLabel="Confirmar pedido"
        cancelLabel="Volver"
        busy={estado.confirmar.isPending}
        onCancel={() => setConfirmando(false)}
        onConfirm={() =>
          estado.confirmar.mutate(undefined, {
            onSuccess: (ok) => {
              setConfirmando(false)
              if (!ok) setAviso('Alguien más ya cambió el estado de este pedido.')
            },
            onError: () => setConfirmando(false),
          })
        }
      />
      <ModalRecibirTodo
        open={recibiendo !== null}
        pedidoId={pedido.id}
        numero={pedido.numero}
        enBorrador={pedido.estado === 'draft'}
        facturarInicial={recibiendo === true}
        onCerrar={() => setRecibiendo(null)}
        onHecho={(r) => {
          setRecibiendo(null)
          if (r.factura) void navegar(`/compras/facturas/${r.factura.facturaId}`)
        }}
      />
      <ModalDeshacerCompra
        open={deshaciendo !== null}
        pedidoId={pedido.id}
        numero={pedido.numero}
        borrarInicial={deshaciendo === true}
        onCerrar={() => setDeshaciendo(null)}
        onHecho={(borrado) => {
          setDeshaciendo(null)
          if (borrado) void navegar('/compras/pedidos')
        }}
      />
    </div>
  )
}
