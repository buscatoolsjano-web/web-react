// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { CuentaEmail } from '../types'
import {
  cuentaParaRedactar,
  etiquetaCuenta,
  guardarCuenta,
  leerCuentaGuardada,
  ordenarCuentas,
  textoErrorConexion,
} from './cuentas'

const cuenta = (id: string, direccion: string, propia = false): CuentaEmail => ({
  id,
  direccion,
  nombre: null,
  errorSync: null,
  errorSyncEn: null,
  ultimaSync: null,
  propia,
})

const INFO = cuenta('11111111-1111-1111-1111-111111111111', 'info@buscatools.com.ar')
const MIA = cuenta('22222222-2222-2222-2222-222222222222', 'buscatools.jano@gmail.com', true)

describe('ordenarCuentas', () => {
  it('la de la empresa primero, la propia después', () => {
    expect(ordenarCuentas([MIA, INFO]).map((c) => c.id)).toEqual([INFO.id, MIA.id])
  })
})

describe('etiquetaCuenta', () => {
  it('la propia es «Mi Gmail»; la compartida, «info@»', () => {
    expect(etiquetaCuenta(MIA, [INFO, MIA])).toBe('Mi Gmail')
    expect(etiquetaCuenta(INFO, [INFO, MIA])).toBe('info@')
  })
  it('dos propias: cada una con su dirección', () => {
    const otra = cuenta('33333333-3333-3333-3333-333333333333', 'jano@otra.com', true)
    expect(etiquetaCuenta(MIA, [MIA, otra])).toBe('buscatools.jano@gmail.com')
  })
  it('dos compartidas que empiezan igual: dirección entera', () => {
    const info2 = cuenta('44444444-4444-4444-4444-444444444444', 'info@torquetools.com')
    expect(etiquetaCuenta(INFO, [INFO, info2])).toBe('info@buscatools.com.ar')
  })
})

describe('cuentaParaRedactar', () => {
  it('la de la pestaña elegida', () => {
    expect(cuentaParaRedactar([INFO, MIA], INFO.id)?.id).toBe(INFO.id)
  })
  it('en «Todas», la propia si la hay', () => {
    expect(cuentaParaRedactar([INFO, MIA], null)?.id).toBe(MIA.id)
  })
  it('sin propia, la de la empresa; sin ninguna, null', () => {
    expect(cuentaParaRedactar([INFO], null)?.id).toBe(INFO.id)
    expect(cuentaParaRedactar([], null)).toBeNull()
  })
})

describe('la pestaña recordada', () => {
  afterEach(() => window.localStorage.clear())
  it('se recuerda por empresa, y «Todas» es null', () => {
    guardarCuenta('empresa-a', MIA.id)
    expect(leerCuentaGuardada('empresa-a')).toBe(MIA.id)
    expect(leerCuentaGuardada('empresa-b')).toBeNull()
    guardarCuenta('empresa-a', null)
    expect(leerCuentaGuardada('empresa-a')).toBeNull()
  })
  it('basura guardada no se usa', () => {
    window.localStorage.setItem('emails.cuenta.empresa-a', 'cualquier cosa')
    expect(leerCuentaGuardada('empresa-a')).toBeNull()
  })
})

describe('textoErrorConexion', () => {
  it('distingue la casilla de otro y la falta de acceso', () => {
    expect(textoErrorConexion('casilla_ajena')).toMatch(/de otra persona/)
    expect(textoErrorConexion('sin_emails')).toMatch(/no tiene acceso a Emails/)
    expect(textoErrorConexion('cualquiera')).toMatch(/Volvé a intentarlo/)
  })
})
