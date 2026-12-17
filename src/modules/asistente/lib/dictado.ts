/**
 * Dictar EN VIVO: lo que se dice aparece en el cuadro mientras se habla
 * (2026-12-17).
 *
 * Antes se grababa todo y se pasaba a texto al final: no se veía si se estaba
 * entendiendo bien hasta terminar. Esto usa el reconocimiento de voz del
 * navegador (Chrome y Edge lo tienen), que va dando el texto de a poco.
 *
 * Donde no existe (Firefox, algunos Safari) el chat sigue con el grabador de
 * siempre (`grabador.ts`): grabar y pasar a texto al final.
 *
 * Dos detalles que se notan:
 *  - Los resultados llegan como una lista que se REESCRIBE: los primeros
 *    pedazos son provisorios y cambian. Por eso se arma el texto entero cada
 *    vez, en vez de ir sumando.
 *  - Chrome corta solo después de un silencio largo. Si la persona no tocó
 *    «terminar», se vuelve a arrancar, para que una pausa para pensar no corte
 *    el dictado.
 */

interface Alternativa {
  readonly transcript: string
}
interface Resultado {
  readonly isFinal: boolean
  readonly length: number
  readonly [i: number]: Alternativa
}
interface EventoResultado {
  readonly results: { readonly length: number; readonly [i: number]: Resultado }
}
interface Reconocedor {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: EventoResultado) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type ConstructorReconocedor = new () => Reconocedor

function constructor(): ConstructorReconocedor | undefined {
  if (typeof window === 'undefined') return undefined
  const w = window as unknown as {
    SpeechRecognition?: ConstructorReconocedor
    webkitSpeechRecognition?: ConstructorReconocedor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

/** Si este navegador puede dictar en vivo. */
export function sePuedeDictarEnVivo(): boolean {
  return constructor() !== undefined
}

/** Une lo que ya estaba escrito con lo dictado, con un espacio en el medio. */
export function unir(antes: string, dicho: string): string {
  const a = antes.trimEnd()
  const d = dicho.trim()
  if (a === '') return d
  if (d === '') return a
  return `${a} ${d}`
}

/** El texto entero de una tanda de resultados: los firmes y los provisorios. */
export function textoDe(resultados: EventoResultado['results']): string {
  let t = ''
  for (let i = 0; i < resultados.length; i++) {
    const r = resultados[i]
    if (r && r.length > 0 && r[0]) t += r[0].transcript
  }
  return t.replace(/\s+/g, ' ').trim()
}

export interface Dictado {
  /** Termina: lo dicho queda en el cuadro. */
  detener(): void
}

const MENSAJES: Record<string, string> = {
  'not-allowed': 'No diste permiso para usar el micrófono.',
  'service-not-allowed': 'No diste permiso para usar el micrófono.',
  'audio-capture': 'No encontré ningún micrófono.',
  network: 'Sin conexión: el dictado necesita internet.',
}

/**
 * Empieza a dictar. `onTexto` recibe el texto dicho HASTA AHORA (no sólo lo
 * nuevo), cada vez que cambia; `onFin` avisa que terminó, con un mensaje si
 * fue por un error.
 */
export function empezarDictado(p: {
  onTexto: (dicho: string) => void
  onFin: (error: string | null) => void
}): Dictado {
  const Rec = constructor()
  if (Rec === undefined) throw new Error('Este navegador no puede dictar en vivo.')

  /* Cada vuelta del reconocedor (después de un silencio arranca otra) empieza
     su lista de cero: lo de las vueltas anteriores se guarda acá. */
  let previo = ''
  let actual = ''
  let parar = false
  let error: string | null = null

  const nuevo = (): Reconocedor => {
    const r = new Rec()
    r.lang = 'es-AR'
    r.continuous = true
    r.interimResults = true
    r.onresult = (e) => {
      actual = textoDe(e.results)
      p.onTexto(unir(previo, actual))
    }
    r.onerror = (e) => {
      // «no-speech» y «aborted» no son fallas: un silencio o un corte nuestro.
      if (e.error === 'no-speech' || e.error === 'aborted') return
      error = MENSAJES[e.error] ?? 'No pude seguir dictando.'
      parar = true
    }
    r.onend = () => {
      previo = unir(previo, actual)
      actual = ''
      if (parar) {
        p.onFin(error)
        return
      }
      // Un silencio largo: Chrome cortó solo. Se sigue escuchando.
      try {
        rec = nuevo()
        rec.start()
      } catch {
        p.onFin(null)
      }
    }
    return r
  }

  let rec = nuevo()
  rec.start()

  return {
    detener: () => {
      parar = true
      rec.stop()
    },
  }
}
