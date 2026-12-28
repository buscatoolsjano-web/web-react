import { supabase } from '@/services/supabase/client'
import type { PlanDeConsulta } from '../lib/planDeConsulta'

/**
 * La PORTADA del catálogo: los primeros 100 sin filtros, el total y los
 * conteos, que la base guarda y sólo recalcula si cambió algo (2026-12-28).
 *
 * Abrir el catálogo pedía el ranking y las facetas, dos recorridos de 22.000
 * productos para dar siempre lo mismo: 0,3 s con la base descansada, hasta 7 s
 * cargada. Guardado son 2 ms. Las filas —precio, stock, foto— se siguen
 * leyendo en el momento.
 */
export interface Portada {
  ids: string[]
  total: number
  /** La misma forma que devuelve `catalog_facets`. */
  facetas: unknown
}

const PRIMEROS = 100

/** ¿Es el catálogo tal como se abre: sin ningún filtro, en el orden de siempre? */
export function sinFiltros(plan: PlanDeConsulta): boolean {
  return (
    plan.texto === null &&
    plan.categoria === null &&
    plan.marca === null &&
    plan.serie === null &&
    plan.subtipos === null &&
    plan.atributos === null &&
    plan.rangos === null &&
    !plan.conAtributos
  )
}

export function entraEnLaPortada(plan: PlanDeConsulta): boolean {
  return sinFiltros(plan) && plan.orden === 'destacado' && plan.desplazamiento + plan.limite <= PRIMEROS
}

/** Lista y conteos la piden a la vez: es un solo viaje. */
const enVuelo = new Map<string, Promise<Portada | null>>()

/** `null` = no hay atajo (otro rol, error): quien llama hace la consulta de siempre. */
export function leerPortada(companyId: string): Promise<Portada | null> {
  const ya = enVuelo.get(companyId)
  if (ya) return ya
  const pedido = pedir(companyId).finally(() => enVuelo.delete(companyId))
  enVuelo.set(companyId, pedido)
  return pedido
}

async function pedir(companyId: string): Promise<Portada | null> {
  try {
    const { data, error } = await supabase.rpc('catalogo_portada', { p_company: companyId })
    if (error || data === null) return null
    const p = data as unknown as Partial<Portada>
    if (!Array.isArray(p.ids) || !p.facetas) return null
    return { ids: p.ids, total: Number(p.total ?? 0), facetas: p.facetas }
  } catch {
    return null
  }
}
