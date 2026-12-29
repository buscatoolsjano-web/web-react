import { getEnv } from '@/lib/env'
import { supabase } from '@/services/supabase/client'

/**
 * El asistente: la única puerta desde el navegador (Fase 31 · E4).
 *
 * Acá no hay lógica de agentes, ni prompts, ni claves. Todo eso vive en la
 * Edge Function, y es a propósito: en la web vieja las claves de OpenAI y
 * Anthropic se guardaban en `localStorage` y el token del proxy estaba escrito
 * en el JavaScript público. Desde este lado sólo se manda la conversación.
 */

/** Un mensaje de la charla. Los dos únicos roles que viajan. */
export interface MensajeChat {
  rol: 'usuario' | 'agente'
  texto: string
}

/** Un paso de lo que hizo el asistente, para poder mostrarlo. */
export interface PasoAsistente {
  agente: string
  tipo: 'herramienta' | 'consulta'
  nombre: string
}

/** Un renglón del borrador que armó el asistente. */
export interface LineaPropuesta {
  n: number
  /** Lo que pidió la persona, tal cual. */
  pidio: string
  cantidad: number
  resuelto: boolean
  productId?: string
  sku?: string
  nombre?: string
  precio?: number
  /** «último a este cliente» o «lista». No es lo mismo para quien revisa. */
  origenPrecio?: string
  /** El descuento del renglón, en por ciento (Fase 243). */
  descuento?: number
  disponible?: number
  /** Por qué no se pudo resolver. */
  nota?: string
}

/**
 * El borrador de cotización que armó el asistente.
 *
 * Viaja ESTRUCTURADO, aparte del texto: la pantalla no lo saca de la prosa del
 * modelo. Y nada de esto está creado todavía — se crea con el botón.
 */
export interface PropuestaCotizacion {
  listoParaConfirmar: boolean
  clienteId: string
  clienteNombre: string
  moneda: string
  lineas: LineaPropuesta[]
  sinResolver: number
  total: number
}

/**
 * Un producto que el asistente nombró en su respuesta (Fase 40).
 *
 * Viaja ESTRUCTURADO por el mismo canal que el borrador, no sacado del texto:
 * la pantalla dibuja una tarjeta con sus botones y no tiene que adivinar dónde
 * terminaba el SKU dentro de una frase.
 *
 * No trae el id del producto, a propósito: «Ver» va a `/catalogo/:sku`, que no
 * lo necesita, y para «Agregar» se resuelve el id de todos los SKU juntos en
 * una sola consulta. Mandar el uuid de cada producto a través del modelo sería
 * pagar tokens por un dato que la pantalla puede averiguar sola.
 */
export interface ProductoNombrado {
  sku: string
  nombre: string
  precio: number | null
  moneda: string | null
  disponible: number | null
}

/**
 * Lo mínimo para dibujar la tarjeta de un correo y poder abrirlo (Fase 69).
 *
 * El `id` es el del hilo: con él la tarjeta enlaza a `/emails/:id`. Viaja por
 * acá y no por el texto, igual que el SKU de un producto, para que el botón no
 * dependa de que el modelo haya escrito un uuid sin equivocarse.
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

export interface RespuestaAsistente {
  texto: string
  pasos: PasoAsistente[]
  /** Cuántas veces se llamó al modelo. Es lo que costó la consulta. */
  llamadas: number
  /** Si se tocó un tope, cuál. */
  corte: 'ninguno' | 'vueltas' | 'presupuesto'
  /** El borrador, si el asistente armó uno en esta vuelta. */
  propuesta: PropuestaCotizacion | null
  /** Los productos que nombró, para las tarjetas. Vacío si no nombró ninguno. */
  productos: ProductoNombrado[]
  /** Los correos que nombró, por lo mismo. */
  correos: CorreoNombrado[]
}

export interface AgenteDisponible {
  id: string
  titulo: string
  paraQue: string
}

export interface EstadoAsistente {
  proveedor: string
  /** `false` cuando está desplegado pero sin proveedor real configurado. */
  listo: boolean
  agentes: AgenteDisponible[]
}

export class FalloAsistente extends Error {
  constructor(
    readonly motivo: string,
    mensaje: string,
  ) {
    super(mensaje)
    this.name = 'FalloAsistente'
  }
}

const cadena = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Número, comprobando el tipo. La base manda los importes como texto. */
const numero = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * El motivo y el mensaje vienen en el CUERPO, no en el error.
 *
 * `functions.invoke` trata cualquier respuesta no-2xx como un fallo y deja el
 * `Response` en `error.context`; su `.message` es genérico. Sin leer el
 * cuerpo, «Se alcanzó el límite del proveedor» se vería como «Edge Function
 * returned a non-2xx status code», que no ayuda a nadie.
 */
export async function fallo(error: Error): Promise<never> {
  const ctx = (error as { context?: unknown }).context
  if (ctx instanceof Response) {
    const cuerpo: unknown = await ctx.json().catch(() => null)
    const e = (cuerpo as { error?: { motivo?: unknown; mensaje?: unknown } } | null)?.error
    if (typeof e?.mensaje === 'string') {
      throw new FalloAsistente(typeof e.motivo === 'string' ? e.motivo : 'error', e.mensaje)
    }
    if (ctx.status === 404) {
      throw new FalloAsistente(
        'sin_desplegar',
        'El asistente todavía no está disponible: falta desplegar su función.',
      )
    }
  }
  throw new FalloAsistente('error', `No pude consultar al asistente: ${error.message}`)
}

/**
 * Preguntarle al asistente.
 *
 * Se manda la conversación entera y no sólo el último mensaje: los agentes no
 * guardan estado entre llamadas, así que el hilo ES el contexto. La función
 * recorta a los últimos mensajes del lado del servidor.
 */
export async function preguntar(params: {
  companyId: string
  mensajes: readonly MensajeChat[]
  /** Con cuál arrancar. Vacío: el general, que deriva. */
  agente?: string | null
  /** La charla a la que pertenece: ata las preguntas entre sí en el historial. */
  conversacion?: string
}): Promise<RespuestaAsistente> {
  const r: { data: unknown; error: Error | null } = await supabase.functions.invoke<unknown>(
    'asistente',
    {
      body: {
        companyId: params.companyId,
        mensajes: params.mensajes,
        agente: params.agente ?? null,
        conversacion: params.conversacion ?? null,
        // En qué pantalla está, para que «¿cómo hago esto?» se entienda.
        pantalla: window.location.pathname,
      },
    },
  )
  if (r.error) await fallo(r.error)

  const o = (r.data ?? {}) as Record<string, unknown>
  const pasos = Array.isArray(o['pasos']) ? o['pasos'] : []
  return {
    texto: cadena(o['texto']),
    pasos: pasos.map((p) => {
      const x = (p ?? {}) as Record<string, unknown>
      return {
        agente: cadena(x['agente']),
        tipo: x['tipo'] === 'consulta' ? 'consulta' : 'herramienta',
        nombre: cadena(x['nombre']),
      }
    }),
    llamadas: typeof o['llamadas'] === 'number' ? o['llamadas'] : 0,
    corte: o['corte'] === 'vueltas' || o['corte'] === 'presupuesto' ? o['corte'] : 'ninguno',
    propuesta: leerPropuesta(o['propuesta']),
    productos: leerProductos(o['productos']),
    correos: leerCorreos(o['correos']),
  }
}

/**
 * Los productos nombrados, comprobando los tipos en vez de confiar.
 *
 * Una fila sin SKU se descarta: el SKU es la identidad y sin él la tarjeta no
 * puede ni enlazar ni agregar. Es preferible mostrar una tarjeta menos que una
 * que no hace nada.
 */
export function leerProductos(v: unknown): ProductoNombrado[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((p) => {
    if (typeof p !== 'object' || p === null) return []
    const o = p as Record<string, unknown>
    const sku = cadena(o['sku'])
    if (sku === '') return []
    const num = (x: unknown): number | null => {
      if (x === null || x === undefined) return null
      const n = Number(x)
      return Number.isFinite(n) ? n : null
    }
    return [{
      sku,
      nombre: cadena(o['nombre']) || sku,
      precio: num(o['precio']),
      moneda: cadena(o['moneda']) || null,
      disponible: num(o['disponible']),
    }]
  })
}

/**
 * Los correos nombrados, por lo mismo (Fase 69).
 *
 * Una fila sin `id` se descarta: sin él la tarjeta no puede abrir el hilo, y
 * una tarjeta cuyo único botón no lleva a ningún lado es peor que no estar.
 */
function leerCorreos(v: unknown): CorreoNombrado[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((c) => {
    if (typeof c !== 'object' || c === null) return []
    const o = c as Record<string, unknown>
    const id = cadena(o['id'])
    if (id === '') return []
    const opcional = (x: unknown): string | null => cadena(x) || null
    return [{
      id,
      asunto: cadena(o['asunto']) || '(sin asunto)',
      de: opcional(o['de']),
      fecha: opcional(o['fecha']),
      sinLeer: o['sinLeer'] === true,
      adjuntos: o['adjuntos'] === true,
      asignadoA: opcional(o['asignadoA']),
      cliente: opcional(o['cliente']),
    }]
  })
}

/**
 * El borrador, comprobando los tipos en vez de confiar.
 *
 * La forma viene de la base a través de la función, así que es conocida; se
 * valida igual porque lo que se hace con esto es CREAR una cotización, y un
 * campo mal leído ahí no da un cartel feo: da un documento equivocado.
 */
function leerPropuesta(v: unknown): PropuestaCotizacion | null {
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  const cli = (typeof o['cliente'] === 'object' && o['cliente'] !== null
    ? o['cliente']
    : {}) as Record<string, unknown>
  const clienteId = cadena(cli['id'])
  if (clienteId === '') return null

  /* Sólo los renglones de verdad: la base llegó a mandar `{}` sueltos entre
     los renglones, que se dibujaban como «» × 0 (2026-12-17). */
  const lineas = (Array.isArray(o['lineas']) ? o['lineas'] : []).filter(
    (l): l is Record<string, unknown> => typeof l === 'object' && l !== null && typeof (l as Record<string, unknown>)['resuelto'] === 'boolean',
  )
  return {
    listoParaConfirmar: o['listo_para_confirmar'] === true,
    clienteId,
    clienteNombre: cadena(cli['nombre']),
    moneda: cadena(o['moneda']) || 'USD',
    sinResolver: numero(o['sin_resolver']),
    total: numero(o['total']),
    lineas: lineas.map((l): LineaPropuesta => {
      const x = l
      const base = {
        n: numero(x['n']),
        pidio: cadena(x['pidio']),
        cantidad: numero(x['cantidad']),
        resuelto: x['resuelto'] === true,
      }
      return x['resuelto'] === true
        ? {
            ...base,
            productId: cadena(x['product_id']),
            sku: cadena(x['sku']),
            nombre: cadena(x['nombre']),
            precio: numero(x['precio']),
            origenPrecio: cadena(x['origen_precio']),
            descuento: numero(x['descuento']),
            disponible: numero(x['disponible']),
          }
        : { ...base, nota: cadena(x['nota']) }
    }),
  }
}

/** Un documento adjuntado, ya pasado a texto. */
export interface Adjunto {
  nombre: string
  paginas: number | null
  /** `true` si el documento era más largo que lo que entra en una consulta. */
  recortado: boolean
  texto: string
}

/**
 * Lo que va pasando mientras el asistente trabaja (Fase 65).
 *
 * `turno` es el que impide que la pantalla mienta: cada vez que un agente
 * arranca una vuelta nueva, lo que venía escribiendo ya no vale. Sin ese
 * aviso, un agente que empieza a redactar y después decide usar una
 * herramienta dejaría medio párrafo colgado que nunca fue la respuesta.
 */
/** Los documentos a los que la pantalla puede ir. Los de `buscar_documentos`. */
export type TipoDocumento =
  | 'cotizacion'
  | 'pedido'
  | 'remito'
  | 'factura'
  | 'pedido_compra'
  | 'recepcion'
  | 'factura_proveedor'

/** Adónde llevar la pantalla después de un paso (ver `supabase/functions/asistente/pantalla.ts`). */
export type Destino =
  | { tipo: 'producto'; sku: string }
  | { tipo: 'documento'; doc: TipoDocumento; numero: string; id?: string }

export type DetallePaso = Record<string, string | number | boolean>

export type AvisoEnVivo =
  | { tipo: 'turno' }
  | { tipo: 'delta'; texto: string }
  | {
      tipo: 'paso'
      clase: 'herramienta' | 'consulta'
      nombre: string
      /** Correlativo dentro de la consulta: `hecho` lo usa para cerrar este paso. */
      id?: number
      agente?: string
      detalle?: DetallePaso
    }
  | { tipo: 'hecho'; id: number; resumen: string; error: boolean; destino: Destino | null }

const DOCUMENTOS: readonly string[] = [
  'cotizacion',
  'pedido',
  'remito',
  'factura',
  'pedido_compra',
  'recepcion',
  'factura_proveedor',
]

/** El destino que manda el servidor, validado: uno raro se ignora. */
export function leerDestino(v: unknown): Destino | null {
  if (v === null || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o['tipo'] === 'producto' && typeof o['sku'] === 'string' && o['sku'] !== '') {
    return { tipo: 'producto', sku: o['sku'] }
  }
  if (
    o['tipo'] === 'documento' &&
    typeof o['doc'] === 'string' &&
    DOCUMENTOS.includes(o['doc']) &&
    typeof o['numero'] === 'string' &&
    o['numero'] !== ''
  ) {
    const doc = o['doc'] as TipoDocumento
    return typeof o['id'] === 'string' && o['id'] !== ''
      ? { tipo: 'documento', doc, numero: o['numero'], id: o['id'] }
      : { tipo: 'documento', doc, numero: o['numero'] }
  }
  return null
}

export function leerDetalle(v: unknown): DetallePaso {
  const d: DetallePaso = {}
  if (v === null || typeof v !== 'object') return d
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') d[k] = x
  }
  return d
}

/** Lo que el servidor manda en el evento `fin`: lo mismo que el JSON de antes. */
function leerRespuesta(o: Record<string, unknown>): RespuestaAsistente {
  const pasos = Array.isArray(o['pasos']) ? o['pasos'] : []
  return {
    texto: cadena(o['texto']),
    pasos: pasos.map((p) => {
      const x = (p ?? {}) as Record<string, unknown>
      return {
        agente: cadena(x['agente']),
        tipo: x['tipo'] === 'consulta' ? 'consulta' : 'herramienta',
        nombre: cadena(x['nombre']),
      }
    }),
    llamadas: typeof o['llamadas'] === 'number' ? o['llamadas'] : 0,
    corte: o['corte'] === 'vueltas' || o['corte'] === 'presupuesto' ? o['corte'] : 'ninguno',
    propuesta: leerPropuesta(o['propuesta']),
    productos: leerProductos(o['productos']),
    correos: leerCorreos(o['correos']),
  }
}

/**
 * Preguntar y que vaya contando (Fase 65).
 *
 * POR QUÉ `fetch` A MANO Y NO `functions.invoke`. El SDK resuelve la promesa
 * con el cuerpo entero: para leer un stream hay que quedarse con el
 * `Response`, y eso no lo expone. El token sale de la misma sesión que usa el
 * SDK, así que la autorización no cambia.
 *
 * EL TEXTO BUENO ES EL DEL FINAL, no la suma de los deltas. Los deltas son
 * para que se vea algo mientras tanto; el evento `fin` trae el texto
 * autoritativo, los productos y el borrador. Si el stream mostró algo raro a
 * mitad de camino, el estado final igual queda bien.
 *
 * SI NO HAY STREAM, NO SE ROMPE. Si el servidor contesta JSON —porque es una
 * versión vieja, o porque algo en el medio no deja pasar `text/event-stream`—
 * se lee como antes y se devuelve lo mismo. La única diferencia es que no
 * hubo avisos.
 */
export async function preguntarEnVivo(
  params: {
    companyId: string
    mensajes: readonly MensajeChat[]
    agente?: string | null
    /** La charla a la que pertenece: ata las preguntas entre sí en el historial. */
    conversacion?: string
  },
  avisar: (a: AvisoEnVivo) => void,
): Promise<RespuestaAsistente> {
  const { data: sesion } = await supabase.auth.getSession()
  const token = sesion.session?.access_token
  if (!token) throw new FalloAsistente('sin_sesion', 'Se cerró la sesión. Volvé a entrar.')

  const env = getEnv()
  let r: Response
  try {
    r = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/asistente`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: env.VITE_SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        companyId: params.companyId,
        mensajes: params.mensajes,
        agente: params.agente ?? null,
        conversacion: params.conversacion ?? null,
        // En qué pantalla está, para que «¿cómo hago esto?» se entienda.
        pantalla: window.location.pathname,
      }),
    })
  } catch {
    throw new FalloAsistente('caido', 'No pude consultar al asistente: no hay conexión.')
  }

  if (!r.ok) {
    const cuerpo: unknown = await r.json().catch(() => null)
    const e = (cuerpo as { error?: { motivo?: unknown; mensaje?: unknown } } | null)?.error
    throw new FalloAsistente(
      typeof e?.motivo === 'string' ? e.motivo : 'error',
      typeof e?.mensaje === 'string'
        ? e.mensaje
        : r.status === 404
          ? 'El asistente todavía no está disponible: falta desplegar su función.'
          : 'No pude consultar al asistente.',
    )
  }

  // Contestó de una sola vez: se lee como siempre.
  if (!(r.headers.get('content-type') ?? '').includes('text/event-stream')) {
    return leerRespuesta(((await r.json()) ?? {}) as Record<string, unknown>)
  }

  const lector = r.body?.getReader()
  if (!lector) throw new FalloAsistente('caido', 'El asistente no mandó nada.')

  const decodificador = new TextDecoder()
  let resto = ''

  /**
   * Un cuadro de SSE: `event: <nombre>` y `data: <json>`, separados por una
   * línea en blanco.
   *
   * DEVUELVE el desenlace en vez de guardarlo en una variable de afuera. Con
   * la versión que asignaba a un `let` del closure, TypeScript llegaba al
   * `throw` de abajo creyendo que la variable seguía en `null` —su análisis
   * de flujo no sigue una asignación hecha dentro de una función anidada— y
   * el tipo terminaba en `never`. Devolviendo, el flujo es el que se ve.
   */
  const procesar = (
    cuadro: string,
  ): { fin: RespuestaAsistente } | { fallo: FalloAsistente } | null => {
    let evento = 'message'
    const datos: string[] = []
    for (const linea of cuadro.split('\n')) {
      if (linea.startsWith('event:')) evento = linea.slice(6).trim()
      else if (linea.startsWith('data:')) datos.push(linea.slice(5).trim())
    }
    if (datos.length === 0) return null
    let o: Record<string, unknown>
    try {
      o = JSON.parse(datos.join('\n')) as Record<string, unknown>
    } catch {
      return null
    }

    if (evento === 'delta') avisar({ tipo: 'delta', texto: cadena(o['texto']) })
    else if (evento === 'turno') avisar({ tipo: 'turno' })
    else if (evento === 'paso') {
      avisar({
        tipo: 'paso',
        clase: o['clase'] === 'consulta' ? 'consulta' : 'herramienta',
        nombre: cadena(o['nombre']),
        id: typeof o['id'] === 'number' ? o['id'] : 0,
        agente: cadena(o['agente']),
        detalle: leerDetalle(o['detalle']),
      })
    } else if (evento === 'hecho') {
      avisar({
        tipo: 'hecho',
        id: typeof o['id'] === 'number' ? o['id'] : 0,
        resumen: cadena(o['resumen']),
        error: o['error'] === true,
        destino: leerDestino(o['destino']),
      })
    } else if (evento === 'fin') return { fin: leerRespuesta(o) }
    else if (evento === 'error') {
      return {
        fallo: new FalloAsistente(
          cadena(o['motivo']) || 'error',
          cadena(o['mensaje']) || 'No pude responder.',
        ),
      }
    }
    return null
  }

  let desenlace: { fin: RespuestaAsistente } | { fallo: FalloAsistente } | null = null
  for (;;) {
    const { done, value } = await lector.read()
    if (done) break
    resto += decodificador.decode(value, { stream: true })
    // Los cuadros se separan con una línea en blanco, y un cuadro puede venir
    // partido entre dos lecturas: por eso se guarda el resto.
    const partes = resto.split('\n\n')
    resto = partes.pop() ?? ''
    for (const p of partes) if (p.trim() !== '') desenlace = procesar(p) ?? desenlace
  }
  if (resto.trim() !== '') desenlace = procesar(resto) ?? desenlace

  if (desenlace === null) {
    // Llegó el fin del stream sin `fin` ni `error`: se cortó a mitad. Se dice
    // así, en vez de devolver una respuesta vacía que parezca una respuesta.
    throw new FalloAsistente('caido', 'Se cortó la respuesta antes de terminar. Probá de nuevo.')
  }
  if ('fallo' in desenlace) throw desenlace.fallo
  return desenlace.fin
}

/**
 * Sacarle el texto a un PDF para poder preguntar SOBRE él (Fase 36 · E3).
 *
 * El archivo no se guarda en ningún lado: se lee, se devuelve el texto y se
 * termina. Lo que después viaja al asistente es ese texto dentro de la
 * pregunta, así que los agentes no se enteran de que hubo un adjunto — para
 * ellos es una consulta más larga.
 *
 * Eso tiene una consecuencia buena: no hubo que tocar el bucle de agentes ni
 * las herramientas. Y una limitación honesta: si el PDF es una foto escaneada,
 * no hay texto que sacar y se dice.
 */
export async function leerAdjunto(archivo: File): Promise<Adjunto> {
  const cuerpo = new FormData()
  cuerpo.append('archivo', archivo)

  const r: { data: unknown; error: Error | null } = await supabase.functions.invoke<unknown>(
    'asistente',
    { body: cuerpo },
  )
  if (r.error) await fallo(r.error)

  const o = (r.data ?? {}) as Record<string, unknown>
  return {
    nombre: cadena(o['nombre']) || archivo.name,
    paginas: typeof o['paginas'] === 'number' ? o['paginas'] : null,
    recortado: o['recortado'] === true,
    texto: cadena(o['texto']),
  }
}

/**
 * Pasar un audio a texto (Fase 36 · E2).
 *
 * Lo transcripto vuelve al cuadro de texto y NO se manda solo. La
 * transcripción se equivoca con los SKU —«SP punto dos mil ocho» sale de diez
 * maneras— y una consulta armada sobre una referencia mal oída devuelve el
 * producto equivocado con total aplomo. Leerlo antes de enviar cuesta un
 * segundo.
 */
export async function transcribir(audio: Blob): Promise<string> {
  const cuerpo = new FormData()
  cuerpo.append('audio', audio, 'consulta.webm')

  const r: { data: unknown; error: Error | null } = await supabase.functions.invoke<unknown>(
    'asistente',
    { body: cuerpo },
  )
  if (r.error) await fallo(r.error)

  const o = (r.data ?? {}) as Record<string, unknown>
  return cadena(o['texto'])
}

/**
 * En qué estado está el asistente.
 *
 * Existe para que el cartel de la pantalla diga la verdad. Uno que anuncia
 * «IA activa» cuando el proveedor está en `falso` es peor que no tener
 * cartel: manda a probar y a no entender por qué contesta siempre lo mismo.
 *
 * Si la función no responde, se asume que NO está lista. Ante la duda, el
 * cartel se calla.
 */
export async function estadoAsistente(): Promise<EstadoAsistente> {
  try {
    const r: { data: unknown; error: Error | null } = await supabase.functions.invoke<unknown>(
      'asistente',
      { method: 'GET' },
    )
    if (r.error) return { proveedor: 'desconocido', listo: false, agentes: [] }
    const o = (r.data ?? {}) as Record<string, unknown>
    const agentes = Array.isArray(o['agentes']) ? o['agentes'] : []
    return {
      proveedor: cadena(o['proveedor']) || 'desconocido',
      listo: o['listo'] === true,
      agentes: agentes.map((a) => {
        const x = (a ?? {}) as Record<string, unknown>
        return { id: cadena(x['id']), titulo: cadena(x['titulo']), paraQue: cadena(x['paraQue']) }
      }),
    }
  } catch {
    return { proveedor: 'desconocido', listo: false, agentes: [] }
  }
}
