import type { Destino, ProductoNombrado } from '../services/asistente'
import type { ConsultaDeVoz, DichoPorVoz, PaseDeVoz } from '../services/voz'
import type { AlOir, Micro, Parlante } from './audioVoz'
import { aplicar, EN_VIVO_INICIAL, type EstadoEnVivo, type PasoVisto } from './enVivo'

/**
 * Una charla con la voz del Asistente (2026-12-29).
 *
 * Une cuatro cosas: el micrófono, el parlante, la conexión con Google y las
 * consultas al ERP. Todo entra por parámetro, así se prueba sin nada de eso.
 *
 * SE CORTA SOLA: Google cobra mientras escucha, aunque nadie hable.
 */

export const SILENCIO_MS = 60_000
/** Un minuto antes de que venza el pase. */
export const TOPE_MS = 14 * 60_000

/** Dólares por minuto (Google, 2026-12). Sólo el audio: es un estimado. */
const POR_MINUTO = { escucha: 0.005, habla: 0.018 }

export type FaseVoz = 'conectando' | 'escuchando' | 'buscando' | 'hablando'

export interface CharlaEnVivo {
  fase: FaseVoz
  /** Lo que se va entendiendo y contestando en este turno. */
  pregunta: string
  respuesta: string
}

export interface TurnoDeVoz {
  id: string
  pregunta: string
  respuesta: string
  productos: ProductoNombrado[]
  lista: PasoVisto[]
}

export interface FinDeCharla {
  /** Por qué se cortó, si no fue la persona. */
  motivo: string | null
  segundos: number
  dolares: number
}

export interface PiezasDeCharla {
  companyId: string
  conversacion: string
  abrir: (companyId: string) => Promise<PaseDeVoz>
  consultar: (p: {
    companyId: string
    turno: string
    nombre: string
    argumentos: Record<string, unknown>
  }) => Promise<ConsultaDeVoz>
  /** Lo que se hace en la pantalla, sin ir al servidor. `null`: no es de ésas. */
  enPantalla?: (nombre: string, argumentos: Record<string, unknown>) => Promise<ConsultaDeVoz> | null
  guardar: (p: DichoPorVoz) => Promise<void>
  micro: (alOir: AlOir) => Promise<Micro>
  parlante: (alCambiar: (sonando: boolean) => void) => Parlante
  conectar: (url: string) => WebSocket
  alCambiar: (c: CharlaEnVivo) => void
  alTurno: (t: TurnoDeVoz) => void
  alDestino: (d: Destino) => void
  alFin: (f: FinDeCharla) => void
  /** Un error, dicho para la persona. */
  explicar: (e: unknown) => string
}

export interface Charla {
  colgar: () => void
}

interface MensajeDelServidor {
  setupComplete?: unknown
  serverContent?: {
    modelTurn?: { parts?: { inlineData?: { data?: string } }[] }
    interrupted?: boolean
    turnComplete?: boolean
    inputTranscription?: { text?: string }
    outputTranscription?: { text?: string }
  }
  toolCall?: { functionCalls?: { id?: string; name?: string; args?: Record<string, unknown> }[] }
  toolCallCancellation?: { ids?: string[] }
}

const URL_GOOGLE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained'

function leer(dato: unknown): MensajeDelServidor | null {
  try {
    const t = typeof dato === 'string' ? dato : dato instanceof ArrayBuffer ? new TextDecoder().decode(dato) : ''
    const m: unknown = JSON.parse(t)
    return m !== null && typeof m === 'object' ? m : null
  } catch {
    return null
  }
}

interface EnCurso {
  id: string
  pregunta: string
  respuesta: string
  productos: ProductoNombrado[]
  vivo: EstadoEnVivo
  /** Consultó algo después de lo último que dijo: lo que sigue va separado. */
  aparte: boolean
}

const turnoNuevo = (): EnCurso => ({
  id: crypto.randomUUID(),
  pregunta: '',
  respuesta: '',
  productos: [],
  vivo: EN_VIVO_INICIAL,
  aparte: false,
})

export function empezarCharla(p: PiezasDeCharla): Charla {
  let socket: WebSocket | null = null
  let micro: Micro | null = null
  let lista = false
  let terminada = false
  let sonando = false
  let consultas = 0
  let turno = turnoNuevo()
  const canceladas = new Set<string>()

  let empezo = Date.now()
  let ultimaVoz = Date.now()
  let escuchado = 0
  let hablado = 0

  const fase = (): FaseVoz =>
    !lista ? 'conectando' : sonando ? 'hablando' : consultas > 0 ? 'buscando' : 'escuchando'
  const avisar = () => {
    if (!terminada) p.alCambiar({ fase: fase(), pregunta: turno.pregunta, respuesta: turno.respuesta })
  }
  const activa = () => {
    ultimaVoz = Date.now()
  }

  const parlante = p.parlante((s) => {
    sonando = s
    activa()
    avisar()
  })

  /** Cierra el turno: va a la pantalla y al Historial. */
  const cerrarTurno = () => {
    const t = turno
    turno = turnoNuevo()
    const pregunta = t.pregunta.trim()
    const respuesta = t.respuesta.trim()
    if (pregunta === '' && respuesta === '') return
    p.alTurno({ id: t.id, pregunta, respuesta, productos: t.productos, lista: t.vivo.lista })
    // Si no se pudo guardar, la charla sigue: no es motivo para cortarla.
    p.guardar({ companyId: p.companyId, conversacion: p.conversacion, turno: t.id, pregunta, respuesta }).catch(
      (e: unknown) => console.error('La charla no quedó en el historial', e),
    )
  }

  const terminar = (motivo: string | null) => {
    if (terminada) return
    terminada = true
    clearInterval(reloj)
    micro?.cerrar()
    parlante.cerrar()
    if (socket) {
      socket.onmessage = null
      socket.onclose = null
      socket.onerror = null
      socket.close()
    }
    cerrarTurno()
    p.alFin({
      motivo,
      segundos: lista ? Math.round((Date.now() - empezo) / 1000) : 0,
      dolares: (escuchado / 60) * POR_MINUTO.escucha + (hablado / 60) * POR_MINUTO.habla,
    })
  }

  const reloj = setInterval(() => {
    if (!lista) return
    if (sonando || consultas > 0) activa()
    if (Date.now() - empezo > TOPE_MS) terminar('Llegó al máximo de una charla. Tocá Hablar para seguir.')
    else if (Date.now() - ultimaVoz > SILENCIO_MS) terminar('La corté porque hacía un minuto que nadie hablaba.')
  }, 1_000)

  const mandar = (m: unknown) => {
    if (!terminada && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m))
  }

  const consultar = async (id: string, nombre: string, argumentos: Record<string, unknown>) => {
    const t = turno
    const n = t.vivo.lista.length + 1
    consultas++
    t.aparte = true
    t.vivo = aplicar(t.vivo, { tipo: 'paso', clase: 'herramienta', nombre, id: n, detalle: {} })
    avisar()
    let respuesta: Record<string, unknown>
    try {
      const r = await (p.enPantalla?.(nombre, argumentos) ??
        p.consultar({ companyId: p.companyId, turno: t.id, nombre, argumentos }))
      respuesta = { result: r.texto }
      t.vivo = aplicar(t.vivo, { tipo: 'hecho', id: n, resumen: r.resumen, error: r.error, destino: r.destino })
      t.vivo = { ...t.vivo, lista: t.vivo.lista.map((x) => (x.id === n ? { ...x, detalle: r.detalle } : x)) }
      const ya = new Set(t.productos.map((x) => x.sku))
      t.productos.push(...r.productos.filter((x) => !ya.has(x.sku)))
      if (r.destino && !terminada && !canceladas.has(id)) p.alDestino(r.destino)
    } catch {
      respuesta = { error: 'No pude consultar el ERP. Decilo y no inventes el dato.' }
      t.vivo = aplicar(t.vivo, { tipo: 'hecho', id: n, resumen: 'No se pudo', error: true, destino: null })
    }
    consultas--
    if (!canceladas.has(id)) mandar({ toolResponse: { functionResponses: [{ id, name: nombre, response: respuesta }] } })
    activa()
    avisar()
  }

  const recibir = (dato: unknown) => {
    const m = leer(dato)
    if (!m) return
    if (m.setupComplete !== undefined) {
      lista = true
      empezo = Date.now()
      activa()
    }
    for (const id of m.toolCallCancellation?.ids ?? []) canceladas.add(id)
    for (const f of m.toolCall?.functionCalls ?? []) {
      if (f.id !== undefined && f.name !== undefined) void consultar(f.id, f.name, f.args ?? {})
    }
    const c = m.serverContent
    if (c) {
      const dicho = c.outputTranscription?.text ?? ''
      if (dicho !== '') {
        if (turno.aparte && /\S$/.test(turno.respuesta) && /^\S/.test(dicho)) turno.respuesta += ' '
        turno.aparte = false
        turno.respuesta += dicho
      }
      if (c.interrupted) {
        parlante.callar()
        // Lo que sigue es otra pregunta: lo dicho hasta acá se cierra ya.
        if (turno.respuesta !== '') cerrarTurno()
      } else {
        for (const parte of c.modelTurn?.parts ?? []) {
          if (parte.inlineData?.data) hablado += parlante.sonar(parte.inlineData.data)
        }
      }
      if (c.inputTranscription?.text) {
        turno.pregunta += c.inputTranscription.text
        activa()
      }
      if (c.turnComplete && turno.respuesta !== '') cerrarTurno()
    }
    avisar()
  }

  const arrancar = async () => {
    // Primero el permiso del micrófono: el pase vence al minuto.
    const m = await p.micro((data, frecuencia, segundos) => {
      if (!lista || terminada) return
      escuchado += segundos
      mandar({ realtimeInput: { audio: { data, mimeType: `audio/pcm;rate=${frecuencia}` } } })
    })
    if (terminada) return m.cerrar()
    micro = m
    const { pase, modelo } = await p.abrir(p.companyId)
    if (terminada) return
    socket = p.conectar(`${URL_GOOGLE}?access_token=${encodeURIComponent(pase)}`)
    socket.binaryType = 'arraybuffer'
    // La configuración ya va en el pase; esto sólo abre la charla.
    socket.onopen = () => mandar({ setup: { model: `models/${modelo}` } })
    socket.onmessage = (e: MessageEvent<unknown>) => recibir(e.data)
    socket.onclose = (e) => {
      console.error(`La voz se cortó [${e.code}] ${e.reason}`)
      terminar(lista ? 'Se cortó la conexión. Tocá Hablar para seguir.' : 'No pude conectar la voz. Probá en un rato.')
    }
  }

  avisar()
  arrancar().catch((e: unknown) => {
    console.error('No se pudo abrir la voz', e)
    terminar(p.explicar(e))
  })
  return { colgar: () => terminar(null) }
}

/** «2 min · US$ 0,02 aprox.», para cuando termina. */
export function resumenDeCharla(f: FinDeCharla): string {
  const tiempo = f.segundos < 60 ? `${f.segundos} s` : `${Math.round(f.segundos / 60)} min`
  const costo = f.dolares < 0.01 ? 'menos de US$ 0,01' : `US$ ${f.dolares.toFixed(2).replace('.', ',')} aprox.`
  return `Charla de ${tiempo} · ${costo}`
}
