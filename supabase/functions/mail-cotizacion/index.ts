/**
 * mail-cotizacion — lee un mail y deja la propuesta de cotización (2026-12-28).
 *
 *   POST { companyId, hiloId? }   con la sesión de la persona
 *
 * Toma UN mail pendiente de su casilla propia (o el que se le pide), se lo da a
 * leer a Claude, busca cada renglón en el catálogo y guarda la propuesta en
 * `email_pedidos`. No crea cotizaciones, no manda nada y no pone precios.
 *
 * Todo va con el token de quien pide: la base y el servicio de correo deciden
 * qué puede ver. No hay clave de servicio.
 *
 * Al log van sólo números: nunca el asunto, el remitente ni el texto.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.58.0'
import Anthropic from 'npm:@anthropic-ai/sdk@1.21.0'
import {
  ESQUEMA,
  INSTRUCCIONES,
  LecturaInvalida,
  MAX_BYTES_ADJUNTO,
  MAX_RENGLONES,
  deA,
  elegirAdjuntos,
  textoDelHilo,
  validarLectura,
  type MensajeHilo,
} from './logica.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

const API_CORREO = (Deno.env.get('EMAILS_API_URL') ?? 'https://buscatools-erp-email-api-545134968830.us-east1.run.app').replace(/\/+$/, '')
const MODELOS = ['claude-sonnet-5-5', 'claude-opus-5-5']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Un motivo que se le puede mostrar a la persona. */
class Falla extends Error {}

function aBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function leerConClaude(contenido: Record<string, unknown>[]): Promise<string> {
  const clave = Deno.env.get('ANTHROPIC_API_KEY')
  if (!clave) throw new Falla('La IA todavía no está configurada.')
  // El mismo modelo que el Asistente; si es uno que acá no va, Sonnet.
  const pedido = (Deno.env.get('IA_MODELO_CLAUDE') ?? '').trim()
  const cliente = new Anthropic({ apiKey: clave, timeout: 100_000, maxRetries: 1 })
  let r: { content: { type: string; text?: string }[]; stop_reason?: string | null }
  try {
    const flujo = cliente.beta.messages.stream({
      model: MODELOS.includes(pedido) ? pedido : MODELOS[0]!,
      max_tokens: 16_000,
      system: INSTRUCCIONES,
      messages: [{ role: 'user', content: contenido }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ESQUEMA } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    } as unknown as Parameters<typeof cliente.beta.messages.stream>[0])
    r = (await flujo.finalMessage()) as unknown as typeof r
  } catch (e) {
    const st = (e as { status?: number } | null)?.status ?? 'sin estado'
    console.error(`mail-cotizacion: Claude falló [${st}] ${String((e as Error)?.message ?? e).slice(0, 300)}`)
    throw new Falla(st === 429 ? 'La IA está al límite de uso.' : 'La IA no respondió.')
  }
  if (r.stop_reason === 'refusal') throw new Falla('La IA no quiso leer este mail.')
  if (r.stop_reason === 'max_tokens') throw new Falla('El pedido es demasiado largo para leerlo de una vez.')
  return r.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
}

interface Tomado { id: string; account_id: string; gmail_thread_id: string; hilo_id: string; asunto: string | null; propia: string }

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Sólo POST.' }, 405)
  const cabecera = req.headers.get('Authorization') ?? ''
  if (!cabecera.startsWith('Bearer ')) return json({ error: 'Hay que estar logueado.' }, 401)

  const cuerpo = (await req.json().catch(() => ({}))) as { companyId?: unknown; hiloId?: unknown }
  const companyId = typeof cuerpo.companyId === 'string' && UUID.test(cuerpo.companyId) ? cuerpo.companyId : null
  const hiloId = typeof cuerpo.hiloId === 'string' && UUID.test(cuerpo.hiloId) ? cuerpo.hiloId : null
  if (companyId === null) return json({ error: 'Falta la empresa.' }, 400)

  const base = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: cabecera } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: tomado, error: eTomar } = await base.rpc('email_pedido_tomar', { p_company: companyId, p_hilo: hiloId })
  if (eTomar) return json({ error: 'No se pudo tomar el mail.' }, eTomar.code === '42501' ? 403 : 500)
  const t = tomado as (Tomado & { motivo?: string }) | null
  if (t === null) return json({ leido: false })
  if (t.motivo === 'limite') return json({ leido: false, motivo: 'limite' })

  const t0 = Date.now()
  const guardar = async (args: Record<string, unknown>) => {
    const { error } = await base.rpc('email_pedido_guardar', { p_id: t.id, ...args })
    if (error) throw new Error(`guardar: ${error.message}`)
  }

  try {
    const ids = { account_id: t.account_id, thread_id: t.gmail_thread_id }
    const pedirCorreo = (ruta: string, q: Record<string, string>) =>
      fetch(`${API_CORREO}${ruta}?${new URLSearchParams(q)}`, {
        headers: { Authorization: cabecera },
        signal: AbortSignal.timeout(40_000),
      })
    const h = await pedirCorreo('/gmail/thread', ids).catch(() => null)
    if (!h?.ok) throw new Falla('No se pudo abrir el mail en Gmail.')
    const mensajes = ((await h.json()) as { mensajes?: MensajeHilo[] }).mensajes ?? []
    if (mensajes.length === 0) throw new Falla('El mail no tiene mensajes.')

    const { elegidos, avisos } = elegirAdjuntos(mensajes, t.propia)
    const bloques: Record<string, unknown>[] = []
    for (const a of elegidos) {
      const r = await pedirCorreo('/gmail/attachment', { ...ids, message_id: a.mensajeId, part_id: a.partId }).catch(() => null)
      const bytes = r?.ok ? new Uint8Array(await r.arrayBuffer()) : null
      if (!bytes || bytes.length === 0 || bytes.length > MAX_BYTES_ADJUNTO) {
        avisos.push(`No pude abrir «${a.nombre}».`)
        continue
      }
      bloques.push(
        a.tipo === 'pdf'
          ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: aBase64(bytes) } }
          : { type: 'image', source: { type: 'base64', media_type: a.mime, data: aBase64(bytes) } },
      )
    }
    bloques.push({ type: 'text', text: `<mail>\n${textoDelHilo(t.asunto ?? '', mensajes, t.propia)}\n</mail>` })

    const lectura = validarLectura(await leerConClaude(bloques))
    if (lectura.recortado) avisos.push(`El pedido tiene más de ${MAX_RENGLONES} renglones: quedaron los primeros.`)

    // De a dos: la base es chica y cada búsqueda le cuesta.
    const lineas = await deA(lectura.renglones, 2, async (r) => {
      const { data, error } = await base.rpc('email_pedido_reconocer', {
        p_company: companyId, p_codigo: r.codigo, p_texto: r.descripcion,
      })
      // Una búsqueda que falla no tira el pedido: queda sin reconocer.
      if (error) console.error(`mail-cotizacion: reconocer ${error.code}`)
      return {
        codigo: r.codigo, descripcion: r.descripcion, cantidad: r.cantidad, sin_cantidad: r.sinCantidad,
        ...((data as Record<string, unknown> | null) ?? { product_id: null, opciones: [] }),
      }
    })

    const estado = lectura.esPedido ? 'listo' : 'no_es_pedido'
    await guardar({
      p_estado: estado, p_resumen: lectura.resumen, p_referencia: lectura.referencia, p_lineas: lineas,
      p_avisos: lectura.esPedido ? avisos : [],
    })
    console.log(JSON.stringify({
      evento: 'mail_leido', estado, renglones: lineas.length, adjuntos: elegidos.length,
      reconocidos: lineas.filter((l) => (l as { product_id?: unknown }).product_id).length, ms: Date.now() - t0,
    }))
    return json({ leido: true, estado })
  } catch (e) {
    const motivo = e instanceof Falla ? e.message : e instanceof LecturaInvalida ? 'No se entendió la respuesta de la IA.' : 'No se pudo leer el mail.'
    if (!(e instanceof Falla)) console.error(`mail-cotizacion: ${String((e as Error)?.message ?? e).slice(0, 200)}`)
    await guardar({ p_estado: 'error', p_error: motivo }).catch(() => undefined)
    return json({ leido: true, estado: 'error' })
  }
})
