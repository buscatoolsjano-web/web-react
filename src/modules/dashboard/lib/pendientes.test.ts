import { describe, expect, it } from 'vitest'
import { haceDias, mailsRecientes } from './inicio'

const AHORA = new Date('2026-12-21T12:00:00')
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000).toISOString()

describe('haceDias', () => {
  it('da la fecha local de hace N días, como la usan los filtros', () => {
    expect(haceDias(30, AHORA)).toBe('2026-11-21')
    expect(haceDias(0, AHORA)).toBe('2026-12-21')
  })
})

describe('mailsRecientes', () => {
  it('corta donde empiezan los viejos', () => {
    const r = mailsRecientes([{ ultimoMensajeEn: hace(1) }, { ultimoMensajeEn: hace(13) }, { ultimoMensajeEn: hace(20) }], 14, AHORA)
    expect(r.filas).toHaveLength(2)
    expect(r.hayMas).toBe(false)
  })

  it('si todos los traídos son recientes, puede haber más atrás', () => {
    const r = mailsRecientes([{ ultimoMensajeEn: hace(1) }, { ultimoMensajeEn: hace(2) }], 14, AHORA)
    expect(r.hayMas).toBe(true)
  })

  it('sin mails no hay «o más», y sin fecha no cuenta', () => {
    expect(mailsRecientes([], 14, AHORA)).toEqual({ filas: [], hayMas: false })
    expect(mailsRecientes([{ ultimoMensajeEn: null }], 14, AHORA).filas).toHaveLength(0)
  })
})
