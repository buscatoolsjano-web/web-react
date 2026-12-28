// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, RouterProvider, createMemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type * as ServicioCotizaciones from '../services/cotizaciones'
import type { DocumentoDetalle, LineaDocumento, Relacionados } from '../types'
import type { EventoAuditoria } from '../lib/trazabilidad'

/**
 * La cotización sobre el shell documental (Fase 15 E1).
 *
 * Se mockea el cliente de Supabase —no la lógica— para que los servicios se
 * puedan importar sin `.env` (ver `vitest.aislado.config.ts`), y se mockean los
 * hooks de datos. `editabilidad`, `ordenarLineas`, los totales, la autoridad y
 * los permisos son los de producción: si alguna acción cambiara su condición de
 * habilitación, estos tests se caen.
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
  eventos: unknown[]
  contactos: unknown[]
  tarifas: unknown[]
  vendedores: unknown[]
  /**
   * Las series configuradas, si el caso las necesita distintas de lo normal.
   * En `null` se derivan de la autoridad general —que es lo que pasa en
   * producción con `COTI`, que no tiene fila propia de autoridad—, así que
   * poner `stel` alcanza para el caso corriente.
   */
  series: { codigo: string; esPorDefecto: boolean; autoridad: string }[] | null
  /** Las series de PEDIDO, para elegir en qué serie se genera (Fase 19 · E4). */
  seriesPedido: { codigo: string; esPorDefecto: boolean; autoridad: string }[] | null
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
  eventos: [],
  contactos: [],
  tarifas: [],
  vendedores: [],
  series: null,
  seriesPedido: null,
  pantallaAncha: false,
}))
const espias = vi.hoisted(() => ({
  // Tipado con la firma real: sin eso `mock.calls[0]` es una tupla vacía y no
  // se puede afirmar nada sobre los argumentos.
  guardar: vi.fn(
    (
      _quoteId: string,
      _esperado: string,
      _cabecera: Record<string, string | number | null>,
      _lineas: Record<string, unknown>[],
    ) => Promise.resolve({ actualizadoEn: 'x', cambiosCabecera: 1, lineasTocadas: 0 }),
  ),
  convertir: vi.fn((_quoteId: string, _esperado: string | null) =>
    Promise.resolve({ id: 'o-nuevo', numero: 'PDV01330', total: 484, lineas: 1 }),
  ),
  convertirEnSerie: vi.fn((_quoteId: string, _esperado: string | null, _serie: string) =>
    Promise.resolve({ id: 'o-erp', numero: 'PDV-ERP00001', total: 484, lineas: 1 }),
  ),
  aEntrega: vi.fn((_quoteId: string, _esperado: string | null, _opciones: unknown) =>
    Promise.resolve({ pedidoId: 'o1', pedido: 'PDV1', entregaId: 'e1', entrega: 'RT1' }),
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
// El seguimiento (2026-11): una cotización abierta, sin próximo contacto.
vi.mock('../services/seguimiento', () => ({
  leerSeguimiento: () =>
    Promise.resolve({ estado: 'sent', motivoPerdida: null, notaPerdida: null, perdidaEn: null, proximoContacto: null, notaContacto: null }),
  guardarProximoContacto: vi.fn(() => Promise.resolve()),
  marcarPerdida: vi.fn(() => Promise.resolve()),
  reabrirCotizacion: vi.fn(() => Promise.resolve()),
}))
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
// importa que la cotización la abra, no lo que la ficha muestre adentro.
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
  // Plazo y stock (2026-11): sin datos de disponibilidad en estas pruebas.
  useDisponibilidadLineas: () => ({ data: undefined }),
  useDocumento: () => ({ data: estado.doc, isPending: false, error: null }),
  // La cadena del documento (Fase 29 · E6). Por defecto sólo el propio: lo
  // que prueba cada test es su pantalla, no la barra del circuito.
  useCadenaDocumento: () => ({ data: estado.cadena, isPending: false }),
  useRelacionados: () => ({ data: estado.relacionados, isPending: false }),
  // Fase 19 · E4: la clasificación de los motivos la hace el servidor.
  useRevision: () => ({ data: estado.revision, isPending: false }),
  useTrazabilidad: () => ({ data: estado.eventos, isPending: false, error: null }),
  // Fase 15 E2: las opciones del editor.
  useContactos: () => ({ data: estado.contactos, isPending: false }),
  useTarifas: () => ({ data: estado.tarifas, isPending: false }),
  // Fase 68: el desplegable de forma de pago. Vacío alcanza, porque lo que se
  // prueba acá es la página; el selector tiene sus propias pruebas.
  useFormasDePago: () => ({ data: [], isPending: false }),
  useAgregarFormaDePago: () => (n: string) => Promise.resolve(n),
  useVendedores: () => ({ data: estado.vendedores, isPending: false }),
  // Fase 19 · E3/E4: la autoridad de la serie, por tipo de documento.
  useSeries: (tipo: string) => ({
    data:
      tipo === 'pedido'
        ? (estado.seriesPedido ??
            [{ codigo: 'PDV', esPorDefecto: true, autoridad: estado.stel['sales_order'] ? 'STEL' : 'ERP' }])
        : (estado.series ??
            [{ codigo: 'COTI', esPorDefecto: true, autoridad: estado.stel['quote'] ? 'STEL' : 'ERP' }]),
    isPending: false,
  }),
}))
// El guardado es el único camino de escritura; se espía para probar que NO se
// llama hasta apretar «Guardar cambios».
vi.mock('../services/cotizaciones', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  guardarCotizacion: espias.guardar,
}))
// Fase 15 · E4: la conversión a pedido es UNA transacción del servidor.
vi.mock('../services/pedidos', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  convertirCotizacionEnPedido: espias.convertir,
  convertirCotizacionEnPedidoEnSerie: espias.convertirEnSerie,
}))
vi.mock('../services/cotizacionAEntrega', () => ({ cotizacionAEntrega: espias.aEntrega }))
// El panel usa además `CLASES` y `TIPOS_ACEPTADOS`, que son datos, no
// escrituras: se dejan los de producción y se mockea sólo lo que toca la red.
vi.mock('../services/adjuntos', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  listarAdjuntos: () => Promise.resolve([]),
  subirAdjunto: vi.fn(),
  borrarAdjunto: vi.fn(),
  urlDeDescarga: vi.fn(),
}))

const { CotizacionDetallePage } = await import('./CotizacionDetallePage')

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

const cotizacion = (p: Partial<DocumentoDetalle> = {}): DocumentoDetalle => ({
  id: 'q1',
  tipo: 'cotizacion',
  numero: 'COTI02558',
  numeroOriginal: 'COTI02558',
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
  estado: 'sent',
  estadoSecundario: null,
  vendedor: null,
  serie: 'COTI',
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
  esHistorico: true,
  externalSource: 'stel',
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

/**
 * Un data router de verdad (como el de la aplicación, `createHashRouter`): el
 * bloqueo de navegación con cambios sin guardar (Fase 15 · E3) usa
 * `useBlocker`, que sólo existe ahí.
 */
const montar = (ruta = '/ventas/cotizaciones/q1', extra?: React.ReactNode) => {
  const router = createMemoryRouter(
    [
      {
        path: '/ventas/cotizaciones/:id',
        element: (
          <>
            {extra}
            <CotizacionDetallePage />
          </>
        ),
      },
      { path: '/ventas/pedidos/:id', element: <p>detalle del pedido</p> },
      { path: '/ventas/entregas/:id', element: <p>detalle de la entrega</p> },
    ],
    { initialEntries: [ruta] },
  )
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  estado.rol = 'admin'
  estado.interno = true
  estado.stel = {}
  estado.doc = cotizacion()
  estado.relacionados = sinRelacionados
  estado.eventos = []
  estado.contactos = []
  estado.tarifas = []
  estado.vendedores = []
  estado.series = null
  estado.seriesPedido = null
  estado.pantallaAncha = false
  espias.guardar.mockClear()
  espias.convertir.mockClear()
  espias.convertirEnSerie.mockClear()
  espias.aEntrega.mockClear()
})

/**
 * Cotización → pedido (Fase 15 · E4).
 *
 * Antes eran cuatro escrituras desde el navegador; ahora es una sola llamada
 * que hereda el snapshot comercial aprobado. Lo que se prueba acá es el
 * contrato del botón: una llamada con el testigo, el motivo cuando no se
 * puede, y que la cotización no se toque.
 */
describe('Cotización · convertir en pedido', () => {
  it('convierte en UNA llamada, con el testigo de concurrencia, y abre el pedido', async () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Generar pedido' }))

    await waitFor(() => expect(espias.convertir).toHaveBeenCalledTimes(1))
    expect(espias.convertir.mock.calls[0]).toEqual(['q1', '2026-09-16T12:30:00.000Z'])
    // La cotización no se guarda ni cambia de estado al convertir.
    expect(espias.guardar).not.toHaveBeenCalled()
    expect(await screen.findByText('detalle del pedido', undefined, { timeout: 8000 })).toBeInTheDocument()
  })

  it('dos clics seguidos no generan dos pedidos', async () => {
    let resolver: (v: { id: string; numero: string; total: number; lineas: number }) => void = () => {}
    espias.convertir.mockImplementationOnce(
      () => new Promise((r) => { resolver = r }),
    )
    montar()
    const boton = screen.getByRole('button', { name: 'Generar pedido' })
    fireEvent.click(boton)
    await waitFor(() => expect(screen.getByRole('button', { name: /Generando/ })).toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: /Generando/ }))

    expect(espias.convertir).toHaveBeenCalledTimes(1)
    resolver({ id: 'o-nuevo', numero: 'PDV01330', total: 484, lineas: 1 })
    expect(await screen.findByText('detalle del pedido', undefined, { timeout: 8000 })).toBeInTheDocument()
  })

  it('una cotización que ya tiene pedido no vuelve a convertirse', () => {
    estado.relacionados = {
      ...sinRelacionados,
      pedidos: [
        { tipo: 'pedido', id: 'o1', numero: 'PDV01321', fecha: '2026-09-16', estado: 'confirmed', moneda: 'ARS', total: 484 },
      ],
    }
    montar()
    const boton = screen.getByRole('button', { name: 'Ya tiene pedido' })
    expect(boton).toBeDisabled()
    fireEvent.click(boton)
    expect(espias.convertir).not.toHaveBeenCalled()
  })

  it('con la numeración de pedidos en STEL no se convierte, y se explica', () => {
    estado.stel = { sales_order: true }
    montar()
    const boton = screen.getByRole('button', { name: 'Generar pedido' })
    expect(boton).toBeDisabled()
    expect(boton).toHaveAccessibleDescription(/Emisión desde el ERP bloqueada/)
    fireEvent.click(boton)
    expect(espias.convertir).not.toHaveBeenCalled()
  })

  it('si el servidor rechaza la conversión, se dice en castellano y no se navega', async () => {
    const { FalloDeGuardado } = await vi.importActual<typeof ServicioCotizaciones>('../services/cotizaciones')
    espias.convertir.mockRejectedValueOnce(
      new FalloDeGuardado('PEDIDO_YA_EXISTE', 'Esta cotización ya tiene un pedido.'),
    )
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Generar pedido' }))

    expect(await screen.findByText('Esta cotización ya tiene un pedido.')).toBeInTheDocument()
    expect(screen.queryByText('detalle del pedido')).not.toBeInTheDocument()
  })
})

describe('Cotización · shell documental', () => {
  it('abre mostrando identidad, acciones y las pestañas que quedaron, con Líneas primero', () => {
    montar()

    expect(screen.getByRole('heading', { level: 1, name: 'COTI02558' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    // El nombre del cliente está en el encabezado, en el panel y en la hoja:
    // desde la Fase 27 · E5 las tres cosas se ven a la vez.
    expect(screen.getAllByText('Consulta MercadoLibre').length).toBeGreaterThan(0)
    // El total está arriba y en el pie de las líneas: las dos son la misma cifra.
    expect(screen.getAllByText('ARS 484,00').length).toBeGreaterThan(0)

    const pestanas = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(pestanas).toEqual(['Líneas1', 'Más información', 'Notas', 'Adjuntos', 'Relacionados', 'Trazabilidad'])
    expect(screen.getByRole('tab', { name: /Líneas/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Candado de bloqueo LOTO')).toBeInTheDocument()
  })

  it('el enlace de una mención abre las notas; un cliente no tiene ni la pestaña', () => {
    montar('/ventas/cotizaciones/q1?tab=notas')
    expect(screen.getByText('panel de notas')).toBeInTheDocument()
    cleanup()
    estado.interno = false
    montar('/ventas/cotizaciones/q1?tab=notas')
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

  /* La procedencia se mudó a «Más información» con la Fase 84: es de las
     cosas que se miran una vez, no en cada visita. */
  it('el origen se muestra como dato, no como alerta', () => {
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    expect(screen.getAllByText('Migrado desde STEL').length).toBeGreaterThan(0)
    // No es un Alert: el documento migrado es normal, no un problema.
    expect(screen.queryByRole('note')).toBeNull()
  })

  /* Un documento del ERP ya no dice de dónde vino: es el caso de todos los
     días y no agrega nada. «Lo del emitido en el ERP no hace falta que esté»
     (Fase 84). Los que SÍ tienen algo que contar —migrados, MercadoLibre—
     siguen con su fila, que es el test de arriba. */
  it('un documento del ERP no gasta una fila en decir que se emitió acá', () => {
    estado.doc = cotizacion({ esHistorico: false, externalSource: null })
    montar()
    expect(screen.queryByText('Emitido en el ERP')).toBeNull()
    expect(screen.queryByText('Procedencia')).toBeNull()
  })
})

describe('Cotización · acciones', () => {
  it('con autoridad ERP la acción principal está a la vista y habilitada', () => {
    montar()
    const generar = screen.getByRole('button', { name: 'Generar pedido' })
    expect(generar).toBeEnabled()
    expect(generar).toBeVisible()
  })

  /**
   * Fase 43: «Marcar como enviada» ya no existe.
   *
   * Guardar una cotización la deja Pendiente sola —lo hace un trigger de la
   * base— así que el estado `draft` dejó de ser alcanzable y el botón no tenía
   * nada que marcar. Lo que se prueba acá es que, aun recibiendo una
   * cotización en borrador —un documento viejo, una caché— la pantalla ofrece
   * la acción que SÍ sirve y no una que ya no hace nada.
   */
  it('aunque llegue una en borrador, la acción es generar el pedido', () => {
    estado.doc = cotizacion({ estado: 'draft' })
    montar()
    expect(screen.queryByRole('button', { name: 'Marcar como enviada' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Generar pedido' })).toBeEnabled()
  })

  /**
   * Fase 83: «Marcar aceptada» tampoco.
   *
   * «Eso sería casi lo mismo que generar pedido, sacalo.» Y lo es: el estado
   * lo deriva la base. El trigger `cotizacion_sigue_a_su_pedido` pone
   * `accepted` en cuanto la cotización tiene un pedido y la devuelve a `sent`
   * si ese pedido se borra, así que marcarla a mano escribía una aceptación
   * que ningún pedido respaldaba y que el primer movimiento de pedidos
   * corregía sin avisar.
   *
   * «Marcar perdida» tiene que quedarse: esa sí es una decisión de una
   * persona, y no hay nada de dónde derivarla. Desde 2026-11 vive en el
   * seguimiento, con su motivo.
   */
  it('no se marca aceptada a mano: la deriva el pedido', async () => {
    montar()
    expect(screen.queryByRole('button', { name: 'Marcar aceptada' })).toBeNull()
    expect(await screen.findByRole('button', { name: 'Marcar perdida…' })).toBeVisible()
  })

  it('con autoridad STEL la acción se ve deshabilitada y con el motivo, no escondida', () => {
    estado.stel = { quote: true, sales_order: true }
    montar()

    const generar = screen.getByRole('button', { name: 'Generar pedido' })
    expect(generar).toBeVisible()
    expect(generar).toBeDisabled()
    expect(generar).toHaveAccessibleDescription(/Emisión desde el ERP bloqueada/)
  })

  it('el bloqueo de autoridad se cuenta UNA vez por pantalla', () => {
    estado.stel = { quote: true, sales_order: true }
    montar()
    expect(screen.getAllByTestId('aviso-autoridad-stel')).toHaveLength(1)
    expect(screen.getAllByText(/Emisión desde el ERP bloqueada/)).toHaveLength(1)
  })

  /**
   * Fase 19 · E3 · el piloto `COT-ERP`.
   *
   * La autoridad GENERAL de `quote` es STEL y la de la serie `COT-ERP` es ERP.
   * El detalle miraba la general, así que el piloto —que el ERP numeró— se
   * abría diciendo que STEL numeraba «este documento» y con las acciones de la
   * cotización bloqueadas. Lo que manda es la serie DEL documento.
   */
  const dosSeries = [
    { codigo: 'COTI', esPorDefecto: true, autoridad: 'STEL' },
    { codigo: 'COT-ERP', esPorDefecto: false, autoridad: 'ERP' },
  ]

  it('la serie del documento manda sobre la autoridad general del tipo', () => {
    estado.stel = { quote: true, sales_order: true }
    estado.series = dosSeries
    estado.doc = cotizacion({ serie: 'COT-ERP', numero: 'COT-ERP00001' })
    montar()

    // Ni el motivo ni el título pueden hablar de las cotizaciones: esta la
    // numeró el ERP.
    expect(screen.queryByText(/STEL numera las cotizaciones/)).toBeNull()
    // El pedido que saldría de acá nace con la serie por defecto de pedidos,
    // que sigue en STEL: ese bloqueo se mantiene, con su motivo.
    const generar = screen.getByRole('button', { name: 'Generar pedido' })
    expect(generar).toBeDisabled()
    expect(generar).toHaveAccessibleDescription(/STEL numera los pedidos/)
    expect(screen.getByText(/numeración de los documentos que salen de este/)).toBeVisible()
  })

  it('una cotización de la serie que STEL numera sigue bloqueada', () => {
    estado.stel = { quote: true, sales_order: true }
    estado.series = dosSeries
    estado.doc = cotizacion({ serie: 'COTI' })
    montar()

    expect(screen.getByText(/STEL numera las cotizaciones y los pedidos/)).toBeVisible()
  })

  /**
   * Fase 19 · E4 · en qué serie sale el pedido.
   *
   * Preguntar no emite nada: por eso el botón se abre aunque la serie por
   * defecto de pedidos sea de STEL. Lo que no se puede es CONFIRMAR con ella.
   */
  describe('generar el pedido eligiendo la serie', () => {
    const DOS_PEDIDO = [
      { codigo: 'PDV', esPorDefecto: true, autoridad: 'STEL' },
      { codigo: 'PDV-ERP', esPorDefecto: false, autoridad: 'ERP' },
    ]

    it('con una sola serie convierte derecho, por la función de siempre', async () => {
      estado.stel = {}
      montar()
      fireEvent.click(screen.getByRole('button', { name: 'Generar pedido' }))
      await waitFor(() => expect(espias.convertir).toHaveBeenCalledTimes(1))
      expect(espias.convertirEnSerie).not.toHaveBeenCalled()
    })

    it('con dos, pregunta en cuál: PDV preseleccionada y el confirmar bloqueado', () => {
      estado.stel = { quote: true, sales_order: true }
      estado.seriesPedido = DOS_PEDIDO
      montar()

      const generar = screen.getByRole('button', { name: 'Generar pedido' })
      expect(generar).toBeEnabled()
      fireEvent.click(generar)

      expect(screen.getByLabelText('Serie del pedido')).toHaveValue('PDV')
      const confirmar = screen.getAllByRole('button', { name: 'Generar pedido' }).at(-1)!
      expect(confirmar).toBeDisabled()
      expect(screen.getByText(/la serie PDV la numera STEL/i)).toBeInTheDocument()
      expect(espias.convertir).not.toHaveBeenCalled()
      expect(espias.convertirEnSerie).not.toHaveBeenCalled()
    })

    it('eligiendo la serie del ERP se habilita, y convierte EN ESA serie', async () => {
      estado.stel = { quote: true, sales_order: true }
      estado.seriesPedido = DOS_PEDIDO
      montar()
      fireEvent.click(screen.getByRole('button', { name: 'Generar pedido' }))
      fireEvent.change(screen.getByLabelText('Serie del pedido'), { target: { value: 'PDV-ERP' } })

      const confirmar = screen.getAllByRole('button', { name: 'Generar pedido' }).at(-1)!
      expect(confirmar).toBeEnabled()
      fireEvent.click(confirmar)

      await waitFor(() => expect(espias.convertirEnSerie).toHaveBeenCalledTimes(1))
      expect(espias.convertirEnSerie.mock.calls[0]![2]).toBe('PDV-ERP')
      // La puerta vieja no se usa cuando se eligió serie.
      expect(espias.convertir).not.toHaveBeenCalled()
    })

    it('si NINGUNA serie de pedido emite desde el ERP, el botón sigue bloqueado', () => {
      estado.stel = { quote: true, sales_order: true }
      estado.seriesPedido = [
        { codigo: 'PDV', esPorDefecto: true, autoridad: 'STEL' },
        { codigo: 'PDV-VIEJA', esPorDefecto: false, autoridad: 'STEL' },
      ]
      montar()
      expect(screen.getByRole('button', { name: 'Generar pedido' })).toBeDisabled()
    })
  })

  describe('pedido y nota de entrega en un solo paso', () => {
    it('no crea nada al abrir; al confirmar crea los dos y va a la nota', async () => {
      montar()
      fireEvent.click(screen.getByRole('button', { name: 'Más' }))
      fireEvent.click(screen.getByRole('button', { name: 'Pedido y nota de entrega' }))
      expect(espias.aEntrega).not.toHaveBeenCalled()

      fireEvent.change(screen.getByLabelText('Fecha de la nota de entrega'), {
        target: { value: '2026-12-24' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Generar los dos' }))

      expect(await screen.findByText('detalle de la entrega')).toBeInTheDocument()
      expect(espias.aEntrega).toHaveBeenCalledTimes(1)
      expect(espias.aEntrega).toHaveBeenCalledWith('q1', '2026-09-16T12:30:00.000Z', {
        seriePedido: null,
        serieEntrega: null,
        fecha: '2026-12-24',
      })
      expect(espias.convertir).not.toHaveBeenCalled()
    })

    it('si falla, el diálogo queda abierto con el motivo', async () => {
      espias.aEntrega.mockRejectedValueOnce(new Error('No hay depósito'))
      montar()
      fireEvent.click(screen.getByRole('button', { name: 'Más' }))
      fireEvent.click(screen.getByRole('button', { name: 'Pedido y nota de entrega' }))
      fireEvent.click(screen.getByRole('button', { name: 'Generar los dos' }))
      expect(await screen.findByText(/No hay depósito/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Generar los dos' })).toBeEnabled()
    })

    it('se ofrece en una cotización que numeró STEL: su número ya está emitido', () => {
      estado.stel = { quote: true }
      montar()
      expect(screen.getByRole('button', { name: 'Generar pedido' })).toBeEnabled()
      fireEvent.click(screen.getByRole('button', { name: 'Más' }))
      expect(screen.getByRole('button', { name: 'Pedido y nota de entrega' })).toBeEnabled()
    })

    it('no se ofrece si STEL numera el pedido o la nota, ni a quien sólo mira', () => {
      for (const tipo of ['delivery', 'sales_order']) {
        estado.stel = { [tipo]: true }
        const { unmount } = montar()
        fireEvent.click(screen.getByRole('button', { name: 'Más' }))
        expect(screen.queryByRole('button', { name: 'Pedido y nota de entrega' })).not.toBeInTheDocument()
        unmount()
      }
      estado.stel = {}
      estado.rol = 'viewer'
      montar()
      expect(screen.queryByRole('button', { name: 'Pedido y nota de entrega' })).not.toBeInTheDocument()
    })
  })

  it('«Marcar perdida…» vive en el seguimiento, y la principal sigue siendo generar pedido', async () => {
    montar()
    const perdida = await screen.findByRole('button', { name: 'Marcar perdida…' })
    expect(perdida.closest('section')).toHaveAccessibleName('Seguimiento')
    expect(screen.getByRole('button', { name: 'Agendar contacto' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Generar pedido' })).toBeVisible()
  })

  it('una cotización cerrada no ofrece editar y lo explica una sola vez', () => {
    estado.doc = cotizacion({ estado: 'accepted' })
    montar()

    expect(screen.getByText('Cerrada')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    expect(screen.getAllByText('La cotización está cerrada y no se puede modificar.')).toHaveLength(1)
  })

  it('quien no escribe no ve acciones de escritura', () => {
    estado.rol = 'salesperson'
    montar()
    for (const nombre of ['Generar pedido', 'Editar', 'Eliminar']) {
      expect(screen.queryByRole('button', { name: nombre })).toBeNull()
    }
    expect(screen.getByRole('button', { name: 'Ver / Imprimir' })).toBeInTheDocument()
  })

  it('Editar abre el modo edición con Guardar, Guardar y editar, Descartar y el interruptor de la vista previa', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))

    expect(screen.getByRole('button', { name: 'Guardar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar y editar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeInTheDocument()
    // Fase 200: el interruptor de la vista previa vuelve a la barra de edición
    // (pedido del usuario: ocultarla/mostrarla mientras edita).
    expect(screen.getByRole('button', { name: /vista previa/i })).toBeInTheDocument()
    // Las acciones incompatibles con un borrador a medias siguen sin ofrecerse.
    for (const nombre of ['Generar pedido', 'Duplicar', 'Ver / Imprimir', 'Eliminar']) {
      expect(screen.queryByRole('button', { name: nombre })).toBeNull()
    }
  })

  it('sin cambios, Guardar está apagado', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar y editar' })).toBeDisabled()
    expect(screen.getByText(/Sin cambios todavía/)).toBeInTheDocument()
  })

  it('NO se escribe nada hasta apretar Guardar', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))

    const titulo = screen.getByLabelText(/Título/)
    fireEvent.change(titulo, { target: { value: 'ZZ nuevo título' } })

    // El corazón de E2: se editó, y la base no se tocó.
    expect(espias.guardar).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled()
    expect(screen.getByText(/Hay cambios sin guardar/)).toBeInTheDocument()
  })

  it('Guardar manda UNA sola llamada, con el testigo de concurrencia', async () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ nuevo título' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    // La mutación es asíncrona: la llamada llega después del clic.
    await waitFor(() => expect(espias.guardar).toHaveBeenCalledTimes(1))
    const [quoteId, esperado, cabecera] = espias.guardar.mock.calls[0]!
    expect(quoteId).toBe('q1')
    expect(esperado).toBe('2026-09-16T12:30:00.000Z')
    expect(cabecera).toEqual({ title: 'ZZ nuevo título' })
  })

  it('Descartar con cambios pide confirmación y no escribe', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ otro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))

    expect(screen.getByRole('alertdialog', { name: 'Hay cambios sin guardar' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Descartar cambios' }))

    expect(espias.guardar).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument()
  })

  it('irse a otra cotización con cambios PREGUNTA antes de perder el borrador', async () => {
    montar('/ventas/cotizaciones/q1', <Link to="/ventas/cotizaciones/q2">ir a otra</Link>)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ borrador de q1' } })

    // Primer intento: se frena y se explica.
    fireEvent.click(screen.getByRole('link', { name: 'ir a otra' }))
    const dialogo = await screen.findByRole('alertdialog', { name: 'Hay cambios sin guardar' })
    expect(within(dialogo).getByText(/los cambios que hiciste se van a perder/)).toBeInTheDocument()

    // «Seguir editando»: se queda y el borrador sigue.
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Seguir editando' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.getByLabelText(/Título/)).toHaveValue('ZZ borrador de q1')
    expect(espias.guardar).not.toHaveBeenCalled()

    // «Descartar y salir»: recién ahí se navega.
    fireEvent.click(screen.getByRole('link', { name: 'ir a otra' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Descartar y salir' }))

    // El documento nuevo abre en lectura, sin el borrador del anterior.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(espias.guardar).not.toHaveBeenCalled()
  })

  it('con la edición cerrada, navegar no pregunta nada', async () => {
    montar('/ventas/cotizaciones/q1', <Link to="/ventas/cotizaciones/q2">ir a otra</Link>)
    fireEvent.click(screen.getByRole('link', { name: 'ir a otra' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('editar sin tocar nada tampoco pregunta: no hay cambios que perder', async () => {
    montar('/ventas/cotizaciones/q1', <Link to="/ventas/cotizaciones/q2">ir a otra</Link>)
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.click(screen.getByRole('link', { name: 'ir a otra' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('cambiar de pestaña NO descarta el borrador ni pregunta', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText(/Título/), { target: { value: 'ZZ sobrevive' } })

    fireEvent.click(screen.getByRole('tab', { name: /Líneas/ }))

    expect(screen.getByLabelText(/Título/)).toHaveValue('ZZ sobrevive')
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled()
  })
})

describe('Cotización · pestañas', () => {
  it('Información muestra lo que falta como faltante, y la tarifa vacía se dice así', () => {
    montar()

    // Vendedor y forma de pago: decisiones de negocio tomadas, hoy vacías.
    expect(screen.getAllByText('Sin registrar').length).toBeGreaterThanOrEqual(2)
    // De dónde salió el documento no está en la tarjeta de arriba: es una
    // fila de «Más información» (Fase 84).
    expect(screen.queryByText(/Migrado desde STEL/)).toBeNull()
    // Fase 15 · E2: el documento sí guarda su tarifa. Sin ella, se dice que
    // no quedó registrada, que no es lo mismo que inferir la del cliente. La
    // tarifa bajó a «Más información» en la Fase 199.
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    expect(screen.getByText('Tarifa')).toBeInTheDocument()
    expect(screen.getByText('Sin tarifa registrada')).toBeInTheDocument()
  })

  it('con tarifa registrada, Información muestra su nombre (Fase 15 E2)', () => {
    estado.doc = cotizacion({ listaPrecioId: 'pl1', listaPrecioNombre: 'Mayorista' })
    montar()

    // La tarifa vive en «Más información» desde la Fase 199.
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    expect(screen.getByText('Mayorista')).toBeInTheDocument()
    expect(screen.queryByText('Sin tarifa registrada')).toBeNull()
  })

  /*
   * El contacto volvió a la tarjeta de arriba en la Fase 199, al lado del
   * agente (pedido del usuario). Este test custodia que se vea en la ficha —
   * con su rol y su mail— y que el nombre del cliente siga abriendo su ficha
   * rápida.
   */
  it('el contacto va en la tarjeta de arriba, al lado del agente (Fase 199)', () => {
    estado.doc = cotizacion({
      contactoNombre: 'Ana Pérez',
      contactoRol: 'Compras',
      contactoEmail: 'ana@ejemplo.com',
      contactoTelefono: null,
    })
    montar()
    expect(screen.getByText(/Compras · ana@ejemplo.com/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Consulta MercadoLibre' })).toBeInTheDocument()
  })

  it('Adjuntos dice que no hay, sin prometer nada más', async () => {
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Adjuntos' }))
    expect(await screen.findByText('Sin archivos adjuntos.')).toBeInTheDocument()
  })

  it('Relacionados muestra la cadena real y no inventa facturas ni cobranzas', () => {
    estado.relacionados = {
      ...sinRelacionados,
      pedidos: [
        { tipo: 'pedido', id: 'p1', numero: 'PDV01321', fecha: '2026-09-16', estado: 'confirmed', moneda: 'ARS', total: 484 },
      ],
    }
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Relacionados' }))

    expect(screen.getByRole('link', { name: /PDV01321/ })).toHaveAttribute('href', '/ventas/pedidos/p1')
    expect(screen.getByRole('heading', { name: 'Entregas' })).toBeInTheDocument()
    // Facturas y cobranzas no existen todavía como documento: no se dibuja su hueco.
    expect(screen.queryByRole('heading', { name: 'Facturas' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Cobranzas' })).toBeNull()
  })

  it('Trazabilidad cuenta los hechos en castellano, sin ids ni JSON', () => {
    const eventos: EventoAuditoria[] = [
      {
        id: 7,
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
    expect(screen.queryByText(/q1/)).toBeNull()
  })

  it('Trazabilidad sin eventos explica qué se registra', () => {
    montar()
    fireEvent.click(screen.getByRole('tab', { name: 'Trazabilidad' }))
    expect(screen.getByText(/Todavía no hay cambios registrados/)).toBeInTheDocument()
  })

  it('un enlace con la pestaña abre directo en esa pestaña', () => {
    montar('/ventas/cotizaciones/q1?tab=relacionados')
    expect(screen.getByRole('tab', { name: 'Relacionados' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('Cotización · ficha rápida del cliente (Fase 19 · E3)', () => {
  // `estado.doc` está declarado `unknown` en este archivo; acá se estrecha una
  // sola vez en vez de castear en cada aserción.
  const doc = () => estado.doc as DocumentoDetalle
  /**
   * Fase 27 · E5: ya no hay pestaña que abrir. El panel de datos está
   * siempre arriba de las líneas, como en el alta, así que estos tests sólo
   * tienen que acotar dónde miran: el nombre del cliente aparece también en
   * el encabezado y en la hoja.
   */
  const panel = () => screen.getByRole('tabpanel')

  it('el cliente es un botón que abre la ficha sin salir del documento', () => {
    montar()
    const boton = within(panel()).getByRole('button', { name: doc().clienteNombre })
    fireEvent.click(boton)

    expect(screen.getByRole('dialog', { name: 'Ficha rápida' })).toBeInTheDocument()
    expect(screen.getByText(`ficha rápida de ${doc().clienteId}`)).toBeInTheDocument()
    // Sigue siendo la pantalla de la cotización: no se navegó a Clientes.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(doc().numero)
  })

  it('se cierra y el documento sigue ahí', () => {
    montar()
    fireEvent.click(within(panel()).getByRole('button', { name: doc().clienteNombre }))
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar la ficha' }))

    expect(screen.queryByRole('dialog', { name: 'Ficha rápida' })).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(doc().numero)
  })

  /** Sin cliente no hay ficha que abrir: se muestra el nombre y nada más. */
  it('un documento sin cliente no ofrece el botón', () => {
    estado.doc = { ...doc(), clienteId: null }
    montar()
    // Acotado al panel: el nombre del cliente también está en el encabezado.
    expect(within(panel()).queryByRole('button', { name: doc().clienteNombre })).toBeNull()
    expect(within(panel()).getAllByText(doc().clienteNombre)[0]).toBeInTheDocument()
  })
})

/**
 * La hoja del documento, al lado del editor (Fase 26 · E2).
 *
 * El pedido fue que una cotización vieja se vea igual que una nueva: con el
 * documento a la derecha, editable si el documento se puede editar. Antes esta
 * pantalla no tenía hoja y para ver cómo salía había que abrir el modal de
 * impresión, donde no se puede tocar nada.
 */
describe('La hoja del documento', () => {
  const hoja = () => screen.queryByRole('region', { name: 'Documento' })

  it('con pantalla ancha aparece sola, con el documento adentro', async () => {
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())
    // Es el documento de verdad: su número y su cliente están en la hoja.
    expect(within(hoja()!).getByText('COTI02558')).toBeInTheDocument()
    expect(within(hoja()!).getByText(/Candado de bloqueo LOTO/)).toBeInTheDocument()
  })

  it('con pantalla angosta no ocupa lugar, y el botón la muestra', async () => {
    estado.pantallaAncha = false
    montar()
    expect(hoja()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }))
    await waitFor(() => expect(hoja()).not.toBeNull())
  })

  it('con pantalla ancha el botón la puede esconder', async () => {
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar vista previa' }))
    expect(hoja()).toBeNull()
  })

  /**
   * Y el botón está DONDE SE LO BUSCA (Fase 84).
   *
   * Vivía en la cabecera de «Líneas», que en un documento con la hoja al lado
   * queda abajo y fuera de la vista: «no veo el botón para cerrar la vista
   * previa». Ahora está en la barra de acciones, al lado del formato de la
   * hoja, que es la otra cosa que se le hace.
   */
  it('el botón vive en la barra de acciones', async () => {
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())

    const barra = screen.getByRole('group', { name: 'Acciones del documento' })
    expect(within(barra).getByRole('button', { name: 'Ocultar vista previa' })).toBeInTheDocument()
  })

  /* Fase 200: el usuario pidió poder ocultar/mostrar la hoja mientras edita,
     así que el interruptor volvió a la barra de edición. Con la pantalla ancha
     la hoja arranca abierta, así que el botón dice «Ocultar vista previa». */
  it('editando, el interruptor de la vista previa está en la barra', () => {
    estado.pantallaAncha = true
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))

    const barra = screen.getByRole('group', { name: 'Acciones del documento' })
    expect(within(barra).getByRole('button', { name: 'Ocultar vista previa' })).toBeInTheDocument()
    expect(within(barra).getByRole('button', { name: 'Guardar y editar' })).toBeInTheDocument()
  })

  /**
   * La frontera que importa: un documento que no se puede editar muestra la
   * hoja como documento, sin los controles de edición. Si se rompe, el
   * «+ Agregar producto» termina impreso en algo que va a un cliente.
   */
  it('un documento no editable muestra la hoja sin controles de edición', async () => {
    estado.doc = cotizacion({ estado: 'accepted' })
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())
    expect(within(hoja()!).queryByRole('button', { name: /Agregar producto/ })).toBeNull()
  })

  it('en borrador y editando, la hoja es el editor', async () => {
    estado.doc = cotizacion({ estado: 'draft' })
    estado.pantallaAncha = true
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    await waitFor(() => expect(hoja()).not.toBeNull())
    expect(within(hoja()!).getByRole('button', { name: /Agregar producto/ })).toBeInTheDocument()
  })
})

/*
 * Los controles de la hoja, en la barra de acciones (Fase 81).
 *
 * «Lo de precios con impuestos directamente sacalo porque no va a ir. Y lo de
 * valorado subilo al rectángulo de arriba, donde están Cotizaciones, Ya tiene
 * pedido, Ver/Imprimir y Más, para ganar más espacio.»
 *
 * El renglón que ocupaban arriba de la hoja eran 40 px que le sacaban al
 * documento. El alta ya lo hacía así desde la Fase 28 · E12; esto lo empareja.
 */
describe('Los controles de la hoja', () => {
  const hoja = () => screen.queryByRole('region', { name: 'Documento' })

  it('el formato vive en la barra de acciones y no arriba de la hoja', async () => {
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())

    const formato = screen.getByLabelText('Formato')
    expect(formato).toBeInTheDocument()
    // En la barra pegajosa, con el resto de las acciones del documento.
    expect(hoja()!.contains(formato)).toBe(false)
  })

  it('«Precios con impuestos» ya no está', async () => {
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())
    expect(screen.queryByLabelText(/Precios con impuestos/)).toBeNull()
  })

  /* «Con foto del producto» tampoco, desde la Fase 83: la foto se va a ver
     siempre, así que el interruptor no decidía nada y le comía ancho a la
     barra. El valor sigue viajando prendido —eso lo prueba el test del
     hook—; lo que se prueba acá es que no quedó el control. */
  it('«Con foto del producto» ya no está', async () => {
    estado.pantallaAncha = true
    montar()
    await waitFor(() => expect(hoja()).not.toBeNull())
    expect(screen.queryByLabelText(/Con foto del producto/)).toBeNull()
  })
})

/*
 * El encabezado del documento, en un solo renglón (Fase 83).
 *
 * «El número de cotización, pendiente y emitido en el ERP tiene que estar
 * arriba, al lado de Cotizaciones.»
 *
 * Eran dos renglones —«← Cotizaciones» arriba, el número abajo— y pasan a
 * ser uno, pegado a la barra de acciones.
 *
 * El circuito se probó acá arriba y se volvió a la barra: «la trazabilidad de
 * cotización, pedido, entrega, factura tiene que ir dentro de ese rectángulo».
 * Así que lo que se prueba es que siga ahí, una sola vez, y no en el
 * encabezado.
 */
describe('El encabezado del documento', () => {
  const barra = () => screen.getByRole('group', { name: 'Acciones del documento' })
  const circuito = () => screen.getByRole('navigation', { name: 'Circuito de la venta' })
  /* Por omisión el mock de la cadena no devuelve nada y el circuito no se
     dibuja. Acá el circuito ES lo que se prueba, así que hace falta una. */
  const conCadena = () => {
    estado.cadena = { cotizacion: null, pedido: null, entrega: null, factura: null }
  }

  /**
   * Ya no hay encabezado propio (Fase 84).
   *
   * «Lo de arriba que dice COT-BTS00008, pendiente, emitido en el ERP, eso
   * sacalo, así se sube todo mucho más.» El número y el estado pasaron a ser
   * dos filas de la ficha, que es donde el sistema anterior los tiene, y la
   * vuelta al listado ya estaba en la barra.
   *
   * Lo que NO puede irse es el h1: sin él la página se queda sin encabezado
   * para quien navega saltando por títulos. Vive invisible en la barra, como
   * en el alta desde la Fase 28 · E12. Eso es lo que se prueba acá.
   */
  it('el número es el h1 invisible de la barra, y no un renglón aparte', async () => {
    estado.pantallaAncha = true
    conCadena()
    montar()
    await waitFor(() => expect(circuito()).toBeInTheDocument())

    // El h1 del número, adentro de la barra y sin verse. (La hoja de al lado
    // tiene el suyo, que es el título del documento impreso: por eso se busca
    // por nombre y no se cuentan los h1 de la pantalla.)
    const titulo = screen.getByRole('heading', { level: 1, name: 'COTI02558' })
    expect(barra().contains(titulo)).toBe(true)
    expect(titulo).toHaveClass('sr-only')
  })

  /* Y el estado se lee en la ficha, que es donde fue a parar. */
  it('el estado pasa a ser una fila de la ficha', () => {
    montar()
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toContain('Estado')
    expect(screen.getByText('Pendiente')).toBeInTheDocument()
  })

  /**
   * Y la barra conserva la SUYA, que parece la misma y no lo es.
   *
   * Se sacó por duplicada y se volvió a poner el mismo día: la barra está
   * pegada y el encabezado no, así que con el documento scrolleado la del
   * encabezado ya no está en pantalla. «Cuando scrolleo no puedo salir de ahí
   * directo.»
   *
   * Este test existe para que no se la vuelvan a llevar por limpieza: dos
   * enlaces al mismo listado parecen uno de más hasta que se baja la página.
   */
  it('la barra conserva su propia vuelta, porque es la que acompaña al scroll', async () => {
    estado.pantallaAncha = true
    conCadena()
    montar()
    await waitFor(() => expect(circuito()).toBeInTheDocument())

    expect(within(barra()).getByRole('link', { name: /Cotizaciones/ })).toBeInTheDocument()
  })

  it('el circuito vive en la barra de acciones y una sola vez', async () => {
    estado.pantallaAncha = true
    conCadena()
    montar()
    await waitFor(() => expect(circuito()).toBeInTheDocument())

    expect(barra().contains(circuito())).toBe(true)

    // También al editar, que es la otra barra: es el mismo dato y no se repite.
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.getAllByRole('navigation', { name: 'Circuito de la venta' })).toHaveLength(1)
    expect(barra().contains(circuito())).toBe(true)
  })
})

/*
 * Mandarle la cotización al cliente (Fase 84).
 *
 * «Entre el botón de Ver/Imprimir y Más quiero que esté la opción de enviar
 * por mail. Entonces ahí se abre como una plantilla enviando la cotización
 * por mail al cliente correspondiente.»
 *
 * El modal es perezoso y adentro lleva el composer entero, así que acá NO se
 * abre: abrirlo arrastraría el cliente de Supabase al módulo y rompería la
 * suite que corre sin `.env`. Lo que se prueba es lo que se pidió del botón
 * —que exista, dónde está y quién lo ve—; lo de adentro tiene sus propios
 * tests en `mailDocumento`.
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

  it('tampoco aparece mientras se edita, como el resto de las acciones', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.queryByRole('button', { name: 'Enviar por mail' })).toBeNull()
  })
})

/*
 * Dónde vive «Más información» según esté la hoja (Fase 84).
 *
 * «Cuando está la vista previa, lo de Más información tiene que ir en
 * líneas.» Con la hoja al lado la columna mide unos 500 px y mandar seis
 * campos a una pestaña es un viaje de ida y vuelta para ver dos datos; con la
 * hoja cerrada hay ancho y la pestaña se gana el lugar.
 *
 * Es el MISMO bloque: lo que cambia es dónde se monta. Y lo que no puede
 * pasar es quedar mirando una pestaña que dejó de existir.
 */
describe('Más información, según la hoja', () => {
  it('con la hoja cerrada es una pestaña', () => {
    estado.pantallaAncha = true
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar vista previa' }))

    expect(screen.getByRole('tab', { name: 'Más información' })).toBeInTheDocument()
    // Y su contenido no está hasta que se la abre.
    expect(screen.queryByText('Tipo de cambio')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    expect(screen.getByText('Tipo de cambio')).toBeInTheDocument()
  })

  it('con la hoja abierta no hay pestaña: va adentro de «Líneas»', () => {
    estado.pantallaAncha = true
    montar()

    expect(screen.queryByRole('tab', { name: 'Más información' })).toBeNull()
    // El bloque está igual, abajo de la tarjeta, sin tener que ir a ningún lado.
    expect(screen.getByText('Tipo de cambio')).toBeInTheDocument()
  })

  /* Y si se la abre y después se muestra la hoja, no se queda en una pestaña
     que ya no existe: vuelve a «Líneas». */
  it('abrir la hoja con la pestaña abierta no deja la pantalla en blanco', () => {
    estado.pantallaAncha = true
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar vista previa' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Más información' }))
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }))

    expect(screen.queryByRole('tab', { name: 'Más información' })).toBeNull()
    expect(screen.getByRole('tab', { name: /Líneas/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Tipo de cambio')).toBeInTheDocument()
  })
})
