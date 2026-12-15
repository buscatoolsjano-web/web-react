import { supabase } from '@/services/supabase/client'
import type { EstadoEmpresa } from '../lib/primerosPasos'

/**
 * Qué tiene cargado la empresa, para los primeros pasos (2026-12-15).
 *
 * Seis preguntas de «¿hay al menos uno?» en paralelo, no seis conteos: con
 * `limit(1)` la base corta en la primera fila, y en una empresa con 28.000
 * productos contar sería pagar por un número que no se usa. Van todas juntas y
 * no en cadena, que es lo que cuesta caro desde acá (~220 ms por viaje).
 *
 * Todas acotadas por `company_id`: un usuario de varias empresas ve filas de
 * todas por RLS, y la empresa nueva no tiene que tacharse con lo de otra.
 */
async function hay(tabla: 'products' | 'customers' | 'sales_quotes' | 'suppliers', companyId: string) {
  const { data, error } = await supabase.from(tabla).select('id').eq('company_id', companyId).limit(1)
  if (error) throw error
  return (data ?? []).length > 0
}

export async function estadoDeLaEmpresa(
  companyId: string,
  opciones: { catalogoAjeno: boolean },
): Promise<EstadoEmpresa> {
  const [empresa, productos, clientes, cotizaciones, proveedores, equipo] = await Promise.all([
    supabase.from('companies').select('tax_id, address, logo_path').eq('id', companyId).maybeSingle(),
    // Una empresa que ve el catálogo de su proveedor ya tiene productos,
    // aunque ninguno sea suyo.
    opciones.catalogoAjeno ? Promise.resolve(true) : hay('products', companyId),
    hay('customers', companyId),
    hay('sales_quotes', companyId),
    hay('suppliers', companyId),
    supabase.from('company_memberships').select('id').eq('company_id', companyId).limit(2),
  ])
  if (empresa.error) throw empresa.error
  if (equipo.error) throw equipo.error
  const e = empresa.data
  return {
    datosCompletos: Boolean(e?.tax_id?.trim() && e.address?.trim() && e.logo_path),
    hayProductos: productos,
    hayClientes: clientes,
    hayCotizaciones: cotizaciones,
    hayProveedores: proveedores,
    hayEquipo: (equipo.data ?? []).length > 1,
  }
}
