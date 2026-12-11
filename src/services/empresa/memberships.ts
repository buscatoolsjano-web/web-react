import { registrarEmpresas } from '@/features/empresa/catalogoCompartido'
import { supabase } from '@/services/supabase/client'

/** Roles conocidos. Los internos ven costos y stock; los externos no. */
export const ROLES_INTERNOS = ['admin', 'employee', 'salesperson', 'technician'] as const
export const ROLES_EXTERNOS = ['customer', 'distributor'] as const

export type RolInterno = (typeof ROLES_INTERNOS)[number]
export type RolExterno = (typeof ROLES_EXTERNOS)[number]
export type Rol = RolInterno | RolExterno

export function esRolInterno(rol: string): boolean {
  return (ROLES_INTERNOS as readonly string[]).includes(rol)
}

/**
 * Una lista de precios de la empresa, tal como llega con la membresía.
 *
 * Viaja acá y no en una consulta aparte por una razón medida: era un viaje
 * entero en el medio de la cadena del catálogo. `search_products` no puede
 * salir hasta saber qué lista aplicar —si sale sin eso, el embed devuelve
 * todas las listas visibles y `product_prices[0]` toma una cualquiera, o sea
 * que un interno ve por un rato un precio que no es el de su lista—, y
 * `price_lists` no podía salir hasta saber la empresa. Tres viajes en fila
 * donde alcanzan dos.
 *
 * Medido: la consulta de listas tardaba ~119 ms y retrasaba todo lo que venía
 * detrás. Pedirlas acá, embebidas en la consulta de empresas que ya se hace
 * en cada carga, cuesta tres filas más y cero viajes.
 *
 * RLS sigue gobernando: el embed aplica las mismas políticas que la consulta
 * suelta, así que un customer recibe una sola lista y un interno las tres.
 */
export interface ListaDePreciosDeEmpresa {
  id: string
  nombre: string
  moneda: string
  esPorDefecto: boolean
}

export interface Membresia {
  companyId: string
  companyName: string
  companySlug: string
  /** El logo de la empresa, en el bucket privado `empresa-logos`. Para el header. */
  companyLogoPath: string | null
  rol: string
  esInterno: boolean
  /** `true` si esta empresa tiene catálogo público (hoy sólo Buscatools). Decide
      si se ve la sección Web, que administra ese sitio. */
  catalogoPublico: boolean
  /** Módulos habilitados además de lo básico; `null`/ausente = todos. Ver features/empresa/modulos.ts. */
  modulos?: string[] | null
  /**
   * `true` si esta empresa no tiene catálogo propio y ve el de su proveedor
   * (`catalog_shares` activo). Los distribuidores, y desde 2026-12-11 también
   * empresas completas como Torquear y GAS, que no copian el de Buscatools
   * porque no entra en la base. Ver features/empresa/catalogoCompartido.ts.
   */
  catalogoCompartido?: boolean
  /** Sólo para roles externos: el cliente al que representa. */
  customerId: string | null
  /** Las listas de precios visibles de ESTA empresa. Ver el tipo de arriba. */
  listasDePrecios: ListaDePreciosDeEmpresa[]
}

/**
 * Membresías del usuario autenticado.
 *
 * EL FILTRO POR `user_id` ES OBLIGATORIO. La política de RLS es
 *
 *     (user_id = auth.uid()) OR app.is_admin(company_id)
 *
 * o sea que un admin ve TODAS las membresías de su empresa — algo correcto
 * y necesario para poder administrar usuarios, pero que no es lo que este
 * servicio quiere. Sin el filtro, a Jano (admin en Buscatools) el selector
 * de empresa le mostraba las 8 membresías de todo el sistema, y la
 * membresía activa podía terminar siendo la de otra persona: si la primera
 * fila hubiera sido la del `customer`, la UI lo habría tratado como
 * cliente externo y le habría ocultado el stock.
 *
 * No es un agujero de seguridad —RLS sigue gobernando qué datos se leen—
 * pero sí un error de identidad en la interfaz.
 *
 * Jano tiene dos membresías: admin en Buscatools y salesperson en
 * Torquetools. El rol pertenece a la membresía, no a la persona.
 */
export async function listarMembresias(userId: string): Promise<Membresia[]> {
  const { data, error } = await supabase
    .from('company_memberships')
    .select(
      'company_id, role, customer_id, companies ( name, slug, logo_path, catalogo_publico, modulos, catalog_shares!catalog_shares_distributor_company_id_fkey ( is_active ), price_lists ( id, name, currency_code, is_default ) )',
    )
    .eq('user_id', userId)
    .eq('status', 'active')

  if (error) throw new Error(`No se pudieron leer las empresas: ${error.message}`)

  const membresias = (data ?? []).map((m) => ({
    companyId: m.company_id,
    companyName: m.companies?.name ?? '(sin nombre)',
    companySlug: m.companies?.slug ?? '',
    companyLogoPath: m.companies?.logo_path ?? null,
    rol: m.role,
    esInterno: esRolInterno(m.role),
    catalogoPublico: m.companies?.catalogo_publico ?? false,
    modulos: m.companies?.modulos ?? null,
    // Uno por empresa (unique en distributor_company_id): llega como objeto.
    catalogoCompartido: m.companies?.catalog_shares?.is_active === true,
    customerId: m.customer_id,
    // El orden lo pone el cliente: ordenar DENTRO de un embed anidado dos
    // niveles no es algo que PostgREST exprese bien, y son tres filas.
    listasDePrecios: (m.companies?.price_lists ?? [])
      .map((l) => ({
        id: l.id,
        nombre: l.name,
        moneda: l.currency_code,
        esPorDefecto: l.is_default,
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
  }))
  // Los distribuidores leen el catálogo compartido (ver catalogoCompartido.ts).
  registrarEmpresas(membresias)
  return membresias
}
