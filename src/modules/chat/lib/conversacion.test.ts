import { describe, expect, it } from 'vitest'
import { estadoConexion, numerosDeDocumento, partirConNumeros, textoEscribiendo, textoTilde, tildeDe } from './conversacion'

const AHORA = new Date('2026-12-18T15:00:00-03:00')

describe('estadoConexion', () => {
  it('con presencia, en línea y dónde', () => {
    expect(estadoConexion(null, true, 'en una cotización', AHORA)).toBe('en línea · en una cotización')
    expect(estadoConexion(null, true, null, AHORA)).toBe('en línea')
  })
  it('sin presencia nunca dice en línea, aunque el latido sea reciente', () => {
    const hace1 = new Date(AHORA.getTime() - 60_000).toISOString()
    expect(estadoConexion(hace1, false, null, AHORA)).toMatch(/^últ\. vez hoy a las/)
  })
  it('con la presencia caída vuelve al latido', () => {
    const hace1 = new Date(AHORA.getTime() - 60_000).toISOString()
    expect(estadoConexion(hace1, null, null, AHORA)).toBe('en línea')
    expect(estadoConexion(null, null, null, AHORA)).toBe('')
  })
})

describe('tildes', () => {
  const m = '2026-12-18T12:00:00Z'
  const ana = (leido: string | null) => ({ userId: 'a', nombre: 'Ana', leidoHasta: leido })
  const juan = (leido: string | null) => ({ userId: 'j', nombre: 'Juan', leidoHasta: leido })
  it('uno si nadie lo leyó', () => {
    expect(tildeDe(m, [ana(null)])).toEqual({ tipo: 'enviado' })
    expect(tildeDe(m, [ana('2026-12-18T11:59:59Z')])).toEqual({ tipo: 'enviado' })
  })
  it('dos si lo leyeron todos', () => {
    expect(tildeDe(m, [ana('2026-12-18T12:00:00Z')])).toEqual({ tipo: 'visto', por: ['Ana'] })
  })
  it('en un grupo dice quiénes lo vieron', () => {
    const t = tildeDe(m, [ana('2026-12-18T12:01:00Z'), juan(null)])
    expect(t).toEqual({ tipo: 'visto-parcial', por: ['Ana'] })
    expect(textoTilde(t, true)).toBe('Visto por Ana')
    expect(textoTilde({ tipo: 'visto', por: ['Ana', 'Juan'] }, true)).toBe('Visto por todos')
    expect(textoTilde({ tipo: 'visto', por: ['Ana'] }, false)).toBe('Visto')
  })
})

describe('escribiendo', () => {
  it('arma la frase según cuántos', () => {
    expect(textoEscribiendo([])).toBe('')
    expect(textoEscribiendo(['Ana'])).toBe('Ana está escribiendo…')
    expect(textoEscribiendo(['Ana', 'Juan'])).toBe('Ana y Juan están escribiendo…')
    expect(textoEscribiendo(['A', 'B', 'C'])).toBe('3 personas están escribiendo…')
  })
})

describe('números de documento', () => {
  it('encuentra los números, sin repetir y en mayúsculas', () => {
    expect(numerosDeDocumento(['mirá la COV00011 y la cov00011', 'el PDV01255 salió', 'COT-BTS00011'])).toEqual([
      'COT-BTS00011',
      'COV00011',
      'PDV01255',
    ])
  })
  it('no confunde horas, montos ni palabras', () => {
    expect(numerosDeDocumento(['a las 15:30 pagó 12000 pesos, ok'])).toEqual([])
  })
  it('parte el texto alrededor de los números', () => {
    expect(partirConNumeros('ver COV00011 hoy')).toEqual([
      { texto: 'ver ' },
      { texto: 'COV00011', numero: 'COV00011' },
      { texto: ' hoy' },
    ])
  })
})
