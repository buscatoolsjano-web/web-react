import type { CadenaDocumento, EslabonCadena, PasoCadena } from './cadena'

export interface PasoSiguienteVenta {
  /** La frase que se le muestra a la persona. */
  texto: string
  /** `true` cuando la venta terminó: se muestra con un tilde, sin «Paso siguiente». */
  listo: boolean
  /**
   * El documento donde se hace el paso, si NO es el que está abierto: la nota
   * lleva un enlace para ir. `null` cuando el paso se hace acá mismo (con el
   * botón principal de la barra).
   */
  destino: { ruta: string; rotulo: string } | null
}

const RUTA: Record<PasoCadena, string> = {
  cotizacion: '/ventas/cotizaciones',
  pedido: '/ventas/pedidos',
  entrega: '/ventas/entregas',
  factura: '/ventas/facturas',
}

/** El rótulo del enlace, con el artículo bien contraído («al pedido»). */
const IR_A: Record<PasoCadena, string> = {
  cotizacion: 'Ir a la cotización',
  pedido: 'Ir al pedido',
  entrega: 'Ir a la nota de entrega',
  factura: 'Ir a la factura',
}

/** Un eslabón que cuenta: existe y no está anulado. */
const vivo = (e: EslabonCadena | null): e is EslabonCadena =>
  e !== null && e.estado !== 'cancelled' && e.estado !== 'rejected'

/**
 * Qué toca hacer ahora con la venta (2026-12-14), igual que «Paso siguiente»
 * en Compras.
 *
 * Mira la venta entera —la cadena cotización → pedido → nota de entrega →
 * factura— y devuelve UN paso: el más adelantado que falta. Es la misma
 * respuesta parado en cualquiera de los documentos, así que la persona nueva
 * siempre sabe qué sigue y dónde se hace.
 *
 * Sin frase (`null`) cuando no hay nada que sugerir: un documento anulado o
 * rechazado.
 *
 * Los documentos que llegan de STEL (`imported_at` no nulo) SÍ llevan frase:
 * son casi todos (242 de 245 pedidos de Buscatools), la sincronización es
 * diaria y la operación sigue sobre ellos. La frase dice lo mismo que el
 * botón principal de la barra, que ya se les ofrece.
 *
 * `estadoEntrega` es el avance de entrega del pedido (`pending`,
 * `partially_delivered`, `delivered`…); sólo se sabe parado en el pedido.
 */
export function pasoSiguienteVenta(
  actual: PasoCadena,
  estadoActual: string,
  cadena: CadenaDocumento,
  opciones: { estadoEntrega?: string | null } = {},
): PasoSiguienteVenta | null {
  if (estadoActual === 'cancelled' || estadoActual === 'rejected') return null

  const ir = (paso: PasoCadena, e: EslabonCadena): PasoSiguienteVenta['destino'] =>
    paso === actual ? null : { ruta: `${RUTA[paso]}/${e.id}`, rotulo: `${IR_A[paso]} ${e.numero}` }
  const paso = (
    texto: string,
    destino: PasoSiguienteVenta['destino'] = null,
  ): PasoSiguienteVenta => ({
    texto,
    listo: false,
    destino,
  })

  const { cotizacion, pedido, entrega, factura } = cadena

  // 1. La factura, si ya existe, es lo último de la venta.
  if (vivo(factura)) {
    if (factura.estado === 'paid') {
      return {
        texto: 'Venta completa: entregada, facturada y cobrada.',
        listo: true,
        destino: null,
      }
    }
    if (factura.estado === 'draft') {
      return paso(
        `Cuando Tango emita la factura ${factura.numero}, cargale el número fiscal.`,
        ir('factura', factura),
      )
    }
    return paso(
      `Cuando el cliente pague, marcá la factura ${factura.numero} como cobrada.`,
      ir('factura', factura),
    )
  }

  // 2. Una nota de entrega a medio camino va antes que facturar.
  if (vivo(entrega)) {
    if (entrega.estado === 'draft') {
      return paso(
        `Confirmá y despachá la nota de entrega ${entrega.numero}: recién ahí sale el stock.`,
        ir('entrega', entrega),
      )
    }
    if (actual === 'pedido' && opciones.estadoEntrega === 'partially_delivered') {
      return paso('Falta entregar parte del pedido: generá otra nota de entrega con lo que queda.')
    }
    const destinoFactura = pedido ? ir('pedido', pedido) : null
    if (entrega.estado === 'shipped') {
      return paso(
        `Cuando el cliente reciba la mercadería, marcá ${entrega.numero} como entregada. Ya se puede facturar.`,
        ir('entrega', entrega),
      )
    }
    return paso('Facturá el pedido.', actual === 'entrega' ? null : destinoFactura)
  }

  // 3. El pedido.
  if (vivo(pedido)) {
    if (pedido.estado === 'draft') {
      return paso(
        `Confirmá el pedido ${pedido.numero}: recién ahí se puede entregar y facturar.`,
        ir('pedido', pedido),
      )
    }
    return paso(
      'Cuando tengas la mercadería, generá la nota de entrega: dice qué se lleva el cliente y descuenta el stock.',
      ir('pedido', pedido),
    )
  }

  // 4. Sólo la cotización.
  if (vivo(cotizacion)) {
    if (cotizacion.estado === 'draft') {
      return paso(
        'Terminá la cotización y mandásela al cliente. Cuando la acepte, generá el pedido.',
      )
    }
    if (cotizacion.estado === 'expired') {
      return paso(
        'La cotización venció. Si el cliente igual la acepta, generá el pedido; si no, marcala perdida.',
      )
    }
    return paso('Cuando el cliente acepte la cotización, generá el pedido.')
  }

  return null
}
