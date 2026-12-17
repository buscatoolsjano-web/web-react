/**
 * El proveedor de IA del asistente. SÓLO servidor (Deno) — Fase 31 · E3.
 *
 * La clave vive en los secrets de la Edge Function y no sale de acá: no se
 * devuelve, no se registra y no aparece en ningún mensaje de error.
 *
 *   ASISTENTE_IA_PROVIDER = anthropic | openai | falso   (sólo el asistente)
 *   IA_PROVIDER   = openai | falso        (default: falso)
 *
 * `ASISTENTE_IA_PROVIDER` existe porque los secrets son de TODO el proyecto:
 * la lectura de órdenes de compra, la de imágenes de clientes y WhatsApp miran
 * `IA_PROVIDER` y sólo saben hablar con OpenAI. Cambiar ése para pasar el
 * asistente a Claude las apagaría a las tres.
 *
 * Con Claude:
 *   ANTHROPIC_API_KEY  = …
 *   IA_MODELO_CLAUDE   = claude-opus-5-5          (default)
 *   IA_ESFUERZO_CLAUDE = low | medium | high      (default: medium)
 *   OPENAI_API_KEY = …
 *   IA_MODELO     = gpt-5.6-luna          (default)
 *   IA_ESFUERZO   = none | low | medium   (default: low)
 *
 * **El default es `falso` a propósito.** Una función desplegada sin configurar
 * no manda los datos de nadie a un tercero, y además deja probar la pantalla
 * entera —el chat, la traza, las derivaciones— sin gastar un peso.
 *
 * Es el mismo patrón que `importar-oc` y `whatsapp-ai-analyze`, y es
 * deliberado: la web vieja mandaba TODO a un Cloudflare Worker autenticado con
 * un token fijo escrito en el JavaScript público de un repositorio público.
 * Cualquiera que abriera el código podía gastar la cuenta de OpenAI.
 */
import OpenAI from 'npm:openai@7.17.0'
import Anthropic from 'npm:@anthropic-ai/sdk@1.21.0'
import { agente } from './agentes.ts'
import { eventoDelBloqueWeb } from './pantalla.ts'
import { herramientaParaClaude, interpretarClaude, mensajesParaClaude, type BloqueClaude } from './claude.ts'
import type { LlamadaHerramienta, Mensaje, PedidoAlModelo, RespuestaModelo } from './bucle.ts'

const MODELO_POR_DEFECTO = 'gpt-5.6-luna'
const MODELOS = ['gpt-5.6-luna', 'gpt-5.6-terra'] as const
const ESFUERZOS = ['none', 'low', 'medium'] as const
const TIMEOUT_MS = 60_000
const REINTENTOS = 1
const MAX_OUTPUT_TOKENS = 4_000

export class FalloProveedor extends Error {
  constructor(
    readonly motivo: 'sin_configurar' | 'rechazo' | 'limite' | 'caido',
    mensaje: string,
  ) {
    super(mensaje)
    this.name = 'FalloProveedor'
  }
}

export interface Proveedor {
  nombre: string
  listo: boolean
  responder(pedido: PedidoAlModelo): Promise<RespuestaModelo>
}

/**
 * Los mensajes, en la forma que espera la API de respuestas.
 *
 * Cada llamada a herramienta viaja como un ítem propio, y su resultado como
 * otro apareado por `call_id`. Si se pierde el apareo, el proveedor rechaza la
 * conversación entera, así que el `id` que puso el proveedor se conserva tal
 * cual a lo largo del bucle en vez de generar uno nuestro.
 */
function aEntrada(mensajes: readonly Mensaje[]): Record<string, unknown>[] {
  const items: Record<string, unknown>[] = []
  for (const m of mensajes) {
    if (m.rol === 'usuario') {
      items.push({ role: 'user', content: m.texto })
    } else if (m.rol === 'agente') {
      /**
       * Si tenemos lo que devolvió el proveedor, se le devuelve TAL CUAL.
       *
       * Reconstruirlo a mano parece equivalente y no lo es: un modelo que
       * razona emite bloques propios entre la pregunta y la llamada, y esos
       * bloques van apareados con lo que sigue. Rearmando los mensajes se
       * pierden, y la conversación puede volver rechazada por quedar mal
       * apareada. La reconstrucción de abajo queda sólo para los mensajes que
       * vienen del navegador, que nunca pasaron por el proveedor.
       */
      if (m.crudo && m.crudo.length > 0) {
        for (const item of m.crudo) items.push(item as Record<string, unknown>)
        continue
      }
      if (m.texto.trim() !== '') items.push({ role: 'assistant', content: m.texto })
      for (const ll of m.llamadas ?? []) {
        items.push({
          type: 'function_call',
          call_id: ll.id,
          name: ll.nombre,
          arguments: JSON.stringify(ll.argumentos),
        })
      }
    } else {
      items.push({ type: 'function_call_output', call_id: m.id, output: m.texto })
    }
  }
  return items
}

function clasificar(e: unknown): 'rechazo' | 'limite' | 'caido' {
  const status = (e as { status?: number } | null)?.status
  if (status === 401 || status === 403) return 'rechazo'
  if (status === 400 || status === 404 || status === 422) return 'rechazo'
  if (status === 429) return 'limite'
  return 'caido'
}

/**
 * Los argumentos de una llamada, que llegan como TEXTO y pueden venir rotos.
 *
 * Un JSON mal cerrado no puede tumbar la consulta: se devuelve un objeto
 * vacío, la herramienta se queja de que le faltan parámetros, y eso vuelve al
 * modelo como texto para que lo reintente. Es el mismo criterio que en el
 * resto: los fallos se convierten en algo que el modelo pueda leer.
 */
function argumentosDe(crudo: unknown): Record<string, unknown> {
  if (typeof crudo !== 'string' || crudo.trim() === '') return {}
  try {
    const v: unknown = JSON.parse(crudo)
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/**
 * Los agentes que sólo DERIVAN, y por eso no necesitan razonar.
 *
 * El general no tiene herramientas de datos: su única decisión es a cuál de
 * cinco colegas le corresponde la pregunta, y cada colega viene con un texto
 * que dice qué sabe y qué no. Eso es clasificar, no razonar, y el esfuerzo de
 * razonamiento ahí se paga entero en segundos sin cambiar a quién elige.
 *
 * Los especialistas lo conservan: ellos sí encadenan búsquedas, comparan
 * resultados y deciden si insistir con menos palabras antes de decir «no hay».
 */
const DERIVADORES = new Set(['general'])

/** Un ítem de los que devuelve el proveedor, en lo poco que miramos de él. */
interface ItemDeSalida {
  type?: string
  call_id?: string
  id?: string
  name?: string
  arguments?: unknown
  content?: { type?: string; text?: string }[]
}

/**
 * De los ítems del proveedor a lo que entiende el bucle.
 *
 * Está aparte porque ahora hay dos caminos —de una sola vez y en vivo— y la
 * forma de la salida es la misma en los dos. Duplicarla sería duplicar el
 * lugar donde se rompe el apareo de `call_id`.
 */
function interpretar(salida: ItemDeSalida[]): RespuestaModelo {
  const llamadas: LlamadaHerramienta[] = salida
    .filter((o) => o.type === 'function_call' && typeof o.name === 'string')
    .map((o) => ({
      id: o.call_id ?? o.id ?? '',
      nombre: o.name as string,
      argumentos: argumentosDe(o.arguments),
    }))

  const texto = salida
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === 'output_text')
    .map((c) => c.text ?? '')
    .join('')

  // Los ítems se guardan enteros para devolverlos en la vuelta siguiente.
  return { texto, llamadas, crudo: salida as unknown[] }
}

function proveedorOpenAI(cliente: OpenAI, modelo: string, esfuerzo: string): Proveedor {
  const pedir = (pedido: PedidoAlModelo, enVivo: boolean) => ({
    model: modelo,
    instructions: pedido.sistema,
    input: aEntrada(pedido.mensajes),
    tools: pedido.herramientas,
    reasoning: { effort: DERIVADORES.has(pedido.agenteId) ? 'none' : esfuerzo },
    max_output_tokens: MAX_OUTPUT_TOKENS,
    // Lo que se consulta acá son datos de clientes y precios de la
    // empresa: no se guarda del otro lado.
    store: false,
    ...(enVivo ? { stream: true } : {}),
  })

  return {
    nombre: 'openai',
    listo: true,
    async responder(pedido: PedidoAlModelo): Promise<RespuestaModelo> {
      /**
       * EN VIVO (Fase 65), sólo si alguien está escuchando.
       *
       * Se emiten los pedazos de texto a medida que el modelo los escribe,
       * pero el RESULTADO se arma con el `response.completed`, que trae la
       * salida entera —incluidas las llamadas a herramienta y los bloques de
       * razonamiento que hay que devolver apareados—. Acumular los deltas
       * para armar el texto daría lo mismo en el caso feliz y perdería todo
       * lo demás.
       */
      if (pedido.onTexto) {
        const avisar = pedido.onTexto
        let completado: ItemDeSalida[] | null = null
        const terminados: ItemDeSalida[] = []
        try {
          const flujo = (await cliente.responses.create(
            pedir(pedido, true) as unknown as Parameters<typeof cliente.responses.create>[0],
          )) as unknown as AsyncIterable<Record<string, unknown>>

          for await (const ev of flujo) {
            const t = ev['type']
            if (t === 'response.output_text.delta') {
              if (typeof ev['delta'] === 'string' && ev['delta'] !== '') avisar(ev['delta'])
            } else if (t === 'response.output_item.done') {
              // La red de seguridad: ver abajo.
              if (ev['item']) terminados.push(ev['item'] as ItemDeSalida)
            } else if (t === 'response.completed') {
              const r = ev['response'] as { output?: ItemDeSalida[] } | undefined
              completado = r?.output ?? []
            } else if (t === 'error' || t === 'response.failed') {
              throw new FalloProveedor('caido', 'el proveedor cortó la respuesta')
            }
          }
        } catch (e) {
          if (e instanceof FalloProveedor) throw e
          throw new FalloProveedor(clasificar(e), 'el proveedor no respondió')
        }

        /*
         * SI `completed` VINO VACÍO, se arma con los ítems que sí llegaron.
         *
         * Es un modo de fallo conocido de las pasarelas que se meten en el
         * medio: mandan los deltas bien y después un `response.completed` con
         * `output` en cero. Un cliente que arma el resultado sólo de ahí da
         * una respuesta vacía con el texto ya escrito en pantalla, que es la
         * peor combinación posible.
         */
        const salida = completado !== null && completado.length > 0 ? completado : terminados
        return interpretar(salida)
      }

      let respuesta: unknown
      try {
        respuesta = await cliente.responses.create(
          pedir(pedido, false) as unknown as Parameters<typeof cliente.responses.create>[0],
        )
      } catch (e) {
        throw new FalloProveedor(clasificar(e), 'el proveedor no respondió')
      }

      return interpretar(((respuesta ?? {}) as { output?: ItemDeSalida[] }).output ?? [])
    },
  }
}


const MODELO_CLAUDE_POR_DEFECTO = 'claude-opus-5-5'
const MODELOS_CLAUDE = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const
const ESFUERZOS_CLAUDE = ['low', 'medium', 'high'] as const
/** Con pensamiento, una vuelta tarda más que con el otro proveedor. */
const TIMEOUT_CLAUDE_MS = 120_000
const MAX_TOKENS_CLAUDE = 16_000

/**
 * Buscar y leer en internet, para los agentes marcados `web` (Internet).
 *
 * Las corre Anthropic de su lado: no hay código nuestro que baje páginas, y
 * el resultado vuelve en la misma respuesta. Los topes son el techo del gasto
 * por vuelta: cada búsqueda se cobra aparte de los tokens.
 */
const HERRAMIENTAS_WEB: Record<string, unknown>[] = [
  {
    type: 'web_search_20260318',
    name: 'web_search',
    max_uses: 5,
    user_location: { type: 'approximate', country: 'AR', timezone: 'America/Argentina/Buenos_Aires' },
  },
  { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 4, max_content_tokens: 20_000 },
]

/**
 * Cuántas veces se retoma una vuelta que la API pausó (`pause_turn`).
 *
 * Pasa cuando las búsquedas de su lado llegan a su propio límite de pasos: se
 * le devuelve lo que lleva y sigue. Con un tope, para no quedar en un bucle.
 */
const REANUDACIONES = 2

/**
 * Claude, por la API de mensajes.
 *
 * - El pensamiento va siempre (adaptativo); lo que se regula es el esfuerzo.
 *   El agente general sólo deriva, así que va al mínimo.
 * - Caché de prompt automática: dentro de una consulta el bucle reenvía la
 *   conversación entera en cada vuelta, y así esa parte se cobra a precio de
 *   caché en vez de completa.
 * - Si Claude rechaza un pedido por sus filtros de seguridad, la API lo
 *   reintenta sola con otro modelo (`fallbacks`). Haiku no lo admite.
 */
function proveedorClaude(cliente: Anthropic, modelo: string, esfuerzo: string): Proveedor {
  const conReintento = modelo !== 'claude-haiku-5-5'

  const pedir = (pedido: PedidoAlModelo, previo: readonly BloqueClaude[]) => ({
    model: modelo,
    max_tokens: MAX_TOKENS_CLAUDE,
    system: pedido.sistema,
    messages: [
      ...mensajesParaClaude(pedido.mensajes),
      ...(previo.length > 0 ? [{ role: 'assistant', content: previo }] : []),
    ],
    tools: [
      ...pedido.herramientas.map((h) => herramientaParaClaude(h as Record<string, unknown>)),
      ...(agente(pedido.agenteId)?.web ? HERRAMIENTAS_WEB : []),
    ],
    output_config: { effort: DERIVADORES.has(pedido.agenteId) ? 'low' : esfuerzo },
    cache_control: { type: 'ephemeral' },
    ...(conReintento
      ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }
      : {}),
  })

  return {
    nombre: 'anthropic',
    listo: true,
    async responder(pedido: PedidoAlModelo): Promise<RespuestaModelo> {
      let contenido: BloqueClaude[] = []
      let motivo: string | null | undefined = null
      for (let vez = 0; vez <= REANUDACIONES; vez++) {
        let mensaje: { content: BloqueClaude[]; stop_reason?: string | null }
        try {
          const flujo = cliente.beta.messages.stream(
            pedir(pedido, contenido) as unknown as Parameters<typeof cliente.beta.messages.stream>[0],
          )
          if (pedido.onTexto) {
            const avisar = pedido.onTexto
            flujo.on('text', (pedazo: string) => {
              if (pedazo !== '') avisar(pedazo)
            })
          }
          // La búsqueda web corre del lado de Anthropic: se avisa cuando
          // termina cada bloque, que es cuando ya trae la búsqueda entera.
          if (pedido.onServidor) {
            const avisarServidor = pedido.onServidor
            flujo.on('contentBlock', (bloque: unknown) => {
              const e = eventoDelBloqueWeb(bloque)
              if (e) avisarServidor(e)
            })
          }
          mensaje = (await flujo.finalMessage()) as unknown as typeof mensaje
        } catch (e) {
          // Al log va el código y el mensaje de la API («credit balance too
          // low», un parámetro rechazado), que es lo único que dice qué pasó.
          // La clave nunca está en el mensaje.
          const st = (e as { status?: number } | null)?.status ?? 'sin estado'
          console.error(`asistente: Claude falló [${st}] ${String((e as Error)?.message ?? e).slice(0, 400)}`)
          throw new FalloProveedor(clasificar(e), 'el proveedor no respondió')
        }
        // Una vuelta pausada sigue donde quedó: lo nuevo se suma a lo anterior.
        contenido = [...contenido, ...(mensaje.content ?? [])]
        motivo = mensaje.stop_reason
        if (motivo !== 'pause_turn') break
      }
      return interpretarClaude(contenido, motivo)
    },
  }
}

/**
 * El proveedor falso: contesta siempre lo mismo y no llama a nada.
 *
 * No intenta imitar a un modelo. Su trabajo es que la pantalla se pueda armar
 * y probar —que el chat escriba, que la traza se dibuje, que los errores se
 * vean— sin clave y sin gastar. Y que quede CLARÍSIMO que la IA está apagada:
 * un falso que contesta cosas plausibles es una trampa.
 */
const proveedorFalso: Proveedor = {
  nombre: 'falso',
  listo: false,
  responder: () =>
    Promise.resolve({
      texto:
        'La IA está apagada: esta función está desplegada pero sin proveedor configurado. ' +
        'Esto es una respuesta de prueba, no una respuesta de verdad.',
      llamadas: [],
    }),
}

const sinConfigurar = (nombre: string, detalle: string): Proveedor => ({
  nombre,
  listo: false,
  responder: () => Promise.reject(new FalloProveedor('sin_configurar', detalle)),
})

/** El proveedor configurado. Sin configuración: el falso, nunca uno real. */
export function proveedorConfigurado(): Proveedor {
  const nombre = (Deno.env.get('ASISTENTE_IA_PROVIDER') ?? Deno.env.get('IA_PROVIDER') ?? 'falso').trim()
  if (nombre === 'falso') return proveedorFalso
  if (nombre === 'anthropic') return claudeConfigurado()
  if (nombre !== 'openai') return sinConfigurar(nombre, 'proveedor desconocido')

  const clave = Deno.env.get('OPENAI_API_KEY')
  if (!clave) return sinConfigurar('openai', 'falta la clave del proveedor')

  const modelo = (Deno.env.get('IA_MODELO') ?? MODELO_POR_DEFECTO).trim()
  if (!(MODELOS as readonly string[]).includes(modelo)) {
    return sinConfigurar('openai', 'modelo no habilitado')
  }
  const esfuerzo = (Deno.env.get('IA_ESFUERZO') ?? 'low').trim()
  if (!(ESFUERZOS as readonly string[]).includes(esfuerzo)) {
    return sinConfigurar('openai', 'esfuerzo no habilitado')
  }

  return proveedorOpenAI(
    new OpenAI({ apiKey: clave, timeout: TIMEOUT_MS, maxRetries: REINTENTOS }),
    modelo,
    esfuerzo,
  )
}

function claudeConfigurado(): Proveedor {
  const clave = Deno.env.get('ANTHROPIC_API_KEY')
  if (!clave) return sinConfigurar('anthropic', 'falta la clave del proveedor')

  const modelo = (Deno.env.get('IA_MODELO_CLAUDE') ?? MODELO_CLAUDE_POR_DEFECTO).trim()
  if (!(MODELOS_CLAUDE as readonly string[]).includes(modelo)) {
    return sinConfigurar('anthropic', 'modelo no habilitado')
  }
  const esfuerzo = (Deno.env.get('IA_ESFUERZO_CLAUDE') ?? 'medium').trim()
  if (!(ESFUERZOS_CLAUDE as readonly string[]).includes(esfuerzo)) {
    return sinConfigurar('anthropic', 'esfuerzo no habilitado')
  }

  return proveedorClaude(
    new Anthropic({ apiKey: clave, timeout: TIMEOUT_CLAUDE_MS, maxRetries: REINTENTOS }),
    modelo,
    esfuerzo,
  )
}

/** Cuánto audio se acepta. Un minuto y medio de voz entra de sobra. */
export const MAX_BYTES_AUDIO = 8 * 1024 * 1024

/**
 * Pasar un audio a texto (Fase 36 · E2).
 *
 * Existe para poder preguntar hablando, que en un depósito o manejando es la
 * única forma cómoda. Lo transcripto entra al chat **como si se hubiera
 * escrito**: no se manda directo al asistente.
 *
 * Eso último es a propósito. La transcripción se equivoca con los SKU —«SP
 * punto dos mil ocho» puede salir de diez maneras— y una consulta armada sobre
 * una referencia mal oída devuelve el producto equivocado con total aplomo.
 * Verlo escrito antes de enviar cuesta un segundo y evita eso.
 */
export async function transcribir(audio: Blob): Promise<string> {
  const nombre = (Deno.env.get('IA_PROVIDER') ?? 'falso').trim()
  if (nombre === 'falso') {
    throw new FalloProveedor('sin_configurar', 'la transcripción está apagada')
  }
  const clave = Deno.env.get('OPENAI_API_KEY')
  if (!clave) throw new FalloProveedor('sin_configurar', 'falta la clave del proveedor')

  const cuerpo = new FormData()
  cuerpo.append('file', audio, 'consulta.webm')
  cuerpo.append('model', (Deno.env.get('IA_MODELO_AUDIO') ?? 'whisper-1').trim())
  // El idioma se fija: sin esto, un audio corto en castellano rioplatense a
  // veces se transcribe como portugués o italiano.
  cuerpo.append('language', 'es')

  let r: Response
  try {
    r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${clave}` },
      body: cuerpo,
    })
  } catch {
    throw new FalloProveedor('caido', 'el proveedor no respondió')
  }

  if (!r.ok) {
    throw new FalloProveedor(
      r.status === 429 ? 'limite' : r.status === 401 || r.status === 403 ? 'rechazo' : 'caido',
      'el proveedor rechazó el audio',
    )
  }

  const datos: unknown = await r.json().catch(() => null)
  const texto = (datos as { text?: unknown } | null)?.text
  return typeof texto === 'string' ? texto.trim() : ''
}
