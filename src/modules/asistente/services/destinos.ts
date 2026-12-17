import { supabase } from '@/services/supabase/client'
import type { Destino, TipoDocumento } from './asistente'

/**
 * Adónde va la pantalla cuando el Asistente abre o crea algo (2026-12-17).
 *
 * El servidor dice QUÉ es —el producto SP.PH2, la cotización COTI02870—; acá
 * se traduce a una ruta del ERP. Casi todas las herramientas devuelven el
 * NÚMERO del documento y no su id, así que el id se busca por número dentro
 * de la empresa activa, con la sesión de quien pregunta (RLS de siempre).
 */
const DOCUMENTOS: Record<TipoDocumento, { tabla: string; ruta: string }> = {
  cotizacion: { tabla: 'sales_quotes', ruta: '/ventas/cotizaciones' },
  pedido: { tabla: 'sales_orders', ruta: '/ventas/pedidos' },
  remito: { tabla: 'deliveries', ruta: '/ventas/entregas' },
  factura: { tabla: 'sales_invoices', ruta: '/ventas/facturas' },
  pedido_compra: { tabla: 'purchase_orders', ruta: '/compras/pedidos' },
  recepcion: { tabla: 'goods_receipts', ruta: '/compras/recepciones' },
  factura_proveedor: { tabla: 'supplier_invoices', ruta: '/compras/facturas' },
}

/** La ruta cuando no hace falta buscar nada: un producto, o un documento con id. */
export function rutaDirecta(d: Destino): string | null {
  if (d.tipo === 'producto') return `/catalogo/${encodeURIComponent(d.sku)}`
  return d.id ? `${DOCUMENTOS[d.doc].ruta}/${d.id}` : null
}

/** La ruta del destino, buscando el id por número si hace falta. `null` si no aparece. */
export async function rutaDe(d: Destino, companyId: string): Promise<string | null> {
  const directa = rutaDirecta(d)
  if (directa !== null || d.tipo !== 'documento') return directa
  const { tabla, ruta } = DOCUMENTOS[d.doc]
  // `tabla` sale de la lista de arriba, nunca de lo que mandó el servidor.
  const { data, error } = await supabase
    .from(tabla as 'sales_quotes')
    .select('id')
    .eq('company_id', companyId)
    .eq('number', d.numero)
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  return `${ruta}/${data.id}`
}
