import { supabase } from '@/services/supabase/client'

/**
 * El historial del Asistente (2026-12-28): qué se le pidió, quién, cuándo, qué
 * contestó y qué hizo.
 *
 * Se lee por una RPC y no de la tabla: un administrador ve el de toda la
 * empresa y los demás el suyo, y las respuestas que salieron de una casilla
 * personal llegan tapadas para cualquiera que no sea su dueño.
 */

export type EstadoTurno = 'en_curso' | 'ok' | 'error' | 'cortado'

export interface AccionTurno {
  id: number
  herramienta: string
  ok: boolean
  error: string | null
  aprobacionId: number | null
  /** Cómo quedó el pedido de aprobación, si la acción necesitó uno. */
  aprobacionEstado: string | null
}

export interface TurnoAsistente {
  id: string
  quien: string | null
  cuando: string
  segundos: number | null
  pregunta: string
  adjunto: string | null
  respuesta: string | null
  tapada: boolean
  estado: EstadoTurno
  error: string | null
  acciones: AccionTurno[]
}

export const POR_PAGINA_HISTORIAL = 20

const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const objeto = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}

const ESTADOS: readonly EstadoTurno[] = ['en_curso', 'ok', 'error', 'cortado']

/** La respuesta de la base, comprobada. */
export function leerHistorial(crudo: unknown): { total: number; filas: TurnoAsistente[] } {
  const o = objeto(crudo)
  const filas = Array.isArray(o['filas']) ? o['filas'] : []
  return {
    total: Number(o['total'] ?? 0),
    filas: filas.map((f) => {
      const t = objeto(f)
      const acciones = Array.isArray(t['acciones']) ? t['acciones'] : []
      return {
        id: String(t['id']),
        quien: texto(t['quien']),
        cuando: String(t['cuando']),
        segundos: t['segundos'] == null ? null : Number(t['segundos']),
        pregunta: texto(t['pregunta']) ?? '',
        adjunto: texto(t['adjunto']),
        respuesta: texto(t['respuesta']),
        tapada: t['tapada'] === true,
        estado: ESTADOS.find((e) => e === t['estado']) ?? 'ok',
        error: texto(t['error']),
        acciones: acciones.map((x) => {
          const a = objeto(x)
          return {
            id: Number(a['id']),
            herramienta: String(a['herramienta']),
            ok: a['ok'] === true,
            error: texto(a['error']),
            aprobacionId: a['aprobacion'] == null ? null : Number(a['aprobacion']),
            aprobacionEstado: texto(a['aprobacion_estado']),
          }
        }),
      }
    }),
  }
}

export async function listarHistorial(p: {
  companyId: string
  buscar: string
  usuarioId: string | null
  offset: number
}): Promise<{ total: number; filas: TurnoAsistente[] }> {
  const { data, error } = await supabase.rpc('asistente_historial', {
    p_company: p.companyId,
    ...(p.buscar.trim() !== '' ? { p_buscar: p.buscar.trim() } : {}),
    ...(p.usuarioId ? { p_usuario: p.usuarioId } : {}),
    p_offset: p.offset,
    p_limite: POR_PAGINA_HISTORIAL,
  })
  if (error) throw error
  return leerHistorial(data)
}
