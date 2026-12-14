import type { CadenaCompra } from '../services/cadena'

export type TipoPasoSiguiente =
  'confirmar' | 'confirmar_recepcion' | 'registrar' | 'facturar' | 'recibir' | 'listo' | 'cancelado'

export interface PasoSiguiente {
  tipo: TipoPasoSiguiente
  /** La frase que se le muestra a la persona. */
  texto: string
  /** Adónde lleva el botón, si el paso se hace en otra pantalla. */
  destino: string | null
  /** El rótulo del botón. */
  boton: string | null
}

/**
 * Qué toca hacer ahora con la compra (2026-12-14).
 *
 * Mira la compra entera —no sólo el documento abierto— y devuelve UN paso, el
 * más urgente: lo que está a medias (un borrador sin confirmar) va antes que
 * lo que falta empezar. Es la misma respuesta en el pedido, en la nota de
 * entrega y en la factura, así que la persona siempre ve qué sigue.
 */
export function pasoSiguiente(c: CadenaCompra): PasoSiguiente {
  const p = c.pedido
  if (p?.estado === 'cancelled') {
    return { tipo: 'cancelado', texto: 'El pedido está cancelado.', destino: null, boton: null }
  }
  if (p?.estado === 'draft') {
    return {
      tipo: 'confirmar',
      texto: 'Confirmá el pedido cuando se lo mandes al proveedor.',
      destino: `/compras/pedidos/${p.id}`,
      boton: 'Confirmar pedido',
    }
  }

  const recepcionBorrador = c.recepciones.find((r) => r.estado === 'draft')
  if (recepcionBorrador) {
    return {
      tipo: 'confirmar_recepcion',
      texto: `Confirmá la nota de entrega ${recepcionBorrador.numero}: recién ahí entra el stock.`,
      destino: `/compras/recepciones/${recepcionBorrador.id}`,
      boton: `Confirmar ${recepcionBorrador.numero}`,
    }
  }

  const facturaBorrador = c.facturas.find((f) => f.estado === 'draft')
  if (facturaBorrador) {
    return {
      tipo: 'registrar',
      texto: `Registrá la factura ${facturaBorrador.numero} cuando la tengas controlada.`,
      destino: `/compras/facturas/${facturaBorrador.id}`,
      boton: `Registrar ${facturaBorrador.numero}`,
    }
  }

  if (c.porFacturar > 0) {
    const confirmadas = c.recepciones.filter((r) => r.estado === 'confirmed').map((r) => r.id)
    const proveedor = p ? `proveedor=${p.proveedorId}&` : ''
    return {
      tipo: 'facturar',
      texto: 'Hay mercadería recibida sin facturar.',
      destino: `/compras/facturas/nueva?${proveedor}recepciones=${confirmadas.join(',')}`,
      boton: 'Facturar lo recibido',
    }
  }

  if (p && p.recepcion !== 'received') {
    return {
      tipo: 'recibir',
      texto:
        p.recepcion === 'partially_received'
          ? 'Falta recibir parte del pedido.'
          : 'Cuando llegue la mercadería, cargá la nota de entrega.',
      destino: `/compras/recepciones/nueva?pedido=${p.id}`,
      boton: 'Recibir mercadería',
    }
  }

  return {
    tipo: 'listo',
    texto: 'Compra completa: recibida y facturada.',
    destino: null,
    boton: null,
  }
}
