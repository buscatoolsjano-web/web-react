import { supabase } from '@/services/supabase/client'

/**
 * Catálogo compartido con distribuidores (2026-11-27).
 *
 * El distribuidor es una empresa propia y NO lee la tabla de productos del
 * proveedor: todo pasa por `catalogo_compartido_*`, que devuelven sólo campos
 * seguros (nada de costos, otras listas ni stock). La página, los filtros, los
 * rubros y las características van por los servicios de siempre (ver
 * features/empresa/catalogoCompartido.ts); acá queda la ficha y lo del dueño:
 * compartir, el panel, los límites y la suspensión.
 */

export interface FichaCompartida {
  id: string
  sku: string
  nombre: string
  modelo: string | null
  descripcion: string | null
  descripcionLarga: string | null
  marca: { id: string; nombre: string } | null
  categoria: { id: string; nombre: string } | null
  imagenes: string[]
  atributos: { etiqueta: string; valor: string; unidad: string | null }[]
  /** Su costo: lo que le paga al proveedor. */
  precio: number | null
  /** El PVP del proveedor: el precio de venta sugerido. */
  pvp: number | null
  moneda: string | null
  proveedor: string
}

export async function fichaCompartida(companyId: string, productId: string): Promise<FichaCompartida | null> {
  const { data, error } = await supabase.rpc('catalogo_compartido_producto', { p_company: companyId, p_product: productId })
  if (error) throw new Error(`No se pudo leer el producto: ${error.message}`)
  return (data as FichaCompartida | null) ?? null
}

// ── Lo del dueño: compartir el catálogo (sólo administradores generales) ──────

export interface Compartido {
  id: string
  distribuidorId: string
  distribuidorNombre: string | null
  listaPrecioId: string | null
  descuentoPct: number
  marcas: string[] | null
  categorias: string[] | null
  activo: boolean
}

export async function listarCompartidosDe(ownerId: string): Promise<Compartido[]> {
  const { data, error } = await supabase
    .from('catalog_shares')
    .select('id, distributor_company_id, price_list_id, descuento_pct, brand_ids, category_ids, is_active')
    .eq('owner_company_id', ownerId)
    .order('created_at')
  if (error) throw new Error(`No se pudieron leer los catálogos compartidos: ${error.message}`)
  return (data ?? []).map((r) => ({
    id: r.id,
    distribuidorId: r.distributor_company_id,
    distribuidorNombre: null,
    listaPrecioId: r.price_list_id,
    descuentoPct: Number(r.descuento_pct),
    marcas: r.brand_ids,
    categorias: r.category_ids,
    activo: r.is_active,
  }))
}

export interface CambioCompartido {
  ownerId: string
  distribuidorId: string
  descuentoPct: number
  listaPrecioId: string | null
  marcas: string[] | null
  categorias: string[] | null
  activo: boolean
}

const MENSAJES: Record<string, string> = {
  sin_permiso: 'Sólo un administrador general puede compartir el catálogo.',
  empresas_invalidas: 'Elegí un distribuidor distinto de esta empresa.',
  descuento_invalido: 'El descuento tiene que estar entre 0 y 99,99 %.',
  lista_invalida: 'Esa lista de precios no es de esta empresa.',
}

export async function guardarCompartido(c: CambioCompartido): Promise<void> {
  const { error } = await supabase.rpc('config_compartir_catalogo', {
    p_owner: c.ownerId,
    p_distribuidor: c.distribuidorId,
    p_descuento: c.descuentoPct,
    p_price_list: c.listaPrecioId,
    p_marcas: c.marcas,
    p_categorias: c.categorias,
    p_activo: c.activo,
  })
  if (error) {
    const codigo = Object.keys(MENSAJES).find((k) => error.message.includes(k))
    throw new Error(codigo ? MENSAJES[codigo] : 'No se pudo guardar el catálogo compartido.')
  }
}

// ── El panel de distribuidores (Fase 5, sólo administradores generales) ──────

export interface FilaPanelDistribuidor {
  id: string
  nombre: string
  moneda: string
  modulos: string[] | null
  limiteUsuarios: number | null
  limiteCotizacionesMes: number | null
  compartido: { activo: boolean; descuento: number } | null
  usuariosActivos: number
  usuariosSuspendidos: number
  cotizacionesMes: number
  cotizaciones: number
  aceptadas: number
  pedidos: number
  pedidosPendientes: number
  montoPedidos: number
  ultimaActividad: string | null
}

export async function panelDistribuidores(ownerId: string): Promise<FilaPanelDistribuidor[]> {
  const { data, error } = await supabase.rpc('config_panel_distribuidores', { p_owner: ownerId })
  if (error) throw new Error(`No se pudo leer el panel de distribuidores: ${error.message}`)
  return ((data ?? []) as unknown as FilaPanelDistribuidor[]).map((f) => ({
    ...f,
    montoPedidos: Number(f.montoPedidos),
    compartido: f.compartido ? { activo: f.compartido.activo, descuento: Number(f.compartido.descuento) } : null,
  }))
}

export async function guardarLimites(companyId: string, usuarios: number | null, cotizacionesMes: number | null): Promise<void> {
  const { error } = await supabase.rpc('config_limites_empresa', {
    p_company: companyId,
    p_usuarios: usuarios,
    p_cotizaciones_mes: cotizacionesMes,
  })
  if (error) {
    throw new Error(
      error.message.includes('limite_invalido')
        ? 'Los límites tienen que ser 1 o más (o vacío para no limitar).'
        : 'No se pudieron guardar los límites.',
    )
  }
}

/** Suspende (o reactiva) a todos sus usuarios; devuelve cuántos cambió. */
export async function suspenderDistribuidor(companyId: string, suspender: boolean): Promise<number> {
  const { data, error } = await supabase.rpc('config_suspender_empresa', { p_company: companyId, p_suspender: suspender })
  if (error) throw new Error(suspender ? 'No se pudo suspender el acceso.' : 'No se pudo reactivar el acceso.')
  return Number(data ?? 0)
}
