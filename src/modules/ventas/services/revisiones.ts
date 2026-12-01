import { supabase } from '@/services/supabase/client'
import type { LineaComparable } from '../lib/revisiones'

/**
 * Revisiones de cotización (2026-12-01): las versiones anteriores, congeladas
 * por «Nueva revisión» (`nueva_revision_cotizacion`), y de sólo lectura.
 */

export interface RevisionCotizacion {
  revision: number
  fecha: string
  total: number | null
  moneda: string | null
  lineas: (LineaComparable & { descripcion: string | null; plazo: string | null })[]
}

type FilaLinea = {
  product_id: string | null
  sku_snapshot: string | null
  name_snapshot: string | null
  description_snapshot: string | null
  quantity: number | string | null
  unit_price: number | string | null
  discount_pct: number | string | null
  is_alternative?: boolean | null
  line_type?: string | null
  delivery_time?: string | null
}

const n = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v))

export async function listarRevisiones(quoteId: string): Promise<RevisionCotizacion[]> {
  const { data, error } = await supabase
    .from('sales_quote_revisions')
    .select('revision, created_at, total, currency_code, lineas')
    .eq('quote_id', quoteId)
    .order('revision', { ascending: false })
  if (error) throw new Error(`No se pudieron leer las revisiones: ${error.message}`)
  return (data ?? []).map((r) => ({
    revision: r.revision,
    fecha: r.created_at,
    total: n(r.total),
    moneda: r.currency_code,
    lineas: ((r.lineas ?? []) as unknown as FilaLinea[]).map((l) => ({
      productId: l.product_id,
      sku: l.sku_snapshot,
      nombre: l.name_snapshot,
      descripcion: l.description_snapshot,
      cantidad: n(l.quantity) ?? 0,
      precioUnitario: n(l.unit_price),
      descuentoPct: n(l.discount_pct),
      alternativa: l.is_alternative ?? false,
      tipoLinea: l.line_type ?? 'item',
      plazo: l.delivery_time ?? null,
    })),
  }))
}

const MENSAJES: Record<string, string> = {
  CONFLICTO_DE_EDICION: 'Alguien cambió la cotización recién. Recargá y volvé a intentar.',
  YA_TIENE_PEDIDO: 'La cotización ya tiene pedido: no se puede revisar.',
  SIN_PERMISO: 'Tu rol no puede revisar cotizaciones.',
}

/** Congela la versión actual y pasa a la siguiente. Devuelve el nuevo testigo de edición. */
export async function nuevaRevision(quoteId: string, esperado: string | null): Promise<{ revision: number; actualizadoEn: string }> {
  const { data, error } = await supabase.rpc('nueva_revision_cotizacion', { p_quote: quoteId, p_esperado: esperado })
  if (error) {
    const codigo = Object.keys(MENSAJES).find((k) => error.message.includes(k))
    throw new Error(codigo ? MENSAJES[codigo] : 'No se pudo crear la revisión.')
  }
  const r = data as { revision: number; updated_at: string }
  return { revision: r.revision, actualizadoEn: r.updated_at }
}
