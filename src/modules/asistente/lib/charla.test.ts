import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AlOir } from './audioVoz'
import { aBase64, aMuestras } from './audioVoz'
import { empezarCharla, resumenDeCharla, SILENCIO_MS, TOPE_MS, type CharlaEnVivo, type PiezasDeCharla } from './charla'

class SocketFalso {
  readyState = 1
  binaryType = ''
  enviados: Record<string, unknown>[] = []
  cerrado = false
  onopen: (() => void) | null = null
  onmessage: ((e: { data: unknown }) => void) | null = null
  onclose: ((e: { code: number; reason: string }) => void) | null = null
  onerror: null = null
  constructor(readonly url: string) {}
  send(t: string) {
    this.enviados.push(JSON.parse(t) as Record<string, unknown>)
  }
  close() {
    this.cerrado = true
  }
  llega(m: unknown) {
    this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(m)).buffer })
  }
}

const consulta = { texto: '{"disponible":4}', resumen: '1 resultado', error: false, destino: null, detalle: { texto: 'PH2' }, productos: [{ sku: 'SP.PH2', nombre: 'Punta', precio: 1, moneda: 'USD', disponible: 4 }] }

async function abrir(cambios: Partial<PiezasDeCharla> = {}) {
  let socket!: SocketFalso
  let oir!: AlOir
  let sonar!: (s: boolean) => void
  const micro = { cerrar: vi.fn() }
  const parlante = { sonar: vi.fn(() => 2), callar: vi.fn(), cerrar: vi.fn() }
  const estados: CharlaEnVivo[] = []
  const alTurno = vi.fn<PiezasDeCharla['alTurno']>()
  const alFin = vi.fn<PiezasDeCharla['alFin']>()
  const p = {
    companyId: 'c1',
    conversacion: 'v1',
    abrir: vi.fn(() => Promise.resolve({ pase: 'auth_tokens/a b', modelo: 'gemini-live-1' })),
    consultar: vi.fn(() => Promise.resolve(consulta)),
    guardar: vi.fn(() => Promise.resolve()),
    micro: vi.fn((f: AlOir) => {
      oir = f
      return Promise.resolve(micro)
    }),
    parlante: vi.fn((f: (s: boolean) => void) => {
      sonar = f
      return parlante
    }),
    conectar: vi.fn((url: string) => {
      socket = new SocketFalso(url)
      return socket as unknown as WebSocket
    }),
    alCambiar: (c: CharlaEnVivo) => estados.push(c),
    alTurno,
    alDestino: vi.fn(),
    alFin,
    explicar: () => 'No pude abrir la voz.',
    ...cambios,
  }
  const charla = empezarCharla(p)
  await vi.advanceTimersByTimeAsync(0)
  return { p, alTurno, alFin, charla, micro, parlante, estados, socket, oir: (...a: Parameters<AlOir>) => oir(...a), sonar: (s: boolean) => sonar(s) }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('La charla por voz', () => {
  it('no manda audio hasta que Google está listo', async () => {
    const c = await abrir()
    expect(c.socket.url).toContain('BidiGenerateContentConstrained?access_token=auth_tokens%2Fa%20b')
    c.socket.onopen?.()
    expect(c.socket.enviados).toEqual([{ setup: { model: 'models/gemini-live-1' } }])
    c.oir('AAAA', 16000, 0.1)
    expect(c.socket.enviados).toHaveLength(1)
    c.socket.llega({ setupComplete: {} })
    c.oir('AAAA', 48000, 0.1)
    expect(c.socket.enviados[1]).toEqual({ realtimeInput: { audio: { data: 'AAAA', mimeType: 'audio/pcm;rate=48000' } } })
    expect(c.estados.at(-1)?.fase).toBe('escuchando')
    c.charla.colgar()
  })

  it('consulta el ERP, devuelve el dato y guarda el turno una sola vez', async () => {
    const c = await abrir()
    c.socket.llega({ setupComplete: {} })
    c.socket.llega({ serverContent: { inputTranscription: { text: '¿Hay ' } } })
    c.socket.llega({ serverContent: { inputTranscription: { text: 'PH2?' } } })
    c.socket.llega({ toolCall: { functionCalls: [{ id: 'f1', name: 'buscar_productos', args: { texto: 'PH2' } }] } })
    expect(c.estados.at(-1)?.fase).toBe('buscando')
    await vi.advanceTimersByTimeAsync(0)
    expect(c.p.consultar).toHaveBeenCalledWith(expect.objectContaining({ companyId: 'c1', nombre: 'buscar_productos', argumentos: { texto: 'PH2' } }))
    expect(c.socket.enviados.at(-1)).toEqual({
      toolResponse: { functionResponses: [{ id: 'f1', name: 'buscar_productos', response: { result: consulta.texto } }] },
    })
    c.socket.llega({ serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AAAA' } }] }, outputTranscription: { text: 'Sí, cuatro.' } } })
    c.socket.llega({ serverContent: { turnComplete: true } })
    expect(c.alTurno).toHaveBeenCalledTimes(1)
    const t = c.alTurno.mock.calls[0]![0]
    expect(t).toMatchObject({ pregunta: '¿Hay PH2?', respuesta: 'Sí, cuatro.', productos: [{ sku: 'SP.PH2' }], lista: [{ estado: 'hecho', detalle: { texto: 'PH2' } }] })
    // La consulta y lo dicho quedan atados al mismo turno del historial.
    expect(c.p.guardar).toHaveBeenCalledWith({ companyId: 'c1', conversacion: 'v1', turno: t.id, pregunta: '¿Hay PH2?', respuesta: 'Sí, cuatro.' })
    c.charla.colgar()
    expect(c.p.guardar).toHaveBeenCalledTimes(1)
  })

  it('lo de la pantalla lo hace acá, sin ir al servidor, y no pega las frases', async () => {
    const enPantalla = vi.fn((nombre: string) => (nombre === 'abrir_en_pantalla' ? Promise.resolve({ ...consulta, texto: 'Abierto', productos: [] }) : null))
    const c = await abrir({ enPantalla })
    c.socket.llega({ setupComplete: {} })
    c.socket.llega({ serverContent: { outputTranscription: { text: 'Dale.' } } })
    c.socket.llega({ toolCall: { functionCalls: [{ id: 'f1', name: 'abrir_en_pantalla', args: { tipo: 'pedido', referencia: 'PDV1' } }] } })
    await vi.advanceTimersByTimeAsync(0)
    expect(enPantalla).toHaveBeenCalledWith('abrir_en_pantalla', { tipo: 'pedido', referencia: 'PDV1' })
    expect(c.p.consultar).not.toHaveBeenCalled()
    expect(JSON.stringify(c.socket.enviados.at(-1))).toContain('Abierto')
    c.socket.llega({ serverContent: { outputTranscription: { text: 'Ahí la tenés.' }, turnComplete: true } })
    expect(c.alTurno.mock.calls[0]![0].respuesta).toBe('Dale. Ahí la tenés.')
    c.charla.colgar()
  })

  it('si la interrumpen se calla, y lo nuevo es otro turno', async () => {
    const c = await abrir()
    c.socket.llega({ setupComplete: {} })
    c.socket.llega({ serverContent: { inputTranscription: { text: 'uno' }, outputTranscription: { text: 'Bueno, el' } } })
    c.socket.llega({ serverContent: { interrupted: true } })
    expect(c.parlante.callar).toHaveBeenCalled()
    c.socket.llega({ serverContent: { inputTranscription: { text: 'no, dos' } } })
    c.socket.llega({ serverContent: { turnComplete: true } })
    expect(c.alTurno).toHaveBeenCalledTimes(1)
    c.socket.llega({ serverContent: { outputTranscription: { text: 'Dale.' }, turnComplete: true } })
    expect(c.alTurno.mock.calls[1]![0]).toMatchObject({ pregunta: 'no, dos', respuesta: 'Dale.' })
    c.charla.colgar()
  })

  it('una consulta cancelada no se contesta', async () => {
    const c = await abrir()
    c.socket.llega({ setupComplete: {} })
    c.socket.llega({ toolCall: { functionCalls: [{ id: 'f1', name: 'stock_actual', args: {} }] } })
    c.socket.llega({ toolCallCancellation: { ids: ['f1'] } })
    await vi.advanceTimersByTimeAsync(0)
    expect(c.socket.enviados).toEqual([])
    c.charla.colgar()
  })

  it('si el ERP falla, se lo dice en vez de dejarlo inventar', async () => {
    const c = await abrir({ consultar: () => Promise.reject(new Error('x')) })
    c.socket.llega({ setupComplete: {} })
    c.socket.llega({ toolCall: { functionCalls: [{ id: 'f1', name: 'stock_actual' }] } })
    await vi.advanceTimersByTimeAsync(0)
    expect(JSON.stringify(c.socket.enviados)).toContain('no inventes')
    c.charla.colgar()
  })

  it('se corta sola al minuto de silencio, pero no mientras habla', async () => {
    const c = await abrir()
    c.socket.llega({ setupComplete: {} })
    c.sonar(true)
    await vi.advanceTimersByTimeAsync(SILENCIO_MS * 2)
    expect(c.alFin).not.toHaveBeenCalled()
    c.sonar(false)
    await vi.advanceTimersByTimeAsync(SILENCIO_MS + 2_000)
    expect(c.alFin).toHaveBeenCalledTimes(1)
    expect(c.alFin.mock.calls[0]![0]).toMatchObject({ motivo: expect.stringContaining('nadie hablaba') as string })
    expect(c.micro.cerrar).toHaveBeenCalled()
    expect(c.parlante.cerrar).toHaveBeenCalled()
    expect(c.socket.cerrado).toBe(true)
  })

  it('tiene un tope aunque no paren de hablar', async () => {
    const c = await abrir()
    c.socket.llega({ setupComplete: {} })
    c.sonar(true)
    await vi.advanceTimersByTimeAsync(TOPE_MS + 2_000)
    expect(c.alFin.mock.calls[0]![0]).toMatchObject({ motivo: expect.stringContaining('máximo') as string })
  })

  it('colgar mientras pide permiso no deja el micrófono abierto', async () => {
    let dar!: (m: { cerrar: () => void }) => void
    const cerrar = vi.fn()
    const c = await abrir({ micro: () => new Promise((ok) => (dar = ok)) })
    c.charla.colgar()
    dar({ cerrar })
    await vi.advanceTimersByTimeAsync(0)
    expect(cerrar).toHaveBeenCalled()
    expect(c.p.abrir).not.toHaveBeenCalled()
  })

  it('sin micrófono termina con un motivo, sin pedir el pase', async () => {
    const c = await abrir({ micro: () => Promise.reject(new Error('NotAllowed')) })
    expect(c.alFin).toHaveBeenCalledWith({ motivo: 'No pude abrir la voz.', segundos: 0, dolares: 0 })
    expect(c.p.abrir).not.toHaveBeenCalled()
  })

  it('cuenta lo que costó', async () => {
    const c = await abrir()
    c.socket.llega({ setupComplete: {} })
    c.oir('AAAA', 16000, 60)
    for (let i = 0; i < 30; i++) c.socket.llega({ serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AAAA' } }] } } })
    c.charla.colgar()
    // Un minuto escuchando y uno hablando: 0,005 + 0,018.
    expect(c.alFin.mock.calls[0]![0].dolares).toBeCloseTo(0.023, 5)
    expect(resumenDeCharla({ motivo: null, segundos: 125, dolares: 0.023 })).toBe('Charla de 2 min · US$ 0,02 aprox.')
    expect(resumenDeCharla({ motivo: null, segundos: 20, dolares: 0.001 })).toBe('Charla de 20 s · menos de US$ 0,01')
  })
})

describe('El audio', () => {
  it('pasa de PCM de 16 bits a decimales', () => {
    const pcm = new Int16Array([0, 16384, -16384, -32768])
    expect([...aMuestras(aBase64(new Uint8Array(pcm.buffer)))]).toEqual([0, 0.5, -0.5, -1])
  })
})
