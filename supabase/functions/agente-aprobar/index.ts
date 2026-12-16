/**
 * Aprobar o rechazar lo que pidió un agente (2026-12-16).
 *
 * Lo llama la pantalla Configuración → Agentes. Un administrador decide sobre
 * un pedido de `agente_aprobaciones`:
 *
 * - **rechazar**: queda «rechazada», con el motivo. No se ejecuta nada.
 * - **aprobar**: se toma el pedido (pendiente → ejecutando, en un solo UPDATE,
 *   así dos administradores a la vez no lo ejecutan dos veces), se ejecuta con
 *   el MISMO ejecutor que usan el Asistente y los agentes, y se cierra con el
 *   resultado: «hecha» o «fallida».
 *
 * Se ejecuta con la sesión del administrador que aprueba, no con la de quien
 * lo pidió: es él quien se hace cargo, y la RLS aplica sobre sus permisos. En
 * el registro queda atado al pedido, así se ve quién pidió y quién aprobó.
 *
 * Nada de clave de servicio: todo va con el token de quien aprueba, y las
 * funciones de la base vuelven a exigir que sea administrador de esa empresa.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.58.0'
import { crearEjecutor } from '../asistente/ejecutor.ts'
import { errorDelResultado } from '../asistente/aprobaciones.ts'

const ORIGENES = ['https://app.buscatools.com', 'http://localhost:5173', 'http://localhost:4173', 'http://localhost:3000']

function cors(origen: string | null): Record<string, string> {
  if (!origen || !ORIGENES.includes(origen)) return { Vary: 'Origin' }
  return {
    'Access-Control-Allow-Origin': origen,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}

Deno.serve(async (req) => {
  const origen = req.headers.get('Origin')
  const responder = (status: number, cuerpo: Record<string, unknown>) =>
    new Response(JSON.stringify(cuerpo), {
      status,
      headers: { ...cors(origen), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    })

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 'Access-Control-Allow-Origin' in cors(origen) ? 204 : 403, headers: cors(origen) })
  }
  if (req.method !== 'POST') return responder(405, { error: 'metodo_no_permitido' })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return responder(401, { error: 'sesion_invalida' })

  let cuerpo: Record<string, unknown> = {}
  try {
    const crudo: unknown = await req.json()
    if (crudo && typeof crudo === 'object') cuerpo = crudo as Record<string, unknown>
  } catch {
    return responder(400, { error: 'datos_invalidos' })
  }
  const id = Number(cuerpo['id'])
  const decision = cuerpo['decision']
  if (!Number.isInteger(id) || id <= 0 || (decision !== 'aprobar' && decision !== 'rechazar')) {
    return responder(400, { error: 'datos_invalidos' })
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: usuario } = await supabase.auth.getUser()
  const userId = usuario?.user?.id
  if (!userId) return responder(401, { error: 'sesion_invalida' })

  if (decision === 'rechazar') {
    const motivo = typeof cuerpo['motivo'] === 'string' ? cuerpo['motivo'] : null
    const { error } = await supabase.rpc('agente_aprobacion_rechazar', { p_id: id, p_motivo: motivo })
    if (error) return responder(409, { error: 'no_disponible' })
    return responder(200, { estado: 'rechazada' })
  }

  const { data: tomadas, error: eTomar } = await supabase.rpc('agente_aprobacion_tomar', { p_id: id })
  const tomada = Array.isArray(tomadas) ? tomadas[0] : null
  if (eTomar || !tomada) return responder(409, { error: 'no_disponible' })

  const ejecutar = crearEjecutor({
    token,
    companyId: tomada.company_id as string,
    userId,
    origen: 'aprobacion',
    aprobacionId: id,
  })

  let texto: string
  try {
    texto = await ejecutar(tomada.herramienta as string, (tomada.argumentos ?? {}) as Record<string, unknown>)
  } catch {
    texto = JSON.stringify({ error: 'Falló al ejecutar. No se sabe si llegó a hacerse: revisalo antes de reintentar.' })
  }
  const fallo = errorDelResultado(texto)

  let resultado: unknown
  try {
    resultado = JSON.parse(texto)
  } catch {
    resultado = { texto: texto.slice(0, 4000) }
  }

  const { error: eCerrar } = await supabase.rpc('agente_aprobacion_cerrar', {
    p_id: id,
    p_ok: fallo === null,
    p_resultado: resultado,
  })
  if (eCerrar) console.error(`agente-aprobar: no se pudo cerrar ${id}: ${eCerrar.message}`)

  return responder(200, { estado: fallo === null ? 'hecha' : 'fallida', error: fallo })
})
