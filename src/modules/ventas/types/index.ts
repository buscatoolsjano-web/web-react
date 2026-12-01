/** Los tres documentos del circuito que se migran en la Fase 4 · Stage 3. */
export type TipoDocumento = 'cotizacion' | 'pedido' | 'entrega'

/** Ruta de cada tipo, en un solo lugar. */
export const RUTA_DE: Record<TipoDocumento, string> = {
  cotizacion: '/ventas/cotizaciones',
  pedido: '/ventas/pedidos',
  entrega: '/ventas/entregas',
}

export const ETIQUETA_DE: Record<TipoDocumento, { singular: string; plural: string }> = {
  cotizacion: { singular: 'cotización', plural: 'cotizaciones' },
  pedido: { singular: 'pedido', plural: 'pedidos' },
  entrega: { singular: 'entrega', plural: 'entregas' },
}

/**
 * Una fila del listado.
 *
 * Es la MISMA forma para los tres documentos: en el legacy los tres listados
 * son literalmente el mismo listado con otra fuente, y no hay razón para
 * tener tres tipos que se diferencian en el nombre de la fecha.
 */
export interface DocumentoListado {
  id: string
  tipo: TipoDocumento
  /** El número tal como se muestra. Para el histórico es el original literal. */
  numero: string
  fecha: string
  clienteId: string | null
  clienteNombre: string
  titulo: string | null
  moneda: string | null
  total: number | null
  /** Estado crudo del backend; `estados.ts` lo traduce a etiqueta y color. */
  estado: string
  /** Segundo estado, sólo en pedidos: el de cumplimiento. */
  estadoSecundario: string | null
  vendedor: string | null
  serie: string | null
  /** Documento del que salió: la cotización de un pedido, el pedido de una entrega. */
  origen: string | null
  necesitaRevision: boolean
  motivosRevision: string[]
  numeroFueraDeSerie: boolean
  /** `true` si vino de la migración del legacy. */
  esHistorico: boolean
}

export interface PaginaDeDocumentos {
  filas: DocumentoListado[]
  total: number
}

/**
 * Los que no son de nadie: ni vendedor cargado ni autor.
 *
 * Son los que entraron por la sincronización de STEL, y es un filtro que se
 * usa: es el montón que hay que repartir.
 */
export const SIN_VENDEDOR = 'nadie'

export type OrdenVentas = 'fecha' | 'numero' | 'cliente' | 'total' | 'titulo' | 'estado'
export type DireccionOrden = 'asc' | 'desc'

export interface FiltrosVentas {
  /** Búsqueda por número de documento. */
  q: string
  clienteId: string | null
  estado: string | null
  moneda: string | null
  /** ISO `YYYY-MM-DD`. */
  desde: string | null
  hasta: string | null
  /** Sólo los que quedaron marcados para revisión en la migración. */
  soloRevision: boolean
  /**
   * La serie del documento (`COTI`, `COT-ERP`, `RT`, `RT-ML`).
   *
   * Fase 19 · E2: con la serie piloto conviviendo con la productiva, es lo
   * que separa las cotizaciones de prueba de las de verdad.
   */
  serie: string | null
  /**
   * De dónde salió: `con` (viene de un documento anterior) o `sin` (se
   * cargó a mano). Sólo pedidos y entregas; una cotización no tiene origen.
   */
  origen: 'con' | 'sin' | null
  /** Sólo pedidos: los que todavía tienen algo sin entregar. */
  pendienteDeEntrega: boolean
  /**
   * Sólo las cotizaciones abiertas (Fase 21 · E3).
   *
   * «Abierta» es emitida y sin pedido confirmado derivado: incluye las
   * aceptadas que todavía no se convirtieron. La regla NO está acá: está en
   * la función `abierta(sales_quotes)` de la base, la misma que cuenta el
   * informe de pipeline. Así el número del Dashboard y el del listado no
   * pueden separarse.
   */
  soloAbiertas: boolean
  /**
   * Sólo cotizaciones: las que hay que reclamar o recotizar. Abiertas y, o
   * vencidas (`valid_until` pasada), o sin fecha de validez y con más de
   * `DIAS_PARA_RECLAMAR` días desde la fecha de la cotización.
   */
  paraReclamar: boolean
  /**
   * De quién es el documento (Fase 73).
   *
   * El id de la persona, o `SIN_VENDEDOR` para los que no son de nadie. Y
   * «de quién» quiere decir lo MISMO que la columna Vendedor: el vendedor
   * cargado y, cuando no hay —que es casi siempre—, quien lo creó. Dos
   * definiciones distintas de la misma palabra en la misma pantalla serían
   * una lista que se contradice con su propia columna.
   */
  vendedorId: string | null
  pagina: number
  porPagina: number
  orden: OrdenVentas
  direccion: DireccionOrden
}

/** Una cotización abierta sin fecha de validez se reclama pasados estos días. */
export const DIAS_PARA_RECLAMAR = 7

export const FILTROS_INICIALES: FiltrosVentas = {
  q: '',
  clienteId: null,
  estado: null,
  moneda: null,
  desde: null,
  hasta: null,
  soloRevision: false,
  serie: null,
  origen: null,
  pendienteDeEntrega: false,
  soloAbiertas: false,
  paraReclamar: false,
  vendedorId: null,
  pagina: 1,
  porPagina: 25,
  orden: 'fecha',
  direccion: 'desc',
}

// ── Detalle ────────────────────────────────────────────────────────────────

export interface LineaDocumento {
  id: string
  numeroLinea: number | null
  tipoLinea: 'item' | 'service' | 'chapter'
  productId: string | null
  sku: string | null
  nombre: string | null
  descripcion: string | null
  cantidad: number
  /** `null` en las 600 líneas de entrega históricas: el legacy no lo guardó. */
  precioUnitario: number | null
  descuentoPct: number | null
  tratamientoImpuesto: string | null
  tasaImpuesto: number | null
  /** Sólo en líneas de entrega: a qué línea de pedido corresponde. */
  ordenLineaId: string | null
  /** Plazo de entrega de la línea (cotización y pedido, 2026-11). */
  plazo?: string | null
  /**
   * Alternativa a la línea principal de arriba (sólo cotización, 2026-11): se
   * muestra en chico, no suma al total y no pasa al pedido.
   */
  alternativa?: boolean
}

/** El domicilio tal como estaba cuando se emitió el remito. */
export interface DomicilioSnapshot {
  street?: string | null
  city?: string | null
  state?: string | null
  postal_code?: string | null
  country_code?: string | null
  notes?: string | null
}

/**
 * Un contacto del cliente que figura en el documento (Fase 40).
 *
 * Con el nombre y el cargo ya resueltos: vienen en la misma consulta que el
 * documento, asi que imprimirlos no cuesta un viaje mas.
 */
export interface ContactoDocumento {
  id: string
  nombre: string
  rol: string | null
  email: string | null
  telefono: string | null
}

export interface DocumentoDetalle {
  id: string
  tipo: TipoDocumento
  numero: string
  numeroOriginal: string | null
  numeroSospechado: string | null
  fecha: string
  clienteId: string | null
  clienteNombre: string
  /** Para el documento impreso: el CUIT del cliente, si lo tiene cargado. */
  clienteCuit: string | null
  contactoNombre: string | null
  /** Los ids que necesita el editor para preseleccionar en los desplegables. */
  contactoId: string | null
  /**
   * Los contactos SECUNDARIOS del documento (Fase 40).
   *
   * El principal sigue siendo `contactoId`, que es la columna que ya leen la
   * impresión, el sync de STEL y los informes. Esto es el resto del equipo del
   * cliente que sigue la venta: el que especifica, el que paga.
   */
  contactosExtra: ContactoDocumento[]
  /**
   * Los vendedores que ACOMPAÑAN al principal (Fase 40).
   *
   * El principal sigue siendo `vendedorId`, que es el que cuenta en los
   * rankings y en los informes. El remito no tiene vendedor —es del pedido—,
   * así que ahí esto siempre viene vacío.
   */
  vendedoresExtra: { id: string; nombre: string }[]
  /** Sólo el pedido: la dirección de entrega elegida (Fase 17 · E3). */
  direccionEntregaId?: string | null
  vendedorId: string | null
  /** Sólo cotizaciones: con qué lista de precios se cotizó. */
  listaPrecioId: string | null
  /** El nombre de esa lista, para mostrarlo sin pedir las tarifas aparte. */
  listaPrecioNombre: string | null
  /** Cargo, correo y teléfono del contacto, cuando el contacto existe. */
  contactoRol: string | null
  contactoEmail: string | null
  contactoTelefono: string | null
  titulo: string | null
  moneda: string | null
  tipoCambio: number | null
  estado: string
  estadoSecundario: string | null
  vendedor: string | null
  serie: string | null
  notas: string | null
  formaPago: string | null
  /** Sólo remitos (Fase 15 · E5). */
  transporte: string | null
  seguimiento: string | null
  /**
   * Domicilio de entrega **congelado al crear el remito** (Fase 15 · E6).
   * `null` cuando no se registró: el remito histórico no dice adónde fue, y
   * mostrar el domicilio de hoy sería inventarlo.
   */
  /** Sólo remitos: el domicilio **congelado** al emitir (Fase 15 · E6). */
  domicilioEntrega: DomicilioSnapshot | null
  /**
   * Sólo pedidos: el domicilio **elegido**, que se lee del cliente cada vez
   * (Fase 17 · E3). No es un snapshot: si el cliente se muda, esto cambia. Lo
   * que no cambia es el remito ya emitido.
   */
  domicilioElegido: DomicilioSnapshot | null
  /** Sólo cotizaciones. */
  validaHasta: string | null
  descuentoPct: number | null
  percepcionPct: number | null
  subtotal: number | null
  impuesto: number | null
  total: number | null
  necesitaRevision: boolean
  motivosRevision: string[]
  numeroFueraDeSerie: boolean
  esHistorico: boolean
  /** `'stel'` en lo que vino de STEL; `null` en lo que emitió el ERP. */
  externalSource: string | null
  /** Nombre de quien lo creó; `null` en casi todo el histórico. */
  creadoPor: string | null
  creadoEn: string
  actualizadoEn: string
  lineas: LineaDocumento[]
  /** Sólo cotizaciones: la revisión vigente (0 = A). Ver lib/revisiones.ts. */
  revision?: number
  /** Documento origen, si lo hay. */
  origen: { tipo: TipoDocumento; id: string; numero: string } | null
}

/**
 * Un documento vinculado, para el panel de relacionados.
 *
 * `factura` y `pago` no son `TipoDocumento` porque no tienen pantalla propia
 * en esta fase: se muestran, pero no se navega a ellos.
 */
export interface DocumentoRelacionado {
  tipo: TipoDocumento | 'factura' | 'pago'
  id: string
  numero: string
  fecha: string
  estado: string
  moneda: string | null
  total: number | null
}

export interface Relacionados {
  cotizaciones: DocumentoRelacionado[]
  pedidos: DocumentoRelacionado[]
  entregas: DocumentoRelacionado[]
  /** Todavía vacías: `sales_invoices` y `payments` no tienen filas. */
  facturas: DocumentoRelacionado[]
  pagos: DocumentoRelacionado[]
}
