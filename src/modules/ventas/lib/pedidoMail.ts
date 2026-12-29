import type { UltimoPrecio } from '@/modules/clientes/types'
import type { PedidoMail } from '@/modules/emails/services/pedidos'
import { precioSugerido, type ProductoParaLinea } from '../services/productosParaLinea'
import { precioParaLineaNueva } from './ultimoPrecio'

const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios.replace('N', String(n)))

/** Los renglones que leyó la IA como líneas de cotización, y qué hay que mirar. */
export function lineasDelPedido(
  pedido: PedidoMail,
  productos: readonly ProductoParaLinea[],
  historicos: ReadonlyMap<string, UltimoPrecio>,
  moneda: string | null,
) {
  const porId = new Map(productos.map((p) => [p.id, p]))
  let sinProducto = 0
  let sinPrecio = 0
  let sinCantidad = 0
  const lineas = pedido.renglones.map((r) => {
    const p = r.productId ? porId.get(r.productId) : undefined
    const { precio } = p
      ? precioParaLineaNueva(historicos.get(p.id), moneda ? precioSugerido(p, moneda) : null)
      : { precio: 0 }
    if (!p) sinProducto += 1
    else if (precio === 0) sinPrecio += 1
    if (r.sinCantidad) sinCantidad += 1
    return {
      tipoLinea: 'item' as const,
      productId: p?.id ?? null,
      sku: p?.sku ?? r.codigo ?? '',
      nombre: p?.nombre ?? r.descripcion,
      descripcion: null,
      cantidad: r.cantidad,
      precioUnitario: precio,
      descuentoPct: 0,
      tratamientoImpuesto: 'vat_21' as const,
      tasaImpuesto: 21,
    }
  })
  return {
    lineas,
    paraRevisar: sinProducto + sinPrecio + sinCantidad > 0 || lineas.length === 0 || pedido.avisos.length > 0,
    avisos: [
      lineas.length === 0 ? 'El mail no dice qué productos.' : null,
      sinProducto > 0 ? plural(sinProducto, 'Un producto no se reconoció: quedó como línea libre en 0.', 'N productos no se reconocieron: quedaron como líneas libres en 0.') : null,
      sinPrecio > 0 ? plural(sinPrecio, 'Un producto no tiene precio: quedó en 0.', 'N productos no tienen precio: quedaron en 0.') : null,
      sinCantidad > 0 ? plural(sinCantidad, 'Un producto vino sin cantidad: quedó en 1.', 'N productos vinieron sin cantidad: quedaron en 1.') : null,
      ...pedido.avisos,
      'Compará con el mail antes de crearla.',
    ].filter((x): x is string => x !== null),
    notas: ['Pedido por mail', pedido.referencia ? `Referencia del cliente: ${pedido.referencia}` : null, pedido.resumen].filter(Boolean).join('\n'),
  }
}
