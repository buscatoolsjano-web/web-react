// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { empezarDictado, sePuedeDictarEnVivo, textoDe, unir } from './dictado'

/** Un reconocedor de mentira: el test decide qué «oyó» y cuándo corta. */
class Falso {
  static ultimo: Falso | null = null
  static creados = 0
  lang = ''
  continuous = false
  interimResults = false
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    Falso.ultimo = this
    Falso.creados++
  }
  start() {}
  stop() {
    this.onend?.()
  }
  abort() {}
  oir(...pedazos: Array<[string, boolean]>) {
    const results = pedazos.map(([t, isFinal]) => Object.assign([{ transcript: t }], { isFinal }))
    this.onresult?.({ results })
  }
}

const w = window as unknown as { webkitSpeechRecognition?: unknown }

afterEach(() => {
  delete w.webkitSpeechRecognition
  Falso.ultimo = null
  Falso.creados = 0
})

describe('dictado en vivo', () => {
  it('une lo escrito con lo dicho con un solo espacio', () => {
    expect(unir('', ' hola ')).toBe('hola')
    expect(unir('precio de ', 'la PH2')).toBe('precio de la PH2')
    expect(unir('algo', '')).toBe('algo')
  })

  it('arma el texto con los pedazos firmes y los provisorios', () => {
    const r = Object.assign([Object.assign([{ transcript: 'buscame ' }], { isFinal: true })], {})
    expect(textoDe(Object.assign(r, { length: 1 }) as never)).toBe('buscame')
  })

  it('sin reconocedor en el navegador, no se ofrece', () => {
    expect(sePuedeDictarEnVivo()).toBe(false)
  })

  it('va mostrando lo dicho mientras se habla, y sigue después de un silencio', () => {
    w.webkitSpeechRecognition = Falso
    const vistos: string[] = []
    let fin: string | null | undefined
    const d = empezarDictado({ onTexto: (t) => vistos.push(t), onFin: (e) => (fin = e) })

    Falso.ultimo!.oir(['buscame en', false])
    Falso.ultimo!.oir(['buscame en Mercado Libre', true])
    expect(Falso.ultimo!.lang).toBe('es-AR')

    // Chrome corta solo tras un silencio: arranca otro y lo anterior se guarda.
    Falso.ultimo!.onend?.()
    expect(Falso.creados).toBe(2)
    Falso.ultimo!.oir(['un PAT90', false])

    d.detener()
    expect(vistos).toEqual(['buscame en', 'buscame en Mercado Libre', 'buscame en Mercado Libre un PAT90'])
    expect(fin).toBeNull()
  })

  it('sin permiso para el micrófono, termina con el motivo', () => {
    w.webkitSpeechRecognition = Falso
    let fin: string | null | undefined
    empezarDictado({ onTexto: () => {}, onFin: (e) => (fin = e) })
    Falso.ultimo!.onerror?.({ error: 'not-allowed' })
    Falso.ultimo!.onend?.()
    expect(fin).toBe('No diste permiso para usar el micrófono.')
    expect(Falso.creados).toBe(1)
  })
})
