import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js'
import { supabase } from '@/services/supabase/client'
import type { FilaActividad } from '../lib/frases'

export interface FiltrosActividad {
  persona: string | null
  area: string | null
  /** Desde cuándo, ya resuelto a una fecha ISO; null = sin límite. */
  desde: string | null
}

export const POR_PAGINA = 50

function aObjeto(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/** Una página de actividad, de la más nueva a la más vieja. `antes` pagina por id. */
export async function listarActividad(
  companyId: string,
  f: FiltrosActividad,
  antes: number | null = null,
): Promise<FilaActividad[]> {
  const { data, error } = await supabase.rpc('actividad_equipo', {
    p_company: companyId,
    p_persona: f.persona,
    p_area: f.area,
    p_desde: f.desde,
    p_antes: antes,
    p_limite: POR_PAGINA,
  })
  if (error) throw new Error(`No se pudo leer la actividad del equipo: ${error.message}`)
  return (data ?? []).map((r) => ({
    id: Number(r.id),
    actorId: r.actor_id,
    actor: r.actor,
    origen: r.origen,
    area: r.area,
    entidad: r.entidad,
    entidadId: r.entidad_id,
    etiqueta: r.etiqueta,
    accion: r.accion,
    detalle: aObjeto(r.detalle),
    veces: r.veces,
    creadoEn: r.created_at,
    actualizadoEn: r.updated_at,
  }))
}

export interface PersonaEquipo {
  userId: string
  nombre: string
}

export async function equipoDeLaEmpresa(companyId: string): Promise<PersonaEquipo[]> {
  const { data, error } = await supabase.rpc('equipo_de_la_empresa', { p_company: companyId })
  if (error) throw new Error(`No se pudo leer el equipo: ${error.message}`)
  return (data ?? []).map((r) => ({ userId: r.user_id, nombre: r.nombre }))
}

/**
 * Avisa cuando hay actividad nueva o una fila se actualiza (ediciones que se
 * juntan). No trae la fila: quien escucha vuelve a pedir la primera página,
 * que ya viene con el nombre de la persona y respeta los filtros.
 */
export function suscribirActividad(
  companyId: string,
  alCambiar: () => void,
  alEstado: (conectado: boolean) => void,
): () => void {
  let activo = true
  const canal = supabase
    .channel(`actividad:${companyId}:${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'team_activity', filter: `company_id=eq.${companyId}` },
      () => alCambiar(),
    )
    .subscribe((estado) => {
      if (!activo) return
      if (estado === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) alEstado(true)
      else if (
        estado === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR ||
        estado === REALTIME_SUBSCRIBE_STATES.TIMED_OUT ||
        estado === REALTIME_SUBSCRIBE_STATES.CLOSED
      )
        alEstado(false)
    })
  return () => {
    activo = false
    void supabase.removeChannel(canal)
  }
}
