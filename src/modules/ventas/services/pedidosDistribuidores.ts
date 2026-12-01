import { supabase } from '@/services/supabase/client'

/**
 * Los pedidos que nos hicieron los distribuidores y todavía están en borrador
 * (2026-12-01): «avisame cuando un distribuidor me pide algo».
 *
 * Se derivan, no se copian (como el resto de la campana): un pedido que se
 * confirma o se cancela deja de estar acá solo. El nombre del distribuidor sale
 * del título del pedido («Pedido de …»), que lo pone la base al crearlo: así no
 * hace falta leer la empresa del distribuidor, que un empleado no ve.
 */
export interface PedidoDeDistribuidor {
  pedidoId: string
  numero: string
  distribuidor: string
  total: number | null
  moneda: string | null
  cuando: string
}

export async function pedidosDeDistribuidoresPendientes(companyId: string): Promise<PedidoDeDistribuidor[]> {
  const { data, error } = await supabase
    .from('pedidos_distribuidor')
    .select('created_at, sales_orders ( id, number, title, total, currency_code, commercial_status )')
    .eq('owner_company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(`No se pudieron leer los pedidos de distribuidores: ${error.message}`)

  return (data ?? []).flatMap((f): PedidoDeDistribuidor[] => {
    const o = f.sales_orders
    if (!o || o.commercial_status !== 'draft') return []
    return [
      {
        pedidoId: o.id,
        numero: o.number,
        distribuidor: (o.title ?? '').replace(/^Pedido de\s+/i, '') || 'Distribuidor',
        total: o.total === null ? null : Number(o.total),
        moneda: o.currency_code,
        cuando: f.created_at,
      },
    ]
  })
}
