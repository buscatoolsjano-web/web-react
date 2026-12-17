/**
 * Cómo se lee una fila de la Actividad del equipo (2026-12-17).
 *
 * La base guarda códigos (`entidad: 'cotizacion'`, `accion: 'cambio_estado'`,
 * `detalle: { de: 'sent', a: 'accepted' }`); acá se vuelven una frase
 * («pasó la cotización de enviada a aceptada») y un destino para tocarla.
 * Todo puro: se prueba sin pantalla.
 */

export interface FilaActividad {
  id: number
  actorId: string | null
  actor: string
  /** 'pantalla', 'asistente' o 'agente'. */
  origen: string
  area: string
  entidad: string
  entidadId: string | null
  etiqueta: string | null
  accion: string
  detalle: Record<string, unknown>
  veces: number
  creadoEn: string
  actualizadoEn: string
}

/** Con artículo, para armar la frase: «la cotización», «el pedido». */
const NOMBRES: Record<string, string> = {
  cotizacion: 'la cotización',
  pedido: 'el pedido',
  nota_entrega: 'la nota de entrega',
  factura: 'la factura',
  cliente: 'el cliente',
  pedido_compra: 'el pedido de compra',
  recepcion: 'la recepción',
  factura_proveedor: 'la factura de proveedor',
  proveedor: 'el proveedor',
  producto: 'el producto',
  correo: 'el mail',
}

/** Los estados como se dicen acá. Lo que no está, se muestra tal cual. */
const ESTADOS: Record<string, string> = {
  draft: 'borrador',
  sent: 'enviada',
  accepted: 'aceptada',
  rejected: 'rechazada',
  confirmed: 'confirmado',
  cancelled: 'cancelado',
  shipped: 'despachada',
  delivered: 'entregada',
  issued: 'emitida',
  paid: 'cobrada',
  registered: 'registrada',
  active: 'activo',
  inactive: 'inactivo',
  discontinued: 'discontinuado',
  pendiente: 'pendiente',
  en_proceso: 'en proceso',
  resuelto: 'resuelto',
}

export const AREAS: { valor: string; etiqueta: string }[] = [
  { valor: 'ventas', etiqueta: 'Ventas' },
  { valor: 'compras', etiqueta: 'Compras' },
  { valor: 'clientes', etiqueta: 'Clientes' },
  { valor: 'catalogo', etiqueta: 'Catálogo' },
  { valor: 'correo', etiqueta: 'Correo' },
]

export function estadoLegible(codigo: unknown): string {
  if (typeof codigo !== 'string' || codigo === '') return '—'
  return ESTADOS[codigo] ?? codigo.replace(/_/g, ' ')
}

function nombreDe(entidad: string): string {
  return NOMBRES[entidad] ?? entidad.replace(/_/g, ' ')
}

const texto = (v: unknown): string => (typeof v === 'string' ? v : '')

/** La acción, sin quién: «creó la cotización», «editó el pedido (4 cambios)». */
export function frase(f: Pick<FilaActividad, 'entidad' | 'accion' | 'detalle' | 'veces' | 'actor'>): string {
  const nombre = nombreDe(f.entidad)

  if (f.entidad === 'correo') {
    switch (f.accion) {
      case 'asigno': {
        if (f.detalle['libero'] === true) return 'dejó el mail sin asignar'
        const a = texto(f.detalle['a'])
        return a === '' || a === f.actor ? 'tomó el mail' : `le pasó el mail a ${a}`
      }
      case 'respondio':
        return 'contestó el mail'
      case 'envio':
        return 'mandó un mail'
      case 'cambio_estado':
        return `marcó el mail como ${estadoLegible(f.detalle['a'])}`
      case 'vinculo_cliente':
        return 'vinculó el mail a un cliente'
      case 'borro':
        return 'borró el mail'
      case 'restauro':
        return 'recuperó el mail'
    }
  }

  switch (f.accion) {
    case 'creo':
      return `creó ${nombre}`
    case 'borro':
      return `borró ${nombre}`
    case 'restauro':
      return `recuperó ${nombre}`
    case 'cambio_estado':
      return `pasó ${nombre} de ${estadoLegible(f.detalle['de'])} a ${estadoLegible(f.detalle['a'])}`
    case 'edito': {
      const cantidad = typeof f.detalle['cantidad'] === 'number' ? f.detalle['cantidad'] : 1
      if (f.entidad === 'producto' && cantidad > 1) return `editó ${cantidad} productos`
      return f.veces > 1 ? `editó ${nombre} (${f.veces} cambios)` : `editó ${nombre}`
    }
    default:
      return `${f.accion.replace(/_/g, ' ')} ${nombre}`
  }
}

/** Cómo lo hizo: nada si fue a mano; «con el Asistente» o «con un agente». */
export function conQue(origen: string): string | null {
  if (origen === 'asistente') return 'con el Asistente'
  if (origen === 'agente') return 'con un agente'
  return null
}

/** A dónde lleva tocar la fila. Lo borrado o lo masivo no lleva a ningún lado. */
export function destinoDe(f: Pick<FilaActividad, 'entidad' | 'entidadId' | 'etiqueta' | 'accion'>): string | null {
  if (f.accion === 'borro' || !f.entidadId) return null
  const id = encodeURIComponent(f.entidadId)
  switch (f.entidad) {
    case 'cotizacion':
      return `/ventas/cotizaciones/${id}`
    case 'pedido':
      return `/ventas/pedidos/${id}`
    case 'nota_entrega':
      return `/ventas/entregas/${id}`
    case 'factura':
      return `/ventas/facturas/${id}`
    case 'cliente':
      return `/clientes/${id}`
    case 'pedido_compra':
      return `/compras/pedidos/${id}`
    case 'recepcion':
      return `/compras/recepciones/${id}`
    case 'factura_proveedor':
      return `/compras/facturas/${id}`
    case 'proveedor':
      return `/compras/proveedores/${id}`
    case 'correo':
      return `/emails/${id}`
    case 'producto': {
      // El catálogo abre por SKU, y la etiqueta arranca con él: «PRO123 · Llave…».
      const sku = (f.etiqueta ?? '').split(' · ')[0]?.trim() ?? ''
      return sku ? `/catalogo/${encodeURIComponent(sku)}` : null
    }
    default:
      return null
  }
}

/**
 * Dónde está alguien, en palabras, a partir de la ruta que tiene abierta.
 * Lo de más adentro va primero: «/ventas/cotizaciones/123» es «una
 * cotización», no «Cotizaciones».
 */
const LUGARES: [RegExp, string][] = [
  [/^\/ventas\/cotizaciones\/nueva/, 'armando una cotización nueva'],
  [/^\/ventas\/cotizaciones\/[^/]+/, 'en una cotización'],
  [/^\/ventas\/cotizaciones/, 'en Cotizaciones'],
  [/^\/ventas\/pedidos\/nuevo/, 'armando un pedido nuevo'],
  [/^\/ventas\/pedidos\/[^/]+/, 'en un pedido'],
  [/^\/ventas\/pedidos/, 'en Pedidos'],
  [/^\/ventas\/entregas\/[^/]+/, 'en una nota de entrega'],
  [/^\/ventas\/(entregas|pendiente-entregar)/, 'en Notas de entrega'],
  [/^\/ventas\/facturas\/[^/]+/, 'en una factura'],
  [/^\/ventas\/facturas/, 'en Facturas'],
  [/^\/clientes\/nuevo/, 'dando de alta un cliente'],
  [/^\/clientes\/[^/]+/, 'en la ficha de un cliente'],
  [/^\/clientes/, 'en Clientes'],
  [/^\/compras\/pedidos\/[^/]+/, 'en un pedido de compra'],
  [/^\/compras\/pedidos/, 'en Pedidos de compra'],
  [/^\/compras\/recepciones\/[^/]+/, 'en una recepción'],
  [/^\/compras\/(recepciones|pendiente-recibir)/, 'en Recepciones'],
  [/^\/compras\/facturas\/[^/]+/, 'en una factura de proveedor'],
  [/^\/compras\/facturas/, 'en Facturas de proveedor'],
  [/^\/compras\/proveedores\/[^/]+/, 'en la ficha de un proveedor'],
  [/^\/compras/, 'en Compras'],
  [/^\/catalogo\/[^/]+/, 'en la ficha de un producto'],
  [/^\/catalogo/, 'en el Catálogo'],
  [/^\/precios/, 'en Listas de precios'],
  [/^\/emails\/(redactar|borradores)/, 'escribiendo un mail'],
  [/^\/emails\/[^/]+/, 'leyendo un mail'],
  [/^\/emails/, 'en la bandeja de Emails'],
  [/^\/whatsapp/, 'en WhatsApp'],
  [/^\/chat/, 'en el Chat'],
  [/^\/informes/, 'en Informes'],
  [/^\/actividad/, 'en Actividad del equipo'],
  [/^\/mantenimiento/, 'en Mantenimiento'],
  [/^\/web/, 'en la sección Web'],
  [/^\/configuracion/, 'en Configuración'],
  [/^\/inicio/, 'en el Inicio'],
]

export function lugarDeRuta(ruta: string): string {
  for (const [patron, lugar] of LUGARES) if (patron.test(ruta)) return lugar
  return 'en el ERP'
}

/**
 * La lista de quién está: una persona aparece una vez aunque tenga varias
 * pestañas abiertas (se queda con la que movió último), y yo no aparezco.
 */
export interface PresenteEquipo {
  userId: string
  nombre: string
  ruta: string
  desde: string
}

export function unaPorPersona(metas: PresenteEquipo[], yo: string | null): PresenteEquipo[] {
  const porPersona = new Map<string, PresenteEquipo>()
  for (const m of metas) {
    if (!m.userId || m.userId === yo) continue
    const antes = porPersona.get(m.userId)
    if (!antes || m.desde > antes.desde) porPersona.set(m.userId, m)
  }
  return [...porPersona.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}
