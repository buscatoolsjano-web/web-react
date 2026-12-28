import { supabase } from '@/services/supabase/client'

/**
 * La actividad del mes y los documentos en atención, en UN viaje (2026-12-28).
 *
 * Eran dos consultas pesadas a la vez, y cada una arrancaba en una conexión
 * fría de la base. Son las mismas consultas con los mismos permisos.
 *
 * `null` = no se pudo: cada bloque pide lo suyo como siempre, así que uno que
 * falla no deja en blanco al otro.
 */
interface InicioOperativo {
  actividad: unknown[]
  atencion: unknown[]
}

const enVuelo = new Map<string, Promise<InicioOperativo | null>>()

export function leerInicioOperativo(companyId: string): Promise<InicioOperativo | null> {
  const ya = enVuelo.get(companyId)
  if (ya) return ya
  const pedido = pedir(companyId).finally(() => enVuelo.delete(companyId))
  enVuelo.set(companyId, pedido)
  return pedido
}

async function pedir(companyId: string): Promise<InicioOperativo | null> {
  try {
    const { data, error } = await supabase.rpc('inicio_operativo', { p_company: companyId })
    if (error) return null
    const r = data as unknown as Partial<InicioOperativo> | null
    if (!r || !Array.isArray(r.actividad) || !Array.isArray(r.atencion)) return null
    return { actividad: r.actividad, atencion: r.atencion }
  } catch {
    return null
  }
}
