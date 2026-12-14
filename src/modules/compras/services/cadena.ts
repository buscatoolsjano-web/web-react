import { supabase } from '@/services/supabase/client'

/** Un documento de la compra, como lo devuelve `cadena_de_compra`. */
export interface EslabonCompra {
  id: string
  numero: string
  estado: string
}

/**
 * La compra a la que pertenece un documento: el pedido, sus notas de entrega
 * y sus facturas (RPC `cadena_de_compra`, 2026-12-14).
 */
export interface CadenaCompra {
  pedido: (EslabonCompra & { recepcion: string; proveedorId: string }) | null
  recepciones: EslabonCompra[]
  facturas: EslabonCompra[]
  /** Unidades recibidas (en notas confirmadas) que no están en ninguna factura viva. */
  porFacturar: number
}

export type TipoDocumentoCompra = 'pedido' | 'recepcion' | 'factura'

export async function cadenaDeCompra(tipo: TipoDocumentoCompra, id: string): Promise<CadenaCompra> {
  const { data, error } = await supabase.rpc('cadena_de_compra', { p_tipo: tipo, p_id: id })
  if (error) throw new Error(`No se pudo leer la cadena de la compra: ${error.message}`)
  const c = (data ?? {}) as Partial<CadenaCompra>
  return {
    pedido: c.pedido ?? null,
    recepciones: c.recepciones ?? [],
    facturas: c.facturas ?? [],
    porFacturar: Number(c.porFacturar ?? 0),
  }
}

/** Lo que `deshacer_compra` hace (o haría) con cada documento. */
export type AccionDeshacer =
  'descartar' | 'anular' | 'anular_y_borrar' | 'borrar' | 'cancelar' | 'nada'

export interface PasoDeshacer {
  tipo: TipoDocumentoCompra
  id: string
  numero: string
  estado: string
  accion: AccionDeshacer
}

export interface PlanDeshacer {
  simulado: boolean
  /** Si no es null, no se puede deshacer desde el pedido, y dice por qué. */
  bloqueo: string | null
  pasos: PasoDeshacer[]
}

/**
 * Deshace todo lo que salió de un pedido: facturas, notas de entrega y el
 * pedido. Con `simular` sólo devuelve el plan. Con `borrar`, además de anular,
 * borra (con el motivo en Configuración → Borrados).
 */
export async function deshacerCompra(
  pedidoId: string,
  opciones: { motivo: string; borrar: boolean; simular: boolean },
): Promise<PlanDeshacer> {
  const { data, error } = await supabase.rpc('deshacer_compra', {
    p_pedido: pedidoId,
    p_motivo: opciones.motivo,
    p_borrar: opciones.borrar,
    p_simular: opciones.simular,
  })
  if (error) throw new Error(error.message)
  const p = (data ?? {}) as Partial<PlanDeshacer>
  return {
    simulado: p.simulado ?? opciones.simular,
    bloqueo: p.bloqueo ?? null,
    pasos: p.pasos ?? [],
  }
}

// ── Menos clics (etapa 3, 2026-12-14) ──────────────────────────────────────

export interface ResultadoFacturarPedido {
  facturaId: string
  numero: string
  /** Ya había un borrador de este pedido: se devuelve ése en vez de hacer otro. */
  yaHabia: boolean
}

interface FacturaCruda {
  factura_id: string
  numero: string
  ya_habia?: boolean
}

const aFactura = (f: FacturaCruda): ResultadoFacturarPedido => ({
  facturaId: f.factura_id,
  numero: f.numero,
  yaHabia: f.ya_habia ?? false,
})

/** Arma la factura en borrador con todo lo recibido y sin facturar del pedido. */
export async function facturarPedido(pedidoId: string): Promise<ResultadoFacturarPedido> {
  const { data, error } = await supabase.rpc('facturar_pedido', { p_pedido: pedidoId })
  if (error) throw new Error(error.message)
  return aFactura(data as unknown as FacturaCruda)
}

export interface OpcionesRecibirTodo {
  depositoId: string | null
  fecha: string
  documentoProveedor: string
  /** Además arma la factura en borrador: la compra directa. */
  facturar: boolean
}

export interface ResultadoRecibirTodo {
  recepcionId: string
  numero: string
  factura: ResultadoFacturarPedido | null
}

/**
 * Recibe todo lo pendiente del pedido en una nota de entrega y la confirma
 * (el stock entra). Un pedido en borrador se confirma antes.
 */
export async function recibirTodo(
  pedidoId: string,
  o: OpcionesRecibirTodo,
): Promise<ResultadoRecibirTodo> {
  const { data, error } = await supabase.rpc('recibir_todo', {
    p_pedido: pedidoId,
    p_deposito: o.depositoId,
    p_fecha: o.fecha || null,
    p_documento: o.documentoProveedor.trim() || null,
    p_facturar: o.facturar,
  })
  if (error) throw new Error(error.message)
  const r = data as unknown as {
    recepcion_id: string
    numero: string
    factura: FacturaCruda | null
  }
  return {
    recepcionId: r.recepcion_id,
    numero: r.numero,
    factura: r.factura ? aFactura(r.factura) : null,
  }
}

// ── Volver a borrador (etapa 4) ────────────────────────────────────────────

/**
 * Un pedido confirmado vuelve a borrador si todavía no salió nada de él (sin
 * notas de entrega ni facturas vivas). Lo decide el trigger.
 */
export async function pedidoABorrador(companyId: string, id: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('purchase_orders')
    .update({ status: 'draft' })
    .eq('company_id', companyId)
    .eq('id', id)
    .eq('status', 'confirmed')
    .select('id')
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}

/** Una factura registrada vuelve a borrador: deja de contar como facturada. */
export async function facturaABorrador(companyId: string, id: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('supplier_invoices')
    .update({ status: 'draft' })
    .eq('company_id', companyId)
    .eq('id', id)
    .eq('status', 'registered')
    .select('id')
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}
