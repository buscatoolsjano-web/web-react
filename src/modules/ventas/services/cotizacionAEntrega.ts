import { supabase } from '@/services/supabase/client'
import { FalloDeGuardado } from './cotizaciones'
import { MOTIVOS_REMITO } from './entregas'
import { MOTIVOS_PEDIDO } from './pedidos'

export interface PedidoYEntregaCreados {
  pedidoId: string
  pedido: string
  entregaId: string
  entrega: string
}

export interface OpcionesPedidoYEntrega {
  /** Sin serie, el servidor usa la de por defecto. */
  seriePedido: string | null
  serieEntrega: string | null
  fecha: string
}

/** Los dos juegos de motivos; si un código está en los dos, vale el del pedido. */
const MOTIVOS: Record<string, string> = {
  ...MOTIVOS_REMITO,
  ...MOTIVOS_PEDIDO,
  CONFLICTO_DE_EDICION:
    'Otra persona cambió la cotización mientras la mirabas. Recargá la página y volvé a intentar.',
  SIN_SERIE: 'Falta configurar la serie de numeración de pedidos o de notas de entrega.',
  external_numbering_authority:
    'La numeración de pedidos o de notas de entrega todavía la administra STEL: no se puede emitir desde el ERP.',
}

/**
 * De la cotización a la nota de entrega, en UNA transacción del servidor.
 *
 * Genera el pedido, lo confirma y crea la nota de entrega con todo lo pedido.
 * Es todo o nada: si la nota de entrega falla, tampoco queda el pedido. La
 * nota nace en borrador, así que no mueve stock hasta que se despacha.
 */
export async function cotizacionAEntrega(
  quoteId: string,
  esperado: string | null,
  { seriePedido, serieEntrega, fecha }: OpcionesPedidoYEntrega,
): Promise<PedidoYEntregaCreados> {
  const { data, error } = await supabase.rpc('cotizacion_a_entrega', {
    p_quote: quoteId,
    p_fecha: fecha,
    ...(esperado !== null && { p_esperado: esperado }),
    ...(seriePedido && { p_serie_pedido: seriePedido }),
    ...(serieEntrega && { p_serie_entrega: serieEntrega }),
  })
  if (error) {
    const codigo = Object.keys(MOTIVOS).find((c) => error.message.includes(c))
    throw new FalloDeGuardado(
      codigo ?? 'error_interno',
      codigo ? MOTIVOS[codigo]! : 'No se pudieron generar el pedido y la nota de entrega. No se creó ninguno de los dos.',
    )
  }

  const r = data as unknown as {
    pedido_id: string
    pedido: string
    entrega_id: string
    entrega: string
  }
  return { pedidoId: r.pedido_id, pedido: r.pedido, entregaId: r.entrega_id, entrega: r.entrega }
}
