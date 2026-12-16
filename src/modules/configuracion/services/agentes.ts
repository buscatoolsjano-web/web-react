import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '@/services/supabase/client'
import { SENSIBLES } from '../../../../supabase/functions/asistente/aprobaciones'

/**
 * Configuración → Agentes (2026-12-16).
 *
 * Lo que los agentes de cada persona (Muse, ChatGPT, Grok y el Asistente)
 * hicieron en la empresa, y lo que pidieron y necesita el OK de un
 * administrador. Las dos tablas se leen con la RLS: el registro, sólo admin;
 * las aprobaciones, admin o quien las pidió. Nadie las escribe desde acá:
 * aprobar y rechazar pasan por la Edge Function `agente-aprobar`.
 */

export type EstadoAprobacion = 'pendiente' | 'ejecutando' | 'hecha' | 'fallida' | 'rechazada'

export interface Aprobacion {
  id: number
  pedidaPor: string | null
  origen: string
  herramienta: string
  resumen: string
  argumentos: unknown
  estado: EstadoAprobacion
  decididaPor: string | null
  motivo: string | null
  resultado: unknown
  pedida: string
  decidida: string | null
}

export interface Accion {
  id: number
  quien: string | null
  origen: string
  herramienta: string
  argumentos: unknown
  ok: boolean
  error: string | null
  ms: number | null
  aprobacionId: number | null
  cuando: string
}

export const POR_PAGINA_REGISTRO = 50

/** Cómo se llama cada puerta, en las palabras de la persona. */
export function etiquetaOrigen(origen: string): string {
  switch (origen) {
    case 'asistente':
      return 'Asistente del ERP'
    case 'mcp':
      return 'Agente externo (conector)'
    case 'api':
      return 'Agente externo (API)'
    case 'aprobacion':
      return 'Aprobación'
    default:
      return origen
  }
}

export function etiquetaEstado(estado: string): string {
  switch (estado) {
    case 'pendiente':
      return 'Por aprobar'
    case 'ejecutando':
      return 'Ejecutándose'
    case 'hecha':
      return 'Hecha'
    case 'fallida':
      return 'Falló'
    case 'rechazada':
      return 'Rechazada'
    default:
      return estado
  }
}

/** El nombre de la herramienta como lo ve una persona; las sensibles ya lo tienen. */
export function etiquetaHerramienta(id: string): string {
  if (Object.hasOwn(SENSIBLES, id)) return SENSIBLES[id]!
  const t = id.replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** El texto de un error del ejecutor, si el resultado guardado lo trae. */
export function errorDeResultado(resultado: unknown): string | null {
  if (resultado && typeof resultado === 'object' && !Array.isArray(resultado)) {
    const e = (resultado as { error?: unknown }).error
    if (typeof e === 'string') return e
  }
  return null
}

type Perfil = { full_name: string | null } | null

export async function listarAprobaciones(companyId: string, soloPendientes: boolean): Promise<Aprobacion[]> {
  let q = supabase
    .from('agente_aprobaciones')
    .select(
      'id, origen, herramienta, resumen, argumentos, estado, motivo, resultado, created_at, decidido_at, ' +
        'pide:profiles!agente_aprobaciones_pedido_por_fkey(full_name), ' +
        'decide:profiles!agente_aprobaciones_decidido_por_fkey(full_name)',
    )
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(200)
  q = soloPendientes ? q.in('estado', ['pendiente', 'ejecutando']) : q.not('estado', 'in', '(pendiente,ejecutando)')
  const { data, error } = await q
  if (error) throw error
  return (data as unknown as Array<Record<string, unknown>>).map((f) => ({
    id: f['id'] as number,
    pedidaPor: (f['pide'] as Perfil)?.full_name ?? null,
    origen: f['origen'] as string,
    herramienta: f['herramienta'] as string,
    resumen: f['resumen'] as string,
    argumentos: f['argumentos'],
    estado: f['estado'] as EstadoAprobacion,
    decididaPor: (f['decide'] as Perfil)?.full_name ?? null,
    motivo: (f['motivo'] as string | null) ?? null,
    resultado: f['resultado'],
    pedida: f['created_at'] as string,
    decidida: (f['decidido_at'] as string | null) ?? null,
  }))
}

export async function listarRegistro(
  companyId: string,
  pagina: number,
): Promise<{ filas: Accion[]; total: number }> {
  const desde = (pagina - 1) * POR_PAGINA_REGISTRO
  const { data, error, count } = await supabase
    .from('agente_registro')
    .select(
      'id, origen, herramienta, argumentos, ok, error, ms, aprobacion_id, created_at, ' +
        'quien:profiles!agente_registro_user_id_fkey(full_name)',
      { count: 'exact' },
    )
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .range(desde, desde + POR_PAGINA_REGISTRO - 1)
  if (error) throw error
  return {
    total: count ?? 0,
    filas: (data as unknown as Array<Record<string, unknown>>).map((f) => ({
      id: f['id'] as number,
      quien: (f['quien'] as Perfil)?.full_name ?? null,
      origen: f['origen'] as string,
      herramienta: f['herramienta'] as string,
      argumentos: f['argumentos'],
      ok: f['ok'] === true,
      error: (f['error'] as string | null) ?? null,
      ms: (f['ms'] as number | null) ?? null,
      aprobacionId: (f['aprobacion_id'] as number | null) ?? null,
      cuando: f['created_at'] as string,
    })),
  }
}

export class ErrorDecision extends Error {
  constructor(readonly codigo: 'no_disponible' | 'sin_red' | 'desconocido') {
    super(codigo)
    this.name = 'ErrorDecision'
  }
}

/** Aprobar (se ejecuta en el acto) o rechazar. Devuelve cómo quedó. */
export async function decidir(
  id: number,
  decision: 'aprobar' | 'rechazar',
  motivo?: string,
): Promise<{ estado: EstadoAprobacion; error: string | null }> {
  const respuesta = await supabase.functions.invoke<{ estado?: EstadoAprobacion; error?: string | null }>(
    'agente-aprobar',
    { body: { id, decision, motivo: motivo ?? null } },
  )
  const data = respuesta.data
  const error: unknown = respuesta.error
  if (error) {
    if (error instanceof FunctionsHttpError && (error.context as Response).status === 409) {
      throw new ErrorDecision('no_disponible')
    }
    if (error instanceof FunctionsFetchError) throw new ErrorDecision('sin_red')
    throw new ErrorDecision('desconocido')
  }
  return { estado: data?.estado ?? 'fallida', error: data?.error ?? null }
}
