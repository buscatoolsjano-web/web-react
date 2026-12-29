import { supabase } from '@/services/supabase/client'

/**
 * Los pedidos de cotización que Claude encontró en los mails (2026-12-28).
 *
 * Son PROPUESTAS: qué piden, cuántos y qué se reconoció en el catálogo. No hay
 * cotización ni precio hasta que alguien la abre, la revisa y la crea. La base
 * muestra sólo los de las casillas que uno puede ver.
 */

export type EstadoPedidoMail = 'leyendo' | 'listo' | 'no_es_pedido' | 'error' | 'cotizado' | 'descartado'

export interface RenglonPedido {
  codigo: string | null
  descripcion: string
  cantidad: number
  /** El mail no dice cuántos: se puso 1. */
  sinCantidad: boolean
  productId: string | null
  sku: string | null
  nombre: string | null
  /** Los parecidos, cuando no hay uno seguro. */
  opciones: { sku: string; nombre: string }[]
}

export interface PedidoMail {
  id: string
  hiloId: string | null
  estado: EstadoPedidoMail
  resumen: string | null
  referencia: string | null
  renglones: RenglonPedido[]
  avisos: string[]
  cotizacionId: string | null
  error: string | null
}

const COLUMNAS = 'id, hilo_id, estado, resumen, referencia, lineas, avisos, quote_id, error' as const

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)

export function leerRenglones(crudo: unknown): RenglonPedido[] {
  if (!Array.isArray(crudo)) return []
  return crudo.flatMap((f: unknown) => {
    if (typeof f !== 'object' || f === null) return []
    const r = f as Record<string, unknown>
    const cantidad = Number(r['cantidad'])
    const opciones = Array.isArray(r['opciones']) ? (r['opciones'] as unknown[]) : []
    return [
      {
        codigo: texto(r['codigo']),
        descripcion: texto(r['descripcion']) ?? '',
        cantidad: Number.isFinite(cantidad) && cantidad > 0 ? cantidad : 1,
        sinCantidad: r['sin_cantidad'] === true,
        productId: texto(r['product_id']),
        sku: texto(r['sku']),
        nombre: texto(r['nombre']),
        opciones: opciones.flatMap((o) => {
          const x = (typeof o === 'object' && o !== null ? o : {}) as Record<string, unknown>
          const sku = texto(x['sku'])
          return sku ? [{ sku, nombre: texto(x['nombre']) ?? '' }] : []
        }),
      },
    ]
  })
}

interface Fila {
  id: string
  hilo_id: string | null
  estado: string
  resumen: string | null
  referencia: string | null
  lineas: unknown
  avisos: string[]
  quote_id: string | null
  error: string | null
}

const aPedido = (f: Fila): PedidoMail => ({
  id: f.id,
  hiloId: f.hilo_id,
  estado: f.estado as EstadoPedidoMail,
  resumen: f.resumen,
  referencia: f.referencia,
  renglones: leerRenglones(f.lineas),
  avisos: f.avisos,
  cotizacionId: f.quote_id,
  error: f.error,
})

/** Los que esperan que alguien los revise, los más nuevos primero. */
export async function pedidosPorRevisar(companyId: string): Promise<PedidoMail[]> {
  const { data, error } = await supabase
    .from('email_pedidos')
    .select(COLUMNAS)
    .eq('company_id', companyId)
    .eq('estado', 'listo')
    .order('mensaje_at', { ascending: false })
    .limit(20)
  if (error) throw new Error(`No se pudieron leer los pedidos: ${error.message}`)
  return data.map(aPedido)
}

export async function pedidoDelHilo(accountId: string, gmailThreadId: string): Promise<PedidoMail | null> {
  const { data, error } = await supabase
    .from('email_pedidos')
    .select(COLUMNAS)
    .eq('account_id', accountId)
    .eq('gmail_thread_id', gmailThreadId)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer el pedido: ${error.message}`)
  return data ? aPedido(data) : null
}

export async function obtenerPedidoMail(id: string): Promise<PedidoMail | null> {
  const { data, error } = await supabase.from('email_pedidos').select(COLUMNAS).eq('id', id).maybeSingle()
  if (error) throw new Error(`No se pudo leer el pedido: ${error.message}`)
  return data ? aPedido(data) : null
}

/** Mails de la casilla propia sin leer por la IA. `null`: no tiene casilla propia. */
export async function mailsPorLeer(companyId: string): Promise<number | null> {
  const { data, error } = await supabase.rpc('email_pedidos_pendientes', { p_company: companyId })
  if (error) throw new Error(error.message)
  return data
}

export interface LecturaMail {
  leido: boolean
  motivo?: string
  estado?: string
}

/** Lee un mail: el que se pide, o el próximo pendiente. Tarda entre 5 y 40 s. */
export async function leerMail(companyId: string, hiloId?: string): Promise<LecturaMail> {
  const r = await supabase.functions.invoke<LecturaMail>('mail-cotizacion', {
    body: { companyId, ...(hiloId ? { hiloId } : {}) },
  })
  if (r.error || !r.data) throw new Error('No se pudo leer el mail. Probá de nuevo en un rato.')
  return r.data
}

export async function decidirPedido(
  id: string,
  accion: 'descartar' | 'recuperar' | 'cotizado',
  cotizacionId?: string,
): Promise<void> {
  const { error } = await supabase.rpc('email_pedido_decidir', {
    p_id: id,
    p_accion: accion,
    ...(cotizacionId ? { p_quote: cotizacionId } : {}),
  })
  if (error) throw new Error('No se pudo guardar. Probá de nuevo.')
}
