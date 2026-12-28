/**
 * Ejecutar una herramienta contra la base. SÓLO servidor (Deno) — Fase 31 · E3.
 *
 * Acá está la frontera de seguridad del asistente entero, y es una sola idea:
 * **se llama con el JWT de la persona que pregunta**, nunca con la clave de
 * servicio. Por eso las RPC son SECURITY INVOKER y por eso la RLS alcanza: un
 * agente no puede leer nada que su usuario no pueda leer, y eso no depende de
 * que yo me acuerde de filtrar en cada herramienta.
 *
 * El modelo tampoco elige contra qué corre: el nombre que manda se busca en el
 * catálogo y, si no está, no se ejecuta nada. No hay forma de que una llamada
 * inventada llegue a la base.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.58.0'
import { clasificarFallo, instruccionParaElModelo } from './errores.ts'
import { herramienta } from './herramientas.ts'
import { comoUuid, destinatariosRespuesta, type MensajeHilo } from './correo.ts'
import {
  errorDelResultado,
  necesitaAprobacion,
  type Origen,
  respuestaPendiente,
  resumenDelPedido,
} from './aprobaciones.ts'

export interface Contexto {
  /** El token del usuario, tal como llegó en la cabecera. */
  token: string
  companyId: string
  userId: string
  /**
   * Por qué puerta llegó el pedido (2026-12-16). Decide si una herramienta
   * sensible frena para aprobación, y queda en el registro. Sin decir, es el
   * Asistente de adentro del ERP.
   */
  origen?: Origen
  /** El rol de la persona en esta empresa: un administrador no frena. */
  rol?: string | null
  /** Si viene de una aprobación, cuál: queda atada en el registro. */
  aprobacionId?: number
  /** El pedido (`asistente_turnos`) que originó la llamada, si lo hay. */
  turnoId?: string
}

/**
 * Lo que se le devuelve al modelo cuando algo sale mal.
 *
 * Siempre TEXTO y siempre en castellano: el modelo lo lee y decide qué hacer.
 * Un error de base de datos crudo no le dice nada y termina en una disculpa
 * genérica hacia la persona.
 */
const problema = (texto: string): string => JSON.stringify({ error: texto })

/** Cuántos caracteres de resultado se le pasan al modelo, como mucho. */
const MAX_TEXTO = 12_000
/** El tope de las de cotizar: unos 200 renglones (Fase 243). */
const MAX_TEXTO_COTIZACION = 60_000

/**
 * Lo que una herramienta dejó para la pantalla, además del texto.
 *
 * El borrador de cotización viaja acá y NO metido en la prosa del modelo. Si
 * la pantalla tuviera que sacarlo del texto, haría falta que el modelo
 * escribiera un formato exacto todas las veces, que es la clase de cosa que
 * funciona en las pruebas y falla en producción. La web vieja lo hacía así,
 * con bloques `:::ACCION:::` y una expresión regular.
 */
export interface Bandeja {
  propuesta: unknown | null
  /**
   * Los productos que se nombraron, para dibujarlos como tarjetas con sus
   * botones (Fase 40).
   *
   * MISMO PRINCIPIO QUE EL BORRADOR: viajan como DATOS, no sacados de la prosa
   * del modelo. Si la pantalla tuviera que leer «SP.PH2 — SPEEDRILL: USD 1,81;
   * stock 400» de un texto, haría falta que el modelo escribiera un formato
   * exacto todas las veces, que es la clase de cosa que anda en las pruebas y
   * falla en producción. La web vieja lo hacía así, con expresiones regulares.
   */
  productos: ProductoNombrado[]
  /**
   * Y los correos, por lo mismo y con una razón más (Fase 69).
   *
   * Un listado de correos en prosa es lo más inútil que puede devolver el
   * asistente: nueve renglones de «remitente — asunto — fecha» que hay que
   * leer enteros para después ir a buscar el correo a mano. Con la tarjeta,
   * cada uno tiene su botón y se abre de un clic.
   */
  correos: CorreoNombrado[]
}

/** Lo mínimo para dibujar una tarjeta y poder actuar sobre ella. */
export interface ProductoNombrado {
  sku: string
  nombre: string
  precio: number | null
  moneda: string | null
  disponible: number | null
}

/**
 * Lo mínimo para dibujar la tarjeta de un correo y poder abrirlo.
 *
 * El `id` es el del hilo, que es lo que la pantalla necesita para enlazar.
 * NO se lo mostramos a quien pregunta —un uuid no le dice nada— ni se le pide
 * al modelo que lo escriba: viaja por acá, por afuera del texto.
 */
export interface CorreoNombrado {
  id: string
  asunto: string
  de: string | null
  fecha: string | null
  sinLeer: boolean
  adjuntos: boolean
  asignadoA: string | null
  cliente: string | null
}

/** Un número que puede venir como texto —`numeric` de Postgres— o faltar. */
function aNumero(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Saca los productos de lo que devolvió una herramienta.
 *
 * `buscar_productos` los pone en `productos` y `stock` en `stock`, con nombres
 * de campo distintos para el saldo. Se normalizan acá, una vez, en vez de que
 * la pantalla conozca las dos formas.
 *
 * Se acumulan entre herramientas y SIN REPETIR: una consulta puede buscar por
 * nombre y después pedir el stock de uno de los resultados, y ese producto no
 * tiene que aparecer dos veces. Gana la primera aparición, que es la que trae
 * el precio.
 */
function cosecharProductos(datos: unknown, acumulado: ProductoNombrado[]): void {
  if (typeof datos !== 'object' || datos === null) return
  const d = datos as Record<string, unknown>
  const filas = [
    ...(Array.isArray(d['productos']) ? d['productos'] : []),
    ...(Array.isArray(d['stock']) ? d['stock'] : []),
  ]
  for (const f of filas) {
    if (typeof f !== 'object' || f === null) continue
    const p = f as Record<string, unknown>
    const sku = typeof p['sku'] === 'string' ? p['sku'] : null
    if (sku === null || acumulado.some((x) => x.sku === sku)) continue
    acumulado.push({
      sku,
      nombre: typeof p['nombre'] === 'string' ? p['nombre'] : sku,
      precio: aNumero(p['precio']),
      moneda: typeof p['moneda'] === 'string' ? p['moneda'] : null,
      disponible: aNumero(p['disponible']),
    })
  }
}

/**
 * Deja sólo los productos con disponible mayor a cero (Fase 166).
 *
 * Es el filtro de «con stock»: cuando la persona lo pide explícitamente, los que
 * están en cero no van ni al texto del modelo ni a las tarjetas. Se descartan
 * también los que no traen `disponible` (desconocido no es «con stock»). Lo demás
 * del resultado —el conteo, el aviso de recorte— se conserva.
 */
function soloConStock(datos: unknown): unknown {
  if (typeof datos !== 'object' || datos === null) return datos
  const d = datos as Record<string, unknown>
  if (!Array.isArray(d['productos'])) return datos
  const conStock = d['productos'].filter((f) => {
    if (typeof f !== 'object' || f === null) return false
    const disp = aNumero((f as Record<string, unknown>)['disponible'])
    return disp !== null && disp > 0
  })
  return { ...d, productos: conStock }
}

/**
 * Saca los correos de lo que devolvió `buscar_emails`.
 *
 * Una fila sin `id` se descarta: sin él la tarjeta no puede abrir nada, y una
 * tarjeta con un botón que no lleva a ningún lado es peor que un renglón de
 * texto. Sin repetir, igual que los productos: una consulta puede buscar dos
 * veces —ancha después de angosta— y el mismo hilo volvería en las dos.
 */
function cosecharCorreos(datos: unknown, acumulado: CorreoNombrado[]): void {
  if (typeof datos !== 'object' || datos === null) return
  const d = datos as Record<string, unknown>
  if (!Array.isArray(d['correos'])) return
  for (const f of d['correos']) {
    if (typeof f !== 'object' || f === null) continue
    const c = f as Record<string, unknown>
    const id = typeof c['id'] === 'string' ? c['id'] : null
    if (id === null || acumulado.some((x) => x.id === id)) continue
    const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
    acumulado.push({
      id,
      // «(sin asunto)» y no vacío: la tarjeta tiene que decir algo donde va el
      // asunto, y un hueco se lee como que la pantalla se rompió.
      asunto: texto(c['asunto']) ?? '(sin asunto)',
      de: texto(c['de']),
      fecha: texto(c['fecha']),
      sinLeer: c['sin_leer'] === true,
      adjuntos: c['adjuntos'] === true,
      asignadoA: texto(c['asignado_a']),
      cliente: texto(c['cliente']),
    })
  }
}

/** Cuántas tarjetas se mandan como mucho. Más que esto es una lista, no un atajo. */
const MAX_PRODUCTOS = 12

/**
 * Los correos toleran más que los productos.
 *
 * Una tarjeta de correo es un renglón alto; una de producto trae foto, precio
 * y dos botones. Y la pregunta típica —«¿qué quedó sin responder?»— espera una
 * bandeja, no tres ejemplos. La herramienta trae 25 como mucho.
 */
const MAX_CORREOS = 25

/** La API de correo del ERP (Cloud Run). La misma que usa la pantalla de Emails. */
const API_CORREO = (Deno.env.get('EMAILS_API_URL') ?? 'https://buscatools-erp-email-api-545134968830.us-east1.run.app').replace(/\/+$/, '')

/**
 * La puerta de salida a la API de correo: `/gmail/send` lo manda y
 * `/gmail/draft` lo deja como borrador en Gmail (y en Emails → Borradores),
 * con el mismo cuerpo. `meta` es lo que se le devuelve al modelo si salió bien.
 */
async function salirPorCorreo(
  token: string,
  cuerpo: Record<string, unknown>,
  borrador: boolean,
  meta: Record<string, unknown>,
  qué: string,
): Promise<unknown> {
  const r = await fetch(`${API_CORREO}/gmail/${borrador ? 'draft' : 'send'}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(borrador ? { ...cuerpo, client_request_id: undefined } : cuerpo),
  })
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (borrador) {
    if (r.ok && typeof j['draft_id'] === 'string') {
      return { borrador_guardado: true, enviado: false, aviso: 'Quedó como borrador en Gmail: NO salió.', ...meta }
    }
    console.error(`asistente: borrador de ${qué} → API de correo ${r.status} ${JSON.stringify(j).slice(0, 200)}`)
    return { error: `No se pudo guardar el borrador de ${qué}.` }
  }
  const estado = typeof j['estado'] === 'string' ? j['estado'] : null
  if (estado === 'enviado' || estado === 'en_curso') {
    return { enviado: true, estado, repetido: j['repetido'] === true, ...meta }
  }
  console.error(`asistente: envío de ${qué} → API de correo ${r.status} ${JSON.stringify(j).slice(0, 200)}`)
  return { error: `No se pudo mandar ${qué}${estado === 'incierto' ? ': no se sabe si salió, revisá Enviados en Gmail antes de reintentar' : ''}.` }
}

/**
 * Manda el correo que armó `asistente_preparar_envio`. Si la base devolvió un
 * error, pasa tal cual. `client_request_id` hace que un reintento el mismo día
 * no mande dos correos: la API lo reconoce y contesta `repetido`.
 */
async function enviarCorreo(datos: unknown, token: string, borrador: boolean): Promise<unknown> {
  if (typeof datos !== 'object' || datos === null || !('envio' in datos)) return datos
  const d = datos as { envio: Record<string, unknown>; documento?: unknown; desde?: unknown }
  const e = d.envio
  try {
    return await salirPorCorreo(
      token,
      {
        account_id: e['account_id'],
        modo: 'nuevo',
        thread_id: null,
        ref_message_id: null,
        draft_id: null,
        para: e['para'],
        cc: Array.isArray(e['cc']) ? e['cc'] : [],
        cco: [],
        asunto: e['asunto'],
        texto: e['texto'],
        adjuntos: [],
        client_request_id: comoUuid(e['client_request_id']),
      },
      borrador,
      { documento: d.documento, desde: d.desde, para: e['para'], asunto: e['asunto'] },
      'el correo',
    )
  } catch {
    return { error: 'No pude hablar con el servicio de correo. Probá de nuevo en un rato.' }
  }
}

/**
 * Contesta dentro del hilo lo que armó `asistente_preparar_respuesta`.
 *
 * La base no guarda los mensajes, así que a quién se contesta sale del hilo
 * en Gmail, leído con la misma sesión (y el mismo permiso) que la pantalla.
 * El asunto «Re:» y las cabeceras de hilo las pone la API de correo.
 */
async function responderCorreo(datos: unknown, token: string, borrador: boolean): Promise<unknown> {
  if (typeof datos !== 'object' || datos === null || !('respuesta' in datos)) return datos
  const d = datos as { respuesta: Record<string, unknown>; desde?: unknown; conversacion?: unknown }
  const e = d.respuesta
  const cabecera = { Authorization: `Bearer ${token}` }
  try {
    const q = new URLSearchParams({ account_id: String(e['account_id']), thread_id: String(e['thread_id']) })
    const h = await fetch(`${API_CORREO}/gmail/thread?${q}`, { headers: cabecera })
    if (!h.ok) {
      console.error(`asistente: responder_email → leer hilo ${h.status}`)
      return { error: 'No pude leer esa conversación en Gmail.' }
    }
    const hilo = (await h.json().catch(() => ({}))) as { mensajes?: MensajeHilo[] }
    const todos = e['todos'] === true
    const dest = destinatariosRespuesta(hilo.mensajes ?? [], String(e['propia'] ?? ''), todos)
    if (!dest) return { error: 'No encontré a quién contestarle en esa conversación.' }
    const extra = (Array.isArray(e['cc']) ? e['cc'] : []).filter(
      (x): x is string => typeof x === 'string' && !dest.para.includes(x) && !dest.cc.includes(x),
    )
    const cc = [...dest.cc, ...extra]

    return await salirPorCorreo(
      token,
      {
        account_id: e['account_id'],
        modo: todos ? 'responder_todos' : 'responder',
        thread_id: e['thread_id'],
        ref_message_id: dest.ref,
        draft_id: null,
        para: dest.para,
        cc,
        cco: [],
        asunto: e['asunto'] ?? '',
        texto: e['texto'],
        adjuntos: [],
        client_request_id: comoUuid(e['client_request_id']),
      },
      borrador,
      { desde: d.desde, conversacion: d.conversacion, para: dest.para, cc },
      'la respuesta',
    )
  } catch {
    return { error: 'No pude hablar con el servicio de correo. Probá de nuevo en un rato.' }
  }
}

/** Manda el WhatsApp que armó `asistente_preparar_whatsapp`. */
async function enviarWhatsapp(datos: unknown, token: string): Promise<unknown> {
  if (typeof datos !== 'object' || datos === null || !('whatsapp' in datos)) return datos
  const d = datos as { whatsapp: Record<string, unknown>; destino?: unknown; telefono?: unknown }
  const base = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')
  try {
    const r = await fetch(`${base}/functions/v1/whatsapp-send-message`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(d.whatsapp),
    })
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (r.ok) {
      return { enviado: true, estado: j['estado'] ?? 'pendiente', destino: d.destino, telefono: d.telefono }
    }
    console.error(`asistente: enviar_whatsapp → ${r.status} ${String(j['error'] ?? '')}`)
    return { error: typeof j['detalle'] === 'string' ? j['detalle'] : 'No se pudo mandar el WhatsApp.' }
  } catch {
    return { error: 'No pude hablar con el servicio de WhatsApp. Probá de nuevo en un rato.' }
  }
}

/** Lo que el bucket acepta (`catalogo-publico`: 5 MB, JPG/PNG/WebP). */
const MAX_FOTO = 5 * 1024 * 1024
const TIPOS_FOTO: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

/** El tipo por los primeros bytes: un servidor que manda «octet-stream» no nos engaña. */
function tipoDeImagen(b: Uint8Array, declarado: string): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp'
  return TIPOS_FOTO[declarado] ? declarado : null
}

/**
 * Baja, sube y registra las fotos que preparó `asistente_preparar_fotos` (Fase 248).
 *
 * · La MISMA URL se baja una vez aunque vaya a veinte productos.
 * · El archivo se nombra por su SHA-256: la misma imagen es UN archivo en el bucket
 *   (`productos/<empresa>/mcp/<sha>.<ext>`), y volver a subirla no duplica nada.
 * · El orden y la principal los decide la base (`asistente_registrar_foto`).
 * · Lo que falla en una foto no frena a las demás: se informa cuál y por qué.
 */
async function cargarFotos(datos: unknown, supabase: ReturnType<typeof createClient>, companyId: string): Promise<unknown> {
  if (typeof datos !== 'object' || datos === null || !('fotos' in datos)) return datos
  const d = datos as { fotos: { items: { n: number; producto: string; product_id: string; url: string; principal: boolean }[] }; rechazadas?: unknown[] }
  const bajadas = new Map<string, Promise<{ url: string; bytes: number } | { error: string }>>()

  const subir = (url: string) => {
    let p = bajadas.get(url)
    if (!p) {
      p = (async () => {
        try {
          const r = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ERP-Buscatools/1.0)', Accept: 'image/*' },
            signal: AbortSignal.timeout(20_000),
          })
          if (!r.ok) return { error: `la URL respondió ${r.status}` }
          const buf = new Uint8Array(await r.arrayBuffer())
          if (buf.length > MAX_FOTO) return { error: `pesa ${(buf.length / 1048576).toFixed(1)} MB; el máximo es 5 MB` }
          const tipo = tipoDeImagen(buf, (r.headers.get('content-type') ?? '').split(';')[0]!.trim())
          if (!tipo) return { error: 'no es una imagen JPG, PNG o WebP (¿es la URL de una página y no de la imagen?)' }
          const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)))
            .map((x) => x.toString(16).padStart(2, '0'))
            .join('')
          const ruta = `productos/${companyId}/mcp/${hash}.${TIPOS_FOTO[tipo]}`
          const { error } = await supabase.storage
            .from('catalogo-publico')
            .upload(ruta, buf, { contentType: tipo, upsert: false, cacheControl: '31536000' })
          // Ya estaba en el bucket (otra tanda la subió): se reusa.
          if (error && !/exist|duplicate/i.test(error.message)) return { error: `no se pudo subir: ${error.message}` }
          return { url: supabase.storage.from('catalogo-publico').getPublicUrl(ruta).data.publicUrl, bytes: buf.length }
        } catch (e) {
          return { error: e instanceof Error && e.name === 'TimeoutError' ? 'la URL tardó demasiado' : 'no se pudo bajar la imagen' }
        }
      })()
      bajadas.set(url, p)
    }
    return p
  }

  const resultados: Record<string, unknown>[] = []
  // De a una por producto, en orden: así la principal y el orden quedan como se pidió.
  for (const it of d.fotos.items) {
    const s = await subir(it.url)
    if ('error' in s) {
      resultados.push({ n: it.n, producto: it.producto, error: s.error })
      continue
    }
    const { data, error } = await supabase.rpc('asistente_registrar_foto', {
      p_company: companyId,
      p_producto: it.product_id,
      p_url: s.url,
      p_principal: it.principal,
      p_bytes: s.bytes,
    })
    const r = (data ?? {}) as Record<string, unknown>
    if (error || r['error']) resultados.push({ n: it.n, producto: it.producto, error: String(r['error'] ?? error?.message) })
    else resultados.push({ n: it.n, producto: it.producto, ...(r['agregada'] ? { agregada: true } : { ya_estaba: true }), principal: r['principal'] === true })
  }

  const ok = resultados.filter((r) => r['agregada']).length
  const ya = resultados.filter((r) => r['ya_estaba']).length
  const mal = resultados.filter((r) => r['error']).length + (d.rechazadas?.length ?? 0)
  return {
    agregadas: ok,
    ya_estaban: ya,
    con_error: mal,
    resultados,
    ...(d.rechazadas && d.rechazadas.length > 0 ? { rechazadas: d.rechazadas } : {}),
    nota: `Cargadas ${ok}, ya estaban ${ya}, con problema ${mal}. Si hubo errores, decí cuáles y por qué.`,
  }
}

export function crearEjecutor(ctx: Contexto, bandeja?: Bandeja) {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    {
      /*
       * `x-origen` (2026-12-17): la Actividad del equipo anota lo que hace el
       * Asistente a nombre de quien se lo pidió, pero marcado «con el
       * Asistente» (o «un agente», si llega por erp-api/erp-mcp). No da ningún
       * permiso: la base sólo lo usa para la etiqueta.
       */
      global: {
        headers: {
          Authorization: `Bearer ${ctx.token}`,
          'x-origen': (ctx.origen ?? 'asistente') === 'asistente' ? 'asistente' : 'agente',
        },
      },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )

  const origen: Origen = ctx.origen ?? 'asistente'

  /**
   * Anota la llamada en `agente_registro` (2026-12-16).
   *
   * Sin demorar la respuesta: en una Edge Function una promesa suelta muere
   * cuando sale la respuesta, así que va por `EdgeRuntime.waitUntil`; fuera
   * de ahí (tests) se espera. Si falla, se loguea y la respuesta sigue igual.
   */
  function registrar(fila: {
    herramienta: string
    argumentos: Record<string, unknown>
    ok: boolean
    error: string | null
    ms: number
    aprobacion?: number | null
  }): Promise<void> {
    const trabajo = (async () => {
      const { error } = await supabase.rpc('agente_registrar', {
        p_company: ctx.companyId,
        p_origen: origen,
        p_herramienta: fila.herramienta,
        p_argumentos: fila.argumentos,
        p_ok: fila.ok,
        p_error: fila.error,
        p_ms: fila.ms,
        p_aprobacion: fila.aprobacion ?? ctx.aprobacionId ?? null,
        ...(ctx.turnoId ? { p_turno: ctx.turnoId } : {}),
      })
      if (error) console.error(`registro de agentes: no se pudo anotar ${fila.herramienta}: ${error.message}`)
    })()
    const er = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
    if (er) {
      er.waitUntil(trabajo)
      return Promise.resolve()
    }
    return trabajo
  }

  return async function ejecutar(
    nombre: string,
    argumentos: Record<string, unknown>,
  ): Promise<string> {
    const h = herramienta(nombre)
    if (!h) return ejecutarSinRegistro(nombre, argumentos)

    // Sólo los parámetros declarados: es lo que se guarda y lo que se vuelve
    // a ejecutar al aprobar. Lo que el modelo inventó no llega a ningún lado.
    const declarados: Record<string, unknown> = {}
    for (const clave of Object.keys(h.parametros)) {
      const v = argumentos[clave]
      if (v !== undefined && v !== null && v !== '') declarados[clave] = v
    }
    const completo = h.obligatorios.every((o) => declarados[o] !== undefined)

    // Una sensible pedida por un agente externo de alguien que no es admin:
    // no se ejecuta, queda en la cola. Ver `aprobaciones.ts`.
    if (completo && necesitaAprobacion({ herramienta: nombre, origen, rol: ctx.rol, argumentos: declarados })) {
      const { data, error } = await supabase.rpc('agente_pedir_aprobacion', {
        p_company: ctx.companyId,
        p_origen: origen,
        p_herramienta: nombre,
        p_argumentos: declarados,
        p_resumen: resumenDelPedido(nombre, declarados),
      })
      if (error || typeof data !== 'number') {
        console.error(`aprobaciones: no se pudo pedir ${nombre}: ${error?.message ?? 'sin número'}`)
        return problema('No pude dejar el pedido de aprobación. No se hizo nada; probá de nuevo más tarde.')
      }
      await registrar({ herramienta: nombre, argumentos: declarados, ok: true, error: null, ms: 0, aprobacion: data })
      return respuestaPendiente(data)
    }

    const empezo = Date.now()
    const texto = await ejecutarSinRegistro(nombre, argumentos)
    const fallo = errorDelResultado(texto)
    await registrar({ herramienta: nombre, argumentos: declarados, ok: fallo === null, error: fallo, ms: Date.now() - empezo })
    return texto
  }

  async function ejecutarSinRegistro(
    nombre: string,
    argumentos: Record<string, unknown>,
  ): Promise<string> {
    const h = herramienta(nombre)
    if (!h) return problema(`No existe la herramienta «${nombre}».`)

    /**
     * Los parámetros: los del modelo con el prefijo `p_`, y los fijos desde el
     * contexto. El modelo NUNCA manda un identificador; si intentara mandar
     * `p_company`, no llegaría, porque sólo se copian los parámetros
     * declarados en el esquema de la herramienta.
     */
    const params: Record<string, unknown> = {}
    for (const clave of Object.keys(h.parametros)) {
      // `solo_con_stock` es un filtro de pantalla, no una columna de la RPC: se
      // aplica acá sobre el resultado, no se manda a la base (Fase 166).
      if (clave === 'solo_con_stock') continue
      // `borrador` decide a qué puerta de la API de correo va, no a la base.
      if (clave === 'borrador') continue
      const v = argumentos[clave]
      if (v !== undefined && v !== null && v !== '') params[`p_${clave}`] = v
    }
    for (const fijo of h.fijos ?? []) {
      if (fijo === 'company') params['p_company'] = ctx.companyId
      if (fijo === 'usuario') params['p_usuario'] = ctx.userId
    }

    const faltan = h.obligatorios.filter((o) => params[`p_${o}`] === undefined)
    if (faltan.length > 0) {
      return problema(`Te faltó completar: ${faltan.join(', ')}. Volvé a llamarme con eso.`)
    }

    let datos: unknown
    try {
      const r = await supabase.rpc(h.rpc, params)
      if (r.error) {
        const codigo = (r.error as { code?: string }).code ?? null

        /*
         * El mensaje crudo va al LOG, no al modelo.
         *
         * Al modelo no le sirve «column order_number does not exist» y además
         * es información de adentro. Pero a quien mantiene esto le sirve
         * muchísimo: es la diferencia entre enterarse de que una herramienta
         * está rota y que el agente la siga llamando en silencio durante
         * semanas. Va con el nombre y el código para poder buscarlo.
         */
        console.error(`asistente: ${nombre} → ${h.rpc} falló [${codigo ?? 'sin código'}] ${r.error.message}`)

        // Y al modelo le va una INSTRUCCIÓN según el tipo de fallo: reintentar
        // sirve con parámetros mal escritos y sólo quema presupuesto con una
        // herramienta rota. Ver `errores.ts`.
        return problema(instruccionParaElModelo(clasificarFallo(codigo), nombre))
      }
      datos = r.data
    } catch {
      return problema('No pude consultar la base en este momento.')
    }

    // «Con stock»: se descartan los que no tienen disponible, ANTES de cosechar
    // las tarjetas y de recortar para el modelo. Así «¿hay puntas PH2 con
    // stock?» no devuelve, ni en texto ni en tarjetas, las que están en cero
    // (Fase 166). El modelo lo pide con `solo_con_stock: true`.
    if (nombre === 'buscar_productos' && argumentos['solo_con_stock'] === true) {
      datos = soloConStock(datos)
    }

    // Enviar por correo (Fase 244): la base arma el correo —cuenta, para,
    // asunto, texto— y acá se manda por la API de correo del ERP, con la
    // sesión de quien pregunta. Es la misma puerta que usa la pantalla.
    const borrador = argumentos['borrador'] === true
    if (nombre === 'enviar_documento') datos = await enviarCorreo(datos, ctx.token, false)
    if (nombre === 'enviar_email') datos = await enviarCorreo(datos, ctx.token, borrador)
    if (nombre === 'responder_email') datos = await responderCorreo(datos, ctx.token, borrador)
    // WhatsApp (Fase 245): por `whatsapp-send-message`, la única puerta por la
    // que sale uno, que vuelve a validar rol, cuenta y ventana de 24 h.
    if (nombre === 'enviar_whatsapp') datos = await enviarWhatsapp(datos, ctx.token)
    // Fotos (Fase 248): la base resolvió los SKU; acá se bajan, se suben y se registran.
    if (nombre === 'agregar_fotos') datos = await cargarFotos(datos, supabase, ctx.companyId)

    // El borrador se guarda entero para la pantalla, antes de recortarlo
    // para el modelo.
    if (bandeja && nombre === 'preparar_cotizacion') bandeja.propuesta = datos ?? null

    /*
     * Y los productos que la herramienta haya nombrado, para las tarjetas.
     * También ANTES del recorte: si la respuesta se corta por `MAX_TEXTO`, el
     * modelo ve menos, pero la pantalla ya tiene las filas enteras.
     */
    // `stock_actual`, no `stock`: el id de la herramienta es el del catálogo
    // de `herramientas.ts`, y el nombre corto nunca habría enganchado.
    if (bandeja && (nombre === 'buscar_productos' || nombre === 'stock_actual')) {
      if (bandeja.productos.length < MAX_PRODUCTOS) {
        cosecharProductos(datos, bandeja.productos)
        bandeja.productos.length = Math.min(bandeja.productos.length, MAX_PRODUCTOS)
      }
    }

    // Y los correos, por lo mismo (Fase 69).
    if (bandeja && (nombre === 'buscar_emails' || nombre === 'resumen_del_dia') && bandeja.correos.length < MAX_CORREOS) {
      cosecharCorreos(datos, bandeja.correos)
      bandeja.correos.length = Math.min(bandeja.correos.length, MAX_CORREOS)
    }

    /*
     * Una cotización de 82 renglones no entra en 12.000 caracteres (Fase 243),
     * y recortarla a la mitad deja al modelo creyendo que tiene 40. Las de
     * cotizar llevan su propio tope, más alto.
     */
    const tope =
      nombre === 'preparar_cotizacion' || nombre === 'crear_cotizacion' ? MAX_TEXTO_COTIZACION : MAX_TEXTO
    const texto = JSON.stringify(datos ?? null)
    return texto.length <= tope
      ? texto
      : `${texto.slice(0, tope)}\n[…cortado: pedí menos filas con «limite»]`
  }
}
