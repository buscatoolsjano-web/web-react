/**
 * El micrófono y el parlante de la voz en vivo (2026-12-29).
 *
 * Google pide audio crudo —PCM de 16 bits— y contesta igual, a 24 kHz. El
 * navegador trabaja con decimales, así que acá se convierte en los dos sentidos.
 */

const ENTRADA = 16_000
export const SALIDA = 24_000

export function sePuedeHablar(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof WebSocket !== 'undefined' &&
    typeof AudioContext !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined' &&
    navigator.mediaDevices?.getUserMedia !== undefined
  )
}

export function aBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** PCM de 16 bits (el que manda Google) a los decimales del navegador. */
export function aMuestras(base64: string): Float32Array<ArrayBuffer> {
  const crudo = atob(base64)
  const n = crudo.length >> 1
  const m = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const v = crudo.charCodeAt(i * 2) | (crudo.charCodeAt(i * 2 + 1) << 8)
    m[i] = (v >= 0x8000 ? v - 0x10000 : v) / 0x8000
  }
  return m
}

/* Corre en el hilo del audio: junta décimas de segundo y las pasa a PCM. */
const PROCESADOR = `
class Micro extends AudioWorkletProcessor {
  constructor() {
    super()
    this.b = new Int16Array(Math.round(sampleRate / 10))
    this.n = 0
  }
  process(entradas) {
    const c = entradas[0][0]
    if (c) for (let i = 0; i < c.length; i++) {
      const v = Math.max(-1, Math.min(1, c[i]))
      this.b[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff
      if (this.n === this.b.length) {
        const copia = this.b.slice()
        this.port.postMessage(copia.buffer, [copia.buffer])
        this.n = 0
      }
    }
    return true
  }
}
registerProcessor('micro-voz', Micro)
`

export interface Micro {
  cerrar: () => void
}

export type AlOir = (base64: string, frecuencia: number, segundos: number) => void

export class SinMicrofono extends Error {}

export async function abrirMicro(alOir: AlOir): Promise<Micro> {
  let pistas: MediaStream
  try {
    // Sin cancelar el eco, se escucharía a sí mismo y se interrumpiría solo.
    pistas = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    })
  } catch (e) {
    throw new SinMicrofono(
      e instanceof DOMException && e.name === 'NotFoundError'
        ? 'No hay ningún micrófono conectado.'
        : 'El navegador no dejó usar el micrófono. Habilitalo desde el candado de la barra de direcciones.',
    )
  }
  let ctx: AudioContext | null = null
  try {
    ctx = new AudioContext({ sampleRate: ENTRADA })
    let fuente: MediaStreamAudioSourceNode
    try {
      fuente = ctx.createMediaStreamSource(pistas)
    } catch {
      // Firefox no convierte la frecuencia: va la del micrófono, y se la dice.
      void ctx.close()
      ctx = new AudioContext()
      fuente = ctx.createMediaStreamSource(pistas)
    }
    const url = URL.createObjectURL(new Blob([PROCESADOR], { type: 'text/javascript' }))
    try {
      await ctx.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    const nodo = new AudioWorkletNode(ctx, 'micro-voz', { numberOfOutputs: 0 })
    const frecuencia = ctx.sampleRate
    nodo.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      alOir(aBase64(new Uint8Array(e.data)), frecuencia, e.data.byteLength / 2 / frecuencia)
    }
    fuente.connect(nodo)
    await ctx.resume()
    const abierto = ctx
    return {
      cerrar: () => {
        nodo.port.onmessage = null
        pistas.getTracks().forEach((p) => p.stop())
        void abierto.close()
      },
    }
  } catch (e) {
    pistas.getTracks().forEach((p) => p.stop())
    if (ctx) void ctx.close()
    throw e
  }
}

export interface Parlante {
  /** Encola un pedazo. Devuelve cuántos segundos dura. */
  sonar: (base64: string) => number
  /** Se calla ya: la persona habló encima. */
  callar: () => void
  cerrar: () => void
}

/** Hay que crearlo en el clic: después, el navegador no lo deja sonar. */
export function crearParlante(alCambiar: (sonando: boolean) => void): Parlante {
  const ctx = new AudioContext({ sampleRate: SALIDA })
  void ctx.resume()
  const sonando = new Set<AudioBufferSourceNode>()
  let proximo = 0
  const callar = () => {
    const habia = sonando.size > 0
    for (const s of sonando) {
      s.onended = null
      s.stop()
    }
    sonando.clear()
    proximo = 0
    if (habia) alCambiar(false)
  }
  return {
    sonar: (base64) => {
      const m = aMuestras(base64)
      if (m.length === 0) return 0
      const buffer = ctx.createBuffer(1, m.length, SALIDA)
      buffer.copyToChannel(m, 0)
      const s = ctx.createBufferSource()
      s.buffer = buffer
      s.connect(ctx.destination)
      // Uno atrás del otro, sin huecos: si no, se escuchan cortes.
      proximo = Math.max(proximo, ctx.currentTime + 0.05)
      s.start(proximo)
      proximo += buffer.duration
      if (sonando.size === 0) alCambiar(true)
      sonando.add(s)
      s.onended = () => {
        sonando.delete(s)
        if (sonando.size === 0) alCambiar(false)
      }
      return buffer.duration
    },
    callar,
    cerrar: () => {
      callar()
      void ctx.close()
    },
  }
}
