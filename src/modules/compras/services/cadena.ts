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
