/**
 * asistente-voz — hablar con el Asistente en vivo (2026-12-29).
 *
 *   GET                                    → { disponible }
 *   POST { accion: 'abrir', companyId }    → un pase de Google de un solo uso
 *   POST { accion: 'herramienta', … }      → una consulta al ERP
 *   POST { accion: 'guardar', … }          → lo dicho, al Historial
 *
 * El audio va directo del navegador a Google; por acá no pasa ni se guarda. La
 * clave de Google no sale de acá: al navegador le llega un pase que vence.
 *
 * Las consultas corren con el token de quien habla: ve lo mismo que en pantalla.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.58.0'
import { type Bandeja, crearEjecutor } from '../asistente/ejecutor.ts'
import { detalleDe, paraPantalla } from '../asistente/pantalla.ts'
import { MINUTOS_DEL_PASE, MODELO, cuerpoDelPase, esDeConsulta, paraDecir, puedeHablar, uuidDe } from './logica.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
}
const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
const falla = (motivo: string, mensaje: string, status = 400) => json({ error: { motivo, mensaje } }, status)

const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

async function pedirPase(cuerpo: Record<string, unknown>, clave: string): Promise<string> {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
    method: 'POST',
    headers: { 'x-goog-api-key': clave, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(15_000),
  })
  if (!r.ok) {
    console.error(`asistente-voz: Google no dio el pase [${r.status}] ${(await r.text()).slice(0, 500)}`)
    throw new Error('sin_pase')
  }
  const nombre = ((await r.json()) as { name?: unknown }).name
  if (typeof nombre !== 'string' || nombre === '') throw new Error('sin_pase')
  return nombre
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'GET' && req.method !== 'POST') return falla('metodo', 'Sólo GET o POST.', 405)

  const cabecera = req.headers.get('Authorization') ?? ''
  const token = cabecera.startsWith('Bearer ') ? cabecera.slice(7) : ''
  if (token === '') return falla('sin_sesion', 'Hay que estar logueado.', 401)

  const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const clave = Deno.env.get('GEMINI_API_KEY') ?? ''

  const { data: u } = await supabase.auth.getUser(token)
  const usuario = u?.user ?? null
  if (!usuario) return falla('sin_sesion', 'La sesión no es válida.', 401)
  const puede = puedeHablar(usuario.id)
  if (req.method === 'GET') return json({ disponible: puede && clave !== '' })
  if (!puede) return falla('sin_permiso', 'La voz todavía está en prueba.', 403)

  let c: Record<string, unknown>
  try {
    c = ((await req.json()) ?? {}) as Record<string, unknown>
  } catch {
    return falla('cuerpo', 'El cuerpo tiene que ser JSON.')
  }

  const companyId = uuidDe(c['companyId'])
  if (companyId === '') return falla('sin_empresa', 'Falta la empresa.')
  // Con su token: si la empresa no es suya, vuelve vacía.
  const { data: empresa } = await supabase.from('companies').select('id').eq('id', companyId).maybeSingle()
  if (!empresa) return falla('sin_empresa', 'Esa empresa no es tuya.', 403)

  if (c['accion'] === 'abrir') {
    if (clave === '') return falla('sin_configurar', 'La voz todavía no está configurada.', 503)
    const meta = (usuario.user_metadata ?? {}) as { full_name?: unknown; nombre?: unknown }
    const quien = texto(meta.full_name, 80) || texto(meta.nombre, 80) || 'alguien de la empresa'
    const hoy = new Date().toLocaleDateString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
    try {
      const pase = await pedirPase(cuerpoDelPase({ ahora: new Date(), hoy, quien }), clave)
      return json({ pase, modelo: MODELO, minutos: MINUTOS_DEL_PASE })
    } catch {
      return falla('caido', 'No pude abrir la voz. Probá en un rato.', 502)
    }
  }

  const turnoId = uuidDe(c['turno'])
  if (turnoId === '') return falla('cuerpo', 'Falta el turno.')

  if (c['accion'] === 'herramienta') {
    const nombre = texto(c['nombre'], 60)
    if (!esDeConsulta(nombre)) {
      return json({ texto: JSON.stringify({ error: 'Eso no se puede hacer por voz. No se hizo nada.' }), resumen: 'No se puede por voz', error: true, destino: null, detalle: {}, productos: [] })
    }
    const a = c['argumentos']
    const argumentos = a !== null && typeof a === 'object' && !Array.isArray(a) ? (a as Record<string, unknown>) : {}
    const bandeja: Bandeja = { propuesta: null, productos: [], correos: [] }
    const ejecutar = crearEjecutor({ token, companyId, userId: usuario.id, origen: 'asistente', turnoId }, bandeja)
    const r = await ejecutar(nombre, argumentos)
    return json({ texto: paraDecir(r), ...paraPantalla(nombre, argumentos, r), detalle: detalleDe(argumentos), productos: bandeja.productos })
  }

  if (c['accion'] === 'guardar') {
    const pregunta = texto(c['pregunta'], 20_000)
    const respuesta = texto(c['respuesta'], 40_000)
    const conversacion = uuidDe(c['conversacion'])
    if (conversacion === '' || (pregunta === '' && respuesta === '')) return falla('cuerpo', 'No hay nada para guardar.')
    const ruta = texto(c['pantalla'], 200)
    const abrir = await supabase.rpc('asistente_turno_abrir', {
      p_id: turnoId,
      p_company: companyId,
      p_conversacion: conversacion,
      p_pregunta: pregunta || '(no se entendió el audio)',
      p_adjunto: null,
      p_pantalla: ruta.startsWith('/') ? ruta : null,
    })
    if (abrir.error) {
      console.error(`asistente-voz: no se pudo guardar el turno: ${abrir.error.message}`)
      return falla('interno', 'No se pudo guardar en el historial.', 500)
    }
    const cerrar = await supabase.rpc('asistente_turno_cerrar', {
      p_id: turnoId,
      p_ok: true,
      p_respuesta: respuesta,
      p_error: null,
      p_proveedor: MODELO,
      p_llamadas: null,
      p_correo: false,
    })
    if (cerrar.error) {
      console.error(`asistente-voz: no se pudo cerrar el turno: ${cerrar.error.message}`)
      return falla('interno', 'No se pudo guardar en el historial.', 500)
    }
    return json({ ok: true })
  }

  return falla('accion', 'No sé hacer eso.')
})
