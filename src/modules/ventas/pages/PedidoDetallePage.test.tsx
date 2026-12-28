// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, RouterProvider, createMemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type * as ServicioProductos from '../services/productosParaLinea'
import type * as ServicioCotizaciones from '../services/cotizaciones'
import type { DocumentoDetalle, LineaDocumento, Relacionados } from '../types'
import type { EventoAuditoria } from '../lib/trazabilidad'

/**
 * El pedido sobre el shell documental, con edición por borrador (Fase 15 · E4).
 *
 * Se mockea el cliente de Supabase —no la lógica— y los hooks de datos.
 * `editabilidadPedido`, `ordenarLineas`, los totales, la autoridad y los
 * permisos son los de producción. Lo que se prueba es lo que cambió en E4:
 * **el editor no escribe nada hasta «Guardar cambios»**, el guardado es uno
 * solo con el testigo de concurrencia, «Descartar» no escribe y salir con
 * cambios pregunta. Y lo que NO cambió: el pedido no mueve stock.
 */
const estado = vi.hoisted((): {
  rol: string
  interno: boolean
  stel: Record<string, boolean>
  doc: unknown
  relacionados: unknown
  /** La cadena del circuito. null = la barra no se dibuja. */
  cadena: unknown
  /** Lo que devuelve la vista del servidor; sin definir = todavía no llegó. */
  revision: { historicos: string[]; activos: string[]; resueltos: string[]; noVerificables: string[]; requiereAtencion: boolean } | undefined
  series: { codigo: string; esPorDefecto: boolean; autoridad: string }[] | null
  /** Las series de REMITO, para elegir en cuál sale el que se genere (E5). */
  seriesRemito: { codigo: string; esPorDefecto: boolean; autoridad: string }[] | null
  eventos: unknown[]
  contactos: unknown[]
  direcciones: unknown[]
  tarifas: unknown[]
  vendedores: unknown[]
  /** Fase 26 · E2: con pantalla ancha la hoja del documento va al lado. */
  pantallaAncha: boolean
} => ({
  rol: 'admin',
  interno: true,
  stel: {},
  doc: null,
  relacionados: null,
  cadena: null,
  revision: undefined,
  series: null,
  seriesRemito: null,
  eventos: [],
  contactos: [],
  direcciones: [],
  tarifas: [],
  vendedores: [],
  pantallaAncha: false,
}))

const espias = vi.hoisted(() => ({
  guardar: vi.fn(
    (
      _orderId: string,
      _esperado: string,
      _cabecera: Record<string, string | number | null>,
      _lineas: Record<string, unknown>[],
    ) => Promise.resolve({ actualizadoEn: 'x', cambiosCabecera: 1, lineasTocadas: 0 }),
  ),
  cambiarEstado: vi.fn((_id: string, _desde: string, _hasta: string) => Promise.resolve()),
  catalogo: vi.fn((_plan: unknown, _listaPrecioId: string | null) =>
    Promise.resolve({ productos: [], total: 0 }),
  ),
  buscar: vi.fn((_c: string, _t: string, _o?: { listaPrecioId?: string | null }) => Promise.resolve([])),
  // Fase 15 · E5: generar el remito es UNA llamada al servidor.
  remitar: vi.fn((_orderId: string, _cantidades: Map<string, number>, _fecha: string) =>
    Promise.resolve({ id: 'rem-1', numero: 'RT00001322', lineas: 1 }),
  ),
  pendientes: vi.fn((_c: string, _o: string) =>
    Promise.resolve([
      {
        orderLineId: 'ol1', productId: 'p1', sku: 'PRO10022', nombre: 'Candado de bloqueo LOTO',
        descripcion: null, pedida: 4, entregada: 1, pendiente: 3, precioUnitario: 100,
        descuentoPct: 0, tratamientoImpuesto: 'vat_21', tasaImpuesto: 21, stockLibre: 9,
      },
    ]),
  ),
}))

/* Los contactos del documento se guardan con su propia RPC (Fase 40). Acá
   sólo importa que el guardado del documento siga siendo UNA llamada. */
vi.mock('../services/vendedoresDocumento', () => ({
  guardarVendedoresDocumento: () => Promise.resolve(),
}))
vi.mock('../services/contactosDocumento', () => ({
  guardarContactosDocumento: () => Promise.resolve(),
}))

vi.mock('@/services/supabase/client', () => ({ supabase: {} }))
// Los datos de la empresa para la hoja: no hay base en los tests.
vi.mock('../services/empresa', () => ({
  datosDeEmpresa: () => Promise.resolve({ nombre: 'ZZ Buscatools', razonSocial: null, cuit: null, direccion: null, telefono: null, email: null, web: null, color: '#1f2937' }),
}))
// La hoja al lado del editor depende del ancho (Fase 26 · E2).
vi.mock('@/hooks/useMediaQuery', () => ({
  useIsMobile: () => false,
  useMediaQuery: () => estado.pantallaAncha,
}))
// La ficha rápida es de Clientes y trae sus propias consultas: acá sólo
// importa que el pedido la abra.
vi.mock('@/modules/clientes/components/PanelLateralCliente', () => ({
  PanelLateralCliente: ({ clienteId, onCerrar }: { clienteId: string; onCerrar: () => void }) => (
    <div role="dialog" aria-modal="true" aria-label="Ficha rápida">
      <p>ficha rápida de {clienteId}</p>
      <button type="button" onClick={onCerrar}>
        Cerrar la ficha
      </button>
    </div>
  ),
}))
vi.mock('@/features/notas/useNotas', () => ({ useNotas: () => ({ data: [] }) }))
vi.mock('@/features/notas/PanelNotas', () => ({ PanelNotas: () => <p>panel de notas</p> }))
vi.mock('@/features/empresa/useEmpresa', () => ({
  useEmpresa: () => ({
    activa: { companyId: 'c1', companyName: 'ZZ Pruebas', rol: estado.rol, esInterno: estado.interno, customerId: null },
  }),
}))
vi.mock('../hooks/useAutoridadNumeracion', () => ({
  useAutoridadNumeracion: () => ({ stel: (t: string) => estado.stel[t] ?? false, cargando: false }),
}))
vi.mock('../hooks/useDocumentos', () => ({
  useDocumento: () => ({ data: estado.doc, isPending: false, error: null }),
  // La cadena del documento (Fase 29 · E6). Por defecto sólo el propio: lo
  // que prueba cada test es su pantalla, no la barra del circuito.
  useCadenaDocumento: () => ({ data: estado.cadena, isPending: false }),
  useRelacionados: () => ({ data: estado.relacionados, isPending: false }),
  // Fase 19 · E4: la autoridad de la serie del documento.
  useSeries: (tipo: string) => ({
    data:
      tipo === 'entrega'
        ? (estado.seriesRemito ??
            [{ codigo: 'RT', esPorDefecto: true, autoridad: estado.stel['delivery'] ? 'STEL' : 'ERP' }])
        : (estado.series ??
            [{ codigo: 'PDV', esPorDefecto: true, autoridad: estado.stel['sales_order'] ? 'STEL' : 'ERP' }]),
    isPending: false,
  }),
  // Fase 19 · E4: la clasificación de los motivos la hace el servidor.
  useRevision: () => ({ data: estado.revision, isPending: false }),
  useTrazabilidad: () => ({ data: estado.eventos, isPending: false, error: null }),
  usePendientes: () => ({ data: undefined, isPending: false }),
  useDisponibilidad: () => ({ data: undefined, isPending: false }),
  useContactos: () => ({ data: estado.contactos, isPending: false }),
  // Fase 17 · E3: los domicilios de entrega del cliente.
  useDireccionesEntrega: () => ({ data: estado.direcciones, isPending: false }),
  useTarifas: () => ({ data: estado.tarifas, isPending: false }),
  // Fase 68: el desplegable de forma de pago. Vacío alcanza, porque lo que se
  // prueba acá es la página; el selector tiene sus propias pruebas.
  useFormasDePago: () => ({ data: [], isPending: false }),
  useAgregarFormaDePago: () => (n: string) => Promise.resolve(n),
  useVendedores: () => ({ data: estado.vendedores, isPending: false }),
}))
// El guardado es el único camino de escritura del editor; se espía para probar
// que NO se llama hasta apretar «Guardar cambios».
vi.mock('../services/pedidos', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  guardarPedido: espias.guardar,
  cambiarEstadoPedido: espias.cambiarEstado,
}))
vi.mock('../services/entregas', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  crearEntregaDesdePedido: espias.remitar,
  lineasParaEntregar: espias.pendientes,
}))
vi.mock('../services/productosParaLinea', async () => {
  const real = await vi.importActual<typeof ServicioProductos>('../services/productosParaLinea')
  return { ...real, buscarProductos: espias.buscar }
})
// El panel usa además `CLASES` y `TIPOS_ACEPTADOS`, que son datos, no
// escrituras: se dejan los de producción y se mockea sólo lo que toca la red.
vi.mock('../services/adjuntos', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  listarAdjuntos: () => Promise.resolve([]),
  subirAdjunto: vi.fn(),
  borrarAdjunto: vi.fn(),
  urlDeDescarga: vi.fn(),
}))
vi.mock('../components/BuscadorCliente', () => ({
  BuscadorCliente: ({ onElegir }: { onElegir: (id: string | null) => void }) => (
    <button type="button" onClick={() => onElegir('cliente-2')}>
      elegir otro cliente
    </button>
  ),
}))

// Fase 28 · E14: «Añadir producto» abre el catálogo. Se espía su consulta para
// sostener que recibe la tarifa del documento.
vi.mock('@/modules/catalogo/services/facetas', () => ({
  obtenerFacetas: () =>
    Promise.resolve({ total: 0, marcas: [], categorias: [], subtipos: [], atributos: [] }),
}))
vi.mock('@/modules/catalogo/services/productos', () => ({
  consultarProductos: espias.catalogo,
}))

const { PedidoDetallePage } = await import('./PedidoDetallePage')

const linea = (p: Partial<LineaDocumento> = {}): LineaDocumento => ({
  id: 'l1',
  numeroLinea: 1,
  tipoLinea: 'item',
  productId: 'p1',
  sku: 'PRO10022',
  nombre: 'Candado de bloqueo LOTO',
  descripcion: 'Verde, cuerpo de nylon',
  cantidad: 4,
  precioUnitario: 100,
  descuentoPct: null,
  tratamientoImpuesto: 'vat_21',
  tasaImpuesto: 21,
  ordenLineaId: null,
  ...p,
})

const pedido = (p: Partial<DocumentoDetalle> = {}): DocumentoDetalle => ({
  id: 'o1',
  tipo: 'pedido',
  numero: 'PDV01321',
  numeroOriginal: 'PDV01321',
  numeroSospechado: null,
  fecha: '2026-09-16',
  clienteId: 'c9',
  clienteNombre: 'Consulta MercadoLibre',
  clienteCuit: null,
  contactoNombre: null,
  contactoId: null,
  contactosExtra: [],
  vendedoresExtra: [],
  vendedorId: null,
  listaPrecioId: null,
  listaPrecioNombre: null,
  contactoRol: null,
  contactoEmail: null,
  contactoTelefono: null,
  titulo: 'VENTA MERCADO LIBRE VARIOS',
  moneda: 'ARS',
  tipoCambio: null,
  estado: 'draft',
  estadoSecundario: 'pending',
  vendedor: null,
  serie: 'PDV',
  notas: null,
  formaPago: null,
  transporte: null,
  seguimiento: null,
  domicilioEntrega: null,
  domicilioElegido: null,
  validaHasta: null,
  descuentoPct: null,
  percepcionPct: null,
  subtotal: 400,
  impuesto: 84,
  total: 484,
  necesitaRevision: false,
  motivosRevision: [],
  numeroFueraDeSerie: false,
  esHistorico: false,
  externalSource: null,
  creadoPor: null,
  creadoEn: '2026-09-16T12:00:00.000Z',
  actualizadoEn: '2026-09-16T12:30:00.000Z',
  lineas: [linea()],
  origen: null,
  ...p,
})

const sinRelacionados: Relacionados = {
  cotizaciones: [],
  pedidos: [],
  entregas: [],
  facturas: [],
  pagos: [],
}

/** Un data router de verdad: el aviso al salir con cambios usa `useBlocker`. */
const montar = (ruta = '/ventas/pedidos/o1', extra?: React.ReactNode) => {
  const router = createMemoryRouter(
    [
      {
        path: '/ventas/pedidos/:id',
        element: (
          <>
            {extra}
            <PedidoDetallePage />
          </>
        ),
      },
    ],
    { initialEntries: [ruta] },
  )
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

const editar = () => fireEvent.click(screen.getByRole('button', { name: 'Editar' }))

beforeEach(() => {
  estado.rol = 'admin'
  estado.interno = true
  estado.stel = {}
  estado.doc = pedido()
  estado.relacionados = sinRelacionados
  estado.eventos = []
  estado.contactos = []
  estado.tarifas = []
  estado.vendedores = []
  estado.pantallaAncha = false
  espias.guardar.mockClear()
  espias.cambiarEstado.mockClear()
  espias.buscar.mockClear()
  espias.remitar.mockClear()
  espias.pendientes.mockClear()
})

describe('Pedido · shell documental', () => {
  it('abre mostrando identidad, acciones y las pestañas que quedaron, con Líneas primero', () => {
    montar()

    expect(screen.getByRole('heading', { level: 1, name: 'PDV01321' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    // El nombre del cliente está en el encabezado, en el panel y en la hoja.
    expect(screen.getAllByText('Consulta MercadoLibre').length).toBeGreaterThan(0)
    expect(screen.getAllByText('ARS 484,00').length).toBeGreaterThan(0)

    const pestanas = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(pestanas).toEqual(['Líneas1', 'Más información', 'Entregas', 'Notas', 'Adjuntos', 'Relacionados', 'Trazabilidad'])
    expect(screen.getByRole('tab', { name: /Líneas/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Candado de bloqueo LOTO')).toBeInTheDocument()
  })

  it('el enlace de una mención abre las notas; un cliente no tiene ni la pestaña', () => {
    montar('/ventas/pedidos/o1?tab=notas')
    expect(screen.getByText('panel de notas')).toBeInTheDocument()
    cleanup()
    estado.interno = false
    montar('/ventas/pedidos/o1?tab=notas')
    expect(screen.queryByRole('tab', { name: 'Notas' })).toBeNull()
    expect(screen.queryByText('panel de notas')).toBeNull()
    expect(screen.getByRole('tab', { name: /Líneas/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('los totales muestran las unidades y nunca mezclan monedas', () => {
    montar()
    const totales = screen.getByText('Unidades').closest('dl')!
    expect(within(totales).getByText('4')).toBeInTheDocument()
    expect(within(totales).getByText('ARS 400,00')).toBeInTheDocument()
    expect(within(totales).getByText('ARS 484,00')).toBeInTheDocument()
  })

  it('un enlace con la pestaña abre directo en esa pestaña', () => {
    montar('/ventas/pedidos/o1?tab=relacionados')
    expect(screen.getByRole('tab', { name: 'Relacionados' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('Pedido · edición por borrador', () => {
  it('Editar abre el modo edición con Guardar, Guardar y editar y Descartar, y nada más', () => {
    montar()
    editar()

    expect(screen.getByRole('button', { name: 'Guardar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar y editar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeInTheDocument()
    // Fase 200: el interruptor de la vista previa vuelve a la barra de edición
    // (pedido del usuario: ocultarla/mostrarla mientras edita).
    expect(screen.getByRole('button', { name: /vista previa/i })).toBeInTheDocument()
    // El cartel «Editando» se fue con el encabezado (Fase 84).
    expect(screen.queryByText('Editando')).toBeNull()
    for (const nombre of ['Confirmar pedido', 'Más', 'Ver / Imprimir']) {
      expect(screen.queryByRole('button', { name: nombre })).toBeNull()
    }
  })

  // Fase 17 · E3: el domicilio de entrega también se corrige en el pedido, y
  // viaja por el mismo camino que todo lo demás —una sola llamada, con testigo—.
  it('cambiar el domicilio de entrega viaja en el mismo guardado', async () => {
    estado.direcciones = [
      { id: 'd1', texto: 'Av. Siempreviva 742', esPrincipal: true, activa: true },
      { id: 'd2', texto: 'Depósito Norte', esPrincipal: false, activa: true },
    ]
    montar()
    editar()
    // El domicilio se edita en «Más información» (Fase 84) y viaja en el
    // MISMO guardado: es un solo borrador, no dos formularios.
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    fireEvent.change(screen.getByLabelText(/Entregar en/), { target: { value: 'd2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(espias.guardar).toHaveBeenCalledTimes(1))
    const [, , cabecera] = espias.guardar.mock.calls[0]!
    expect(cabecera).toEqual({ shipping_address_id: 'd2' })
  })

  it('quitar el domicilio manda null: el remito volverá a usar el principal del cliente', async () => {
    estado.direcciones = [{ id: 'd1', texto: 'Av. Siempreviva 742', esPrincipal: true, activa: true }]
    estado.doc = pedido({ direccionEntregaId: 'd1' })
    montar()
    editar()
    // El domicilio vive en «Más información» desde la Fase 84.
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    expect(screen.getByLabelText(/Entregar en/)).toHaveValue('d1')
    fireEvent.change(screen.getByLabelText(/Entregar en/), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(espias.guardar).toHaveBeenCalledTimes(1))
    expect(espias.guardar.mock.calls[0]![2]).toEqual({ shipping_address_id: null })
  })

  it('un domicilio desactivado que el pedido YA nombra se sigue mostrando, marcado', () => {
    estado.direcciones = [{ id: 'd1', texto: 'La de antes', esPrincipal: false, activa: false }]
    estado.doc = pedido({ direccionEntregaId: 'd1' })
    montar()
    editar()
     // El domicilio vive en «Más información» desde la Fase 84.
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
   // Esconderla dejaría el desplegable en blanco y guardar borraría el dato
    // sin que nadie lo pidiera.
    expect(screen.getByLabelText(/Entregar en/)).toHaveValue('d1')
    expect(screen.getByRole('option', { name: /La de antes \(desactivada\)/ })).toBeInTheDocument()
  })

  it('sin cambios, Guardar está apagado', () => {
    montar()
    editar()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    expect(screen.getByText(/Sin cambios todavía/)).toBeInTheDocument()
  })

  it('NO se escribe nada hasta apretar Guardar', () => {
    montar()
    editar()
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ nuevo título' } })

    expect(espias.guardar).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled()
    expect(screen.getByText(/Hay cambios sin guardar/)).toBeInTheDocument()
  })

  it('Guardar manda UNA sola llamada, con el testigo de concurrencia y las columnas del pedido', async () => {
    montar()
    editar()
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ nuevo título' } })
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-09-20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(espias.guardar).toHaveBeenCalledTimes(1))
    const [orderId, esperado, cabecera, lineas] = espias.guardar.mock.calls[0]!
    expect(orderId).toBe('o1')
    expect(esperado).toBe('2026-09-16T12:30:00.000Z')
    expect(cabecera).toEqual({ title: 'ZZ nuevo título', order_date: '2026-09-20' })
    expect(lineas).toHaveLength(1)
    expect(lineas[0]).toMatchObject({ id: 'l1', line_no: 1, quantity: 4, unit_price: 100 })
    expect(await screen.findByText('El pedido y sus líneas se guardaron juntos.')).toBeInTheDocument()
  })

  it('editar las líneas tampoco escribe hasta guardar, y viajan en la misma llamada', async () => {
    montar()
    editar()
    fireEvent.change(screen.getAllByLabelText(/Cantidad/)[0]!, { target: { value: '7' } })
    expect(espias.guardar).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(espias.guardar).toHaveBeenCalledTimes(1))
    const [, , cabecera, lineas] = espias.guardar.mock.calls[0]!
    expect(cabecera).toEqual({})
    expect(lineas[0]).toMatchObject({ quantity: 7 })
  })

  it('Descartar con cambios pide confirmación y no escribe', () => {
    montar()
    editar()
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ otro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))

    expect(screen.getByRole('alertdialog', { name: 'Hay cambios sin guardar' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Descartar cambios' }))

    expect(espias.guardar).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument()
  })

  it('un conflicto de edición conserva lo escrito y lo explica', async () => {
    const { FalloDeGuardado } = await vi.importActual<typeof ServicioCotizaciones>('../services/cotizaciones')
    espias.guardar.mockRejectedValueOnce(
      new FalloDeGuardado('CONFLICTO_DE_EDICION', 'Alguien más guardó este pedido mientras lo editabas.'),
    )
    montar()
    editar()
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ lo que escribí' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(await screen.findByText('Este pedido cambió mientras lo estabas editando')).toBeInTheDocument()
    // Lo escrito sigue en pantalla: es lo único que el usuario todavía tiene.
    expect(screen.getByLabelText(/Título/)).toHaveValue('ZZ lo que escribí')
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeInTheDocument()
  })

  it('cambiar de pestaña NO descarta el borrador ni pregunta', () => {
    montar()
    editar()
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ sobrevive' } })

    fireEvent.click(screen.getByRole('tab', { name: /Líneas/ }))

    expect(screen.getByLabelText(/Título/)).toHaveValue('ZZ sobrevive')
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled()
  })

  it('irse a otro pedido con cambios PREGUNTA antes de perder el borrador', async () => {
    montar('/ventas/pedidos/o1', <Link to="/ventas/pedidos/o2">ir a otro</Link>)
    editar()
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ borrador de o1' } })

    fireEvent.click(screen.getByRole('link', { name: 'ir a otro' }))
    const dialogo = await screen.findByRole('alertdialog', { name: 'Hay cambios sin guardar' })
    expect(within(dialogo).getByText(/los cambios que hiciste se van a perder/)).toBeInTheDocument()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Seguir editando' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.getByLabelText(/Título/)).toHaveValue('ZZ borrador de o1')
    expect(espias.guardar).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('link', { name: 'ir a otro' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Descartar y salir' }))

    // El pedido nuevo abre en lectura, sin el borrador del anterior.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(espias.guardar).not.toHaveBeenCalled()
  })

  it('con la edición cerrada, navegar no pregunta nada', async () => {
    montar('/ventas/pedidos/o1', <Link to="/ventas/pedidos/o2">ir a otro</Link>)
    fireEvent.click(screen.getByRole('link', { name: 'ir a otro' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})

describe('Pedido · tarifa', () => {
  // mismo —la consulta lleva la tarifa del documento— sobre el camino nuevo.
  // Fase 28 · E14: «Añadir producto» abre el catálogo. El invariante es el
  it('el catálogo recibe la tarifa del pedido', async () => {
    estado.doc = pedido({ listaPrecioId: 'mayorista', listaPrecioNombre: 'Mayorista' })
    estado.tarifas = [{ id: 'mayorista', nombre: 'Mayorista', moneda: 'ARS' }]
    montar()
    editar()
    fireEvent.click(screen.getByRole('button', { name: 'Añadir producto' }))
    await waitFor(() => expect(espias.catalogo).toHaveBeenCalled(), { timeout: 2000 })
    expect(espias.catalogo.mock.calls.at(-1)![1]).toBe('mayorista')
  })

  it('cambiar la tarifa NO recalcula las líneas ya cargadas', () => {
    estado.doc = pedido({ listaPrecioId: 'lista', listaPrecioNombre: 'Lista base' })
    estado.tarifas = [
      { id: 'lista', nombre: 'Lista base', moneda: 'ARS' },
      { id: 'mayorista', nombre: 'Mayorista', moneda: 'ARS' },
    ]
    montar()
    editar()
    // La tarifa bajó a «Más información» (Fase 199): se edita desde esa pestaña.
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    fireEvent.change(screen.getByLabelText(/Tarifa/), { target: { value: 'mayorista' } })

    fireEvent.click(screen.getByRole('tab', { name: /Líneas/ }))
    expect(screen.getAllByLabelText(/Precio/)[0]!).toHaveValue(100)
  })

  it('en lectura, Información muestra la tarifa registrada y no la inventa', () => {
    montar()
    // Los faltantes (agente, forma de pago) están en la tarjeta de arriba.
    expect(screen.getAllByText('Sin registrar').length).toBeGreaterThan(0)
    // La tarifa vive en «Más información» desde la Fase 199.
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    expect(screen.getByText('Tarifa')).toBeInTheDocument()
  })

  it('el pedido no tiene fecha de validez ni en edición', () => {
    montar()
    editar()
    expect(screen.getByLabelText('Fecha')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Válida hasta/)).toBeNull()
  })
})

describe('Pedido · permisos, estados y autoridad', () => {
  it('quien no escribe no ve acciones de escritura', () => {
    estado.rol = 'salesperson'
    montar()
    for (const nombre of ['Editar', 'Confirmar pedido', 'Eliminar']) {
      expect(screen.queryByRole('button', { name: nombre })).toBeNull()
    }
    expect(screen.getByText(/Tu rol no edita pedidos/)).toBeInTheDocument()
  })

  it('un pedido cancelado no se edita y lo dice', () => {
    estado.doc = pedido({ estado: 'cancelled' })
    montar()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    expect(screen.getByText('El pedido está cancelado.')).toBeInTheDocument()
  })

  it('con entregas, las líneas quedan congeladas y se explica', () => {
    estado.relacionados = {
      ...sinRelacionados,
      entregas: [
        { tipo: 'entrega', id: 'e1', numero: 'REM00120', fecha: '2026-09-17', estado: 'confirmed', moneda: 'ARS', total: 0 },
      ],
    }
    montar()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    expect(screen.getByText('El pedido ya tiene entregas: sus líneas no se modifican.')).toBeInTheDocument()
  })

  it('un pedido confirmado se edita, avisando que los cambios quedan registrados', () => {
    estado.doc = pedido({ estado: 'confirmed' })
    montar()
    expect(screen.getByRole('button', { name: 'Editar' })).toBeEnabled()
    expect(screen.getByText(/los cambios de precio quedan registrados/)).toBeInTheDocument()
  })

  it('con la numeración de entregas en STEL, generar el remito se ve deshabilitado y con el motivo', () => {
    estado.doc = pedido({ estado: 'confirmed' })
    estado.stel = { delivery: true }
    montar()
    const generar = screen.getByRole('button', { name: 'Generar nota de entrega' })
    expect(generar).toBeVisible()
    expect(generar).toBeDisabled()
    expect(generar).toHaveAccessibleDescription(/Emisión desde el ERP bloqueada/)
    // Aunque la emisión esté bloqueada, editar y guardar siguen disponibles.
    expect(screen.getByRole('button', { name: 'Editar' })).toBeEnabled()
  })

  it('el bloqueo de autoridad se cuenta UNA vez por pantalla', () => {
    estado.stel = { sales_order: true, delivery: true }
    montar()
    expect(screen.getAllByTestId('aviso-autoridad-stel')).toHaveLength(1)
  })

  it('confirmar el pedido es una transición explícita, no algo que pase al guardar', async () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pedido' }))
    await waitFor(() => expect(espias.cambiarEstado).toHaveBeenCalledTimes(1))
    expect(espias.cambiarEstado.mock.calls[0]).toEqual(['o1', 'draft', 'confirmed'])
    expect(espias.guardar).not.toHaveBeenCalled()
  })
})

describe('Pedido · pestañas', () => {
  it('Entregas muestra los pendientes y el stock como información, sin moverlo', () => {
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Entregas' }))
    expect(screen.getByRole('heading', { name: 'Entregas' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Stock' })).toBeInTheDocument()
    expect(espias.guardar).not.toHaveBeenCalled()
  })

  it('Relacionados muestra la cadena real y enlaza la cotización de origen', () => {
    estado.relacionados = {
      ...sinRelacionados,
      cotizaciones: [
        { tipo: 'cotizacion', id: 'q1', numero: 'COTI02558', fecha: '2026-09-16', estado: 'accepted', moneda: 'ARS', total: 484 },
      ],
    }
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Relacionados' }))
    expect(screen.getByRole('link', { name: /COTI02558/ })).toHaveAttribute('href', '/ventas/cotizaciones/q1')
  })

  /* De dónde nació el pedido vive en «Más información» desde la Fase 84. */
  it('Información enlaza la cotización de la que nació el pedido', () => {
    estado.doc = pedido({ origen: { tipo: 'cotizacion', id: 'q1', numero: 'COTI02558' } })
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    expect(screen.getByText('Cotización de origen')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'COTI02558' })).toHaveAttribute('href', '/ventas/cotizaciones/q1')
  })

  it('Trazabilidad cuenta los hechos en castellano, sin ids ni JSON', () => {
    const eventos: EventoAuditoria[] = [
      {
        id: 9,
        accion: 'updated_sensitive_fields',
        desde: null,
        hasta: null,
        diff: { unit_price: { from: 120, to: 100 } },
        actor: 'Lisandro',
        fecha: '2026-09-16T14:32:00.000Z',
      },
    ]
    estado.eventos = eventos
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Trazabilidad' }))

    expect(screen.getByText('Cambio en precios o cantidades')).toBeInTheDocument()
    expect(screen.getByText('Precio unitario: 120 → 100')).toBeInTheDocument()
    expect(screen.queryByText(/unit_price/)).toBeNull()
  })

  it('Adjuntos dice que no hay, sin prometer nada más', async () => {
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Adjuntos' }))
    expect(await screen.findByText('Sin archivos adjuntos.')).toBeInTheDocument()
  })
})

/**
 * Pedido → remito (Fase 15 · E5).
 *
 * Desde el pedido, el modal ofrece lo PENDIENTE —no lo pedido— y generar es
 * una sola llamada al servidor, que vuelve a calcular el pendiente y bloquea
 * la sobreentrega. La pantalla no escribe nada hasta ese botón.
 */
/**
 * Fase 19 · E4 · los avisos de la migración contra el dato de hoy.
 *
 * El caso es PDV01315, de producción: avisaba «Sin moneda», «Algún producto no
 * está en el catálogo», «Los totales no cierran» y «Sin cotización de origen»
 * con moneda, productos resueltos, totales cerrados y su cotización enlazada.
 */
describe('Pedido · avisos de la migración', () => {
  /**
   * Los valores son los que devuelve la vista `revision_de_documentos` para
   * PDV01315, medidos en producción: tres motivos que el dato desmiente y el
   * de los totales, que sigue siendo cierto porque sus dos líneas al 0 % no
   * dan los USD 138,64 de impuesto de la cabecera.
   */
  const PDV01315 = {
    historicos: ['MISSING_CURRENCY', 'NO_QUOTE_LINK', 'TOTALS_DO_NOT_CLOSE', 'UNRESOLVED_SKU'],
    activos: ['TOTALS_DO_NOT_CLOSE'],
    resueltos: ['MISSING_CURRENCY', 'NO_QUOTE_LINK', 'UNRESOLVED_SKU'],
    noVerificables: [],
    requiereAtencion: true,
  }

  it('lo que sigue pasando se avisa, y lo que el dato desmiente se cuenta aparte', () => {
    estado.doc = pedido({ esHistorico: true, necesitaRevision: true, motivosRevision: PDV01315.historicos })
    estado.revision = PDV01315
    montar()

    const aviso = screen.getByText('Documento histórico con observaciones').closest('div')!
    expect(within(aviso).getByRole('listitem')).toHaveTextContent('Los totales no cierran')
    expect(aviso).toHaveTextContent(/pero eso ya no pasa/i)
    expect(aviso).toHaveTextContent(/sin moneda/i)
  })

  it('con TODO desmentido no se muestra una advertencia, y no se esconde que sigue en la cola', () => {
    estado.doc = pedido({ esHistorico: true, necesitaRevision: true, motivosRevision: ['MISSING_CURRENCY'] })
    estado.revision = {
      historicos: ['MISSING_CURRENCY'],
      activos: [],
      resueltos: ['MISSING_CURRENCY'],
      noVerificables: [],
      requiereAtencion: false,
    }
    montar()

    expect(screen.queryByText('Documento histórico con observaciones')).toBeNull()
    const nota = screen.getByTestId('avisos-historicos-resueltos')
    expect(nota).toHaveTextContent(/los datos de hoy ya no lo dicen/i)
    expect(nota).toHaveTextContent(/cola de revisión/i)
  })

  /** Falta de evidencia no es «resuelto»: se sigue avisando. */
  it('un motivo que no se puede verificar se sigue mostrando como observación', () => {
    estado.doc = pedido({ esHistorico: true, motivosRevision: ['DELIVERED_BY_ARRAY_INDEX'] })
    estado.revision = {
      historicos: ['DELIVERED_BY_ARRAY_INDEX'],
      activos: [],
      resueltos: [],
      noVerificables: ['DELIVERED_BY_ARRAY_INDEX'],
      requiereAtencion: true,
    }
    montar()
    expect(screen.getByText('Entregas registradas por posición')).toBeInTheDocument()
    expect(screen.queryByTestId('avisos-historicos-resueltos')).toBeNull()
  })

  /** Mientras la clasificación no llegó no se apaga nada: se muestra lo guardado. */
  it('sin la respuesta del servidor se muestran los motivos históricos tal cual', () => {
    estado.doc = pedido({ esHistorico: true, motivosRevision: ['MISSING_CURRENCY'] })
    estado.revision = undefined
  estado.series = null
  estado.seriesRemito = null
    montar()
    expect(screen.getByText('Sin moneda')).toBeInTheDocument()
  })
})

/**
 * Fase 19 · E4: la ficha rápida del cliente, sin salir del pedido. Es el mismo
 * componente que abre el listado de Clientes y la cotización.
 */
/**
 * Fase 19 · E4 · la serie del pedido manda sobre la autoridad general.
 *
 * Es el mismo caso que en la cotización, visto en el piloto PDV-ERP00001: el
 * documento lo numeró el ERP y la pantalla decía que lo numeraba STEL.
 */
describe('Pedido · la serie del documento', () => {
  const DOS = [
    { codigo: 'PDV', esPorDefecto: true, autoridad: 'STEL' },
    { codigo: 'PDV-ERP', esPorDefecto: false, autoridad: 'ERP' },
  ]

  it('un pedido de la serie del ERP no se anuncia como numerado por STEL', () => {
    estado.stel = { sales_order: true, delivery: true }
    estado.series = DOS
    estado.doc = pedido({ serie: 'PDV-ERP', numero: 'PDV-ERP00001', estado: 'draft' })
    montar()

    expect(screen.queryByText(/STEL numera los pedidos y las notas de entrega/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Confirmar pedido' })).toBeEnabled()
    // Lo que sigue en STEL es el remito que saldría de él, y así se dice.
    expect(screen.getByText(/numeración de los documentos que salen de este/)).toBeVisible()
  })

  /**
   * Fase 19 · E5 · dos autoridades distintas, dos mensajes distintos.
   *
   * El documento actual lo administra el ERP; el que Duplicar crearía saldría
   * en la serie por defecto, que sigue en STEL. Antes las dos cosas se
   * explicaban con la misma frase y parecía que el pedido tampoco se podía
   * tocar.
   */
  it('separa la autoridad de ESTE pedido de la del que se crearía', () => {
    estado.stel = { sales_order: true, delivery: true }
    estado.series = DOS
    estado.doc = pedido({ serie: 'PDV-ERP', numero: 'PDV-ERP00001', estado: 'draft' })
    montar()

    // Este documento: se confirma.
    expect(screen.getByRole('button', { name: 'Confirmar pedido' })).toBeEnabled()

    // El que se crearía: bloqueado, y el motivo nombra la serie del NUEVO.
    // Fase 28 · E4: Duplicar vive adentro de «Más ▾», como en el sistema anterior.
    fireEvent.click(screen.getByRole('button', { name: 'Más' }))
    const duplicar = screen.getByRole('button', { name: 'Duplicar pedido' })
    expect(duplicar).toBeDisabled()
    const motivo = screen.getByText(/El pedido nuevo saldría en la serie PDV, que numera STEL/)
    expect(duplicar).toHaveAttribute('aria-describedby', motivo.id)
    expect(motivo).toHaveTextContent(/Este documento no se toca/)
    // Y ya no se dice en una sola frase que STEL numera «los pedidos».
    expect(screen.queryByText('Emisión desde el ERP bloqueada: STEL numera los pedidos de esta empresa.')).toBeNull()
  })

  it('un pedido de la serie que STEL numera sigue bloqueado', () => {
    estado.stel = { sales_order: true, delivery: true }
    estado.series = DOS
    estado.doc = pedido({ serie: 'PDV', estado: 'draft' })
    montar()
    expect(screen.getByRole('button', { name: 'Confirmar pedido' })).toBeDisabled()
    expect(screen.getByText(/STEL numera los pedidos y las notas de entrega/)).toBeVisible()
  })
})

describe('Pedido · ficha rápida del cliente', () => {
  it('el nombre del cliente abre la ficha, y se puede cerrar sin perder el pedido', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Consulta MercadoLibre' }))

    expect(screen.getByRole('dialog', { name: 'Ficha rápida' })).toBeInTheDocument()
    expect(screen.getByText('ficha rápida de c9')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar la ficha' }))
    expect(screen.queryByRole('dialog', { name: 'Ficha rápida' })).toBeNull()
    // El pedido sigue donde estaba: abrir la ficha no navega a ningún lado.
    expect(screen.getByRole('heading', { level: 1, name: /PDV/ })).toBeInTheDocument()
  })
})

describe('Pedido · generar remito', () => {
  const confirmado = () => {
    estado.doc = pedido({ estado: 'confirmed' })
  }

  it('el modal ofrece el pendiente, no lo pedido', async () => {
    confirmado()
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Generar nota de entrega' }))

    const dialogo = await screen.findByRole('dialog', { name: 'Generar nota de entrega' })
    expect(await within(dialogo).findByLabelText(/Cantidad a entregar de PRO10022/)).toHaveValue(3)
    expect(espias.remitar).not.toHaveBeenCalled()
  })

  it('generar es UNA llamada con las cantidades elegidas', async () => {
    confirmado()
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Generar nota de entrega' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Generar nota de entrega' })
    fireEvent.change(await within(dialogo).findByLabelText(/Cantidad a entregar de PRO10022/), { target: { value: '2' } })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Generar nota de entrega' }))

    await waitFor(() => expect(espias.remitar).toHaveBeenCalledTimes(1))
    const [orderId, cantidades] = espias.remitar.mock.calls[0]!
    expect(orderId).toBe('o1')
    expect([...cantidades.entries()]).toEqual([['ol1', 2]])
    // Generar un remito no guarda el pedido ni cambia su estado.
    expect(espias.guardar).not.toHaveBeenCalled()
    expect(espias.cambiarEstado).not.toHaveBeenCalled()
  })

  it('no se puede pedir más que el pendiente', async () => {
    confirmado()
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Generar nota de entrega' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Generar nota de entrega' })
    const campo = await within(dialogo).findByLabelText(/Cantidad a entregar de PRO10022/)
    expect(campo).toHaveAttribute('max', '3')
    fireEvent.change(campo, { target: { value: '9' } })
    expect(campo).toHaveValue(3)
  })

  it('un pedido sin pendiente lo dice, en vez de generar un remito vacío', async () => {
    confirmado()
    espias.pendientes.mockResolvedValueOnce([
      {
        orderLineId: 'ol1', productId: 'p1', sku: 'PRO10022', nombre: 'Candado de bloqueo LOTO',
        descripcion: null, pedida: 4, entregada: 4, pendiente: 0, precioUnitario: 100,
        descuentoPct: 0, tratamientoImpuesto: 'vat_21', tasaImpuesto: 21, stockLibre: 9,
      },
    ])
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Generar nota de entrega' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Generar nota de entrega' })
    expect(await within(dialogo).findByText(/ya está entregado por completo/)).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Generar nota de entrega' })).toBeDisabled()
  })

  it('si el servidor rechaza, se dice en castellano y no se navega', async () => {
    const { FalloDeGuardado } = await vi.importActual<typeof ServicioCotizaciones>('../services/cotizaciones')
    espias.remitar.mockRejectedValueOnce(
      new FalloDeGuardado('SOBREENTREGA', 'Se quiso entregar más de lo que queda pendiente.'),
    )
    confirmado()
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Generar nota de entrega' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Generar nota de entrega' })
    await within(dialogo).findByLabelText(/Cantidad a entregar de PRO10022/)
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Generar nota de entrega' }))

    expect(await within(dialogo).findByText('Se quiso entregar más de lo que queda pendiente.')).toBeInTheDocument()
  })

  it('sin NINGUNA serie de remito del ERP no se ofrece generar', () => {
    confirmado()
    estado.stel = { delivery: true }
    montar()
    expect(screen.getByRole('button', { name: 'Generar nota de entrega' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Generar nota de entrega' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  /**
   * Fase 19 · E5: abrir el diálogo no emite nada, así que con una serie del
   * ERP disponible el botón abre. Lo que decide es la serie elegida adentro,
   * y RT —la de por defecto— deja «Generar remito» bloqueado.
   */
  it('con una serie del ERP abre el diálogo, con RT puesta y el generar bloqueado', async () => {
    confirmado()
    estado.stel = { delivery: true }
    estado.seriesRemito = [
      { codigo: 'RT', esPorDefecto: true, autoridad: 'STEL' },
      { codigo: 'RT-ERP', esPorDefecto: false, autoridad: 'ERP' },
    ]
    montar()

    fireEvent.click(screen.getByRole('button', { name: 'Generar nota de entrega' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Generar nota de entrega' })
    expect(await within(dialogo).findByLabelText('Serie de la nota de entrega')).toHaveValue('RT')
    expect(within(dialogo).getByRole('button', { name: 'Generar nota de entrega' })).toBeDisabled()
    expect(within(dialogo).getByText(/la serie RT la numera STEL/i)).toBeInTheDocument()
    expect(espias.remitar).not.toHaveBeenCalled()
  })

  it('eligiendo la serie del ERP se habilita, y la serie viaja en la llamada', async () => {
    confirmado()
    estado.stel = { delivery: true }
    estado.seriesRemito = [
      { codigo: 'RT', esPorDefecto: true, autoridad: 'STEL' },
      { codigo: 'RT-ERP', esPorDefecto: false, autoridad: 'ERP' },
    ]
    montar()

    fireEvent.click(screen.getByRole('button', { name: 'Generar nota de entrega' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Generar nota de entrega' })
    fireEvent.change(await within(dialogo).findByLabelText('Serie de la nota de entrega'), { target: { value: 'RT-ERP' } })

    const generar = within(dialogo).getByRole('button', { name: 'Generar nota de entrega' })
    expect(generar).toBeEnabled()
    fireEvent.click(generar)

    await waitFor(() => expect(espias.remitar).toHaveBeenCalledTimes(1))
    expect(espias.remitar.mock.calls[0]!.at(-1)).toBe('RT-ERP')
  })
})

/**
 * La hoja del documento, al lado del editor (Fase 26 · E2).
 *
 * El mismo comportamiento que en la cotización, y por la misma razón: el pedido
 * viejo tiene que verse como el nuevo. Estos tests son los mismos a propósito —
 * si una de las dos pantallas cambia, la otra tiene que cambiar igual.
 */
describe('La hoja del documento', () => {
  const hoja = () => screen.queryByRole('region', { name: 'Documento' })

  it('con pantalla ancha aparece sola, con el documento adentro', async () => {
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())
    expect(within(hoja()!).getByText('PDV01321')).toBeInTheDocument()
    expect(within(hoja()!).getByText(/Candado de bloqueo LOTO/)).toBeInTheDocument()
  })

  it('con pantalla angosta no ocupa lugar, y el botón la muestra', async () => {
    estado.pantallaAncha = false
    montar()
    expect(hoja()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }))
    await waitFor(() => expect(hoja()).not.toBeNull())
  })

  it('un pedido confirmado muestra la hoja sin controles de edición', async () => {
    estado.doc = pedido({ estado: 'confirmed' })
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())
    expect(within(hoja()!).queryByRole('button', { name: /Agregar producto/ })).toBeNull()
  })

  it('en borrador y editando, la hoja es el editor', async () => {
    estado.pantallaAncha = true
    montar()
    editar()
    await waitFor(() => expect(hoja()).not.toBeNull())
    expect(within(hoja()!).getByRole('button', { name: /Agregar producto/ })).toBeInTheDocument()
  })
})

/*
 * Mandarle el pedido al cliente (Fase 84).
 *
 * El mismo botón y el mismo modal que la cotización: «ponelo también en
 * pedido y remito». El modal es perezoso y adentro lleva el composer y las
 * librerías del PDF, así que acá NO se abre —arrastraría el cliente de
 * Supabase al módulo y rompería la suite que corre sin `.env`—. Lo que se
 * prueba es el botón: que exista, dónde está y quién lo ve.
 */
describe('Enviar por mail', () => {

  /* Adentro de «Más» y no suelto en la barra (Fase 84): con siete botones y
     el circuito al costado la barra se iba a un segundo renglón. Mandar el
     documento se hace una vez, cuando está listo. */
  it('vive adentro de «Más»', () => {
    montar()
    expect(screen.queryByRole('button', { name: 'Enviar por mail' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Más/ }))
    expect(screen.getByRole('button', { name: 'Enviar por mail' })).toBeVisible()
  })

  /* Emails es de admin y employee: a un vendedor el botón le abriría un
     cartel de «sin cuenta», que es peor que no ofrecerlo. */
  it('un vendedor no lo ve', () => {
    estado.rol = 'salesperson'
    montar()
    expect(screen.queryByRole('button', { name: 'Enviar por mail' })).toBeNull()
  })
})
