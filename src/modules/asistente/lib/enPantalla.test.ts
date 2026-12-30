// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { elegir } from '../services/abribles'
import { crearPantalla, encontrar, type Mano, type PiezasDePantalla } from './enPantalla'

vi.mock('@/services/supabase/client', () => ({ supabase: {} }))

const armar = (cambios: Partial<PiezasDePantalla> = {}) => {
  const manos: (Mano | null)[] = []
  const navegar = vi.fn((r: string | -1) => {
    if (typeof r === 'string') window.history.pushState(null, '', r)
  })
  const buscar = vi.fn<PiezasDePantalla['buscar']>(() => Promise.resolve({ ruta: '/ventas/cotizaciones/abc' }))
  const hacer = crearPantalla({ navegar, buscar, mostrar: (m) => manos.push(m), esperar: () => Promise.resolve(), ...cambios })
  return { hacer, navegar, buscar, manos }
}

const subir = vi.fn()
beforeEach(() => {
  window.history.pushState(null, '', '/inicio')
  document.body.innerHTML = '<main><p>Cliente Mirgor</p><table><tr><td>Total</td><td><b>USD 1.622,37</b></td></tr></table></main>'
  subir.mockClear()
  vi.spyOn(window, 'scrollTo').mockImplementation(subir)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 100, 30))
})
afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('La voz en la pantalla', () => {
  it('lo que no es de la pantalla se lo deja al servidor', () => {
    const { hacer } = armar()
    expect(hacer('buscar_productos', {})).toBeNull()
    expect(hacer('constructor', {})).toBeNull()
  })

  it('abre un documento, con la mano a la vista', async () => {
    const { hacer, navegar, buscar, manos } = armar()
    const r = await hacer('abrir_en_pantalla', { tipo: 'cotizacion', referencia: 'COTI00012' })
    expect(buscar).toHaveBeenCalledWith('cotizacion', 'COTI00012')
    expect(navegar).toHaveBeenCalledWith('/ventas/cotizaciones/abc')
    expect(r).toMatchObject({ error: false, resumen: 'COTI00012' })
    expect(subir).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
    expect(manos.some((m) => m?.tocando && m.texto === 'Abriendo COTI00012')).toBe(true)
  })

  it('la mano va al enlace que se ve, no a cualquier lado', async () => {
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<a href="/ventas/pedidos">Pedidos</a>')
    const { hacer, manos } = armar()
    await hacer('ir_a_pantalla', { pantalla: 'pedidos' })
    expect(manos).toContainEqual(expect.objectContaining({ x: 60, y: 35, tocando: true }))
    await hacer('ir_a_pantalla', { pantalla: 'facturas' })
    expect(manos).toContainEqual(expect.objectContaining({ y: 64, texto: 'Abriendo Facturas', tocando: true }))
  })

  it('si no lo encuentra o la pantalla no se mueve, no dice que abrió', async () => {
    const nada = armar({ buscar: () => Promise.resolve({ error: 'No encontré «X».' }) })
    expect(await nada.hacer('abrir_en_pantalla', { tipo: 'cotizacion', referencia: 'X' })).toMatchObject({ error: true })
    expect(nada.navegar).not.toHaveBeenCalled()
    const frenada = armar({ navegar: () => {} })
    const r = await frenada.hacer('ir_a_pantalla', { pantalla: 'pedidos' })
    expect(r?.error).toBe(true)
    expect(r?.texto).toContain('sin guardar')
  })

  it('va a un listado ya filtrado, y no inventa filtros', async () => {
    const { hacer, navegar } = armar()
    await hacer('ir_a_pantalla', { pantalla: 'cotizaciones', buscar: 'Mirgor', estado: 'sent', desde: 'ayer', hasta: '2026-12-29' })
    expect(navegar).toHaveBeenLastCalledWith('/ventas/cotizaciones?q=Mirgor&estado=sent&hasta=2026-12-29')
    await hacer('ir_a_pantalla', { pantalla: 'informes', buscar: 'x' })
    expect(navegar).toHaveBeenLastCalledWith('/informes')
    expect(await hacer('ir_a_pantalla', { pantalla: '/configuracion/usuarios' })).toMatchObject({ error: true })
  })

  it('no abandona una carga sin preguntar', async () => {
    window.history.pushState(null, '', '/ventas/cotizaciones/nueva')
    const { hacer, navegar } = armar()
    expect(await hacer('ir_a_pantalla', { pantalla: 'pedidos' })).toMatchObject({ error: true })
    expect(navegar).not.toHaveBeenCalled()
    expect(await hacer('ir_a_pantalla', { pantalla: 'pedidos', salir_igual: true })).toMatchObject({ error: false })
  })

  it('señala el dato más preciso, sin importar acentos', async () => {
    expect(encontrar(document, '1.622,37')?.tagName).toBe('B')
    expect(encontrar(document, 'MÍRGOR')?.tagName).toBe('P')
    const { hacer, manos } = armar()
    expect(await hacer('senalar_en_pantalla', { texto: '1.622,37' })).toMatchObject({ error: false })
    expect(manos.some((m) => m?.marco?.ancho === 100)).toBe(true)
    expect(await hacer('senalar_en_pantalla', { texto: 'no está' })).toMatchObject({ error: true })
  })

  it('lee la pantalla, menos los mails y los chats', async () => {
    const { hacer } = armar()
    expect((await hacer('leer_pantalla', {}))?.texto).toContain('1.622,37')
    window.history.pushState(null, '', '/emails/123')
    const r = await hacer('leer_pantalla', {})
    expect(r?.error).toBe(true)
    expect(r?.texto).not.toContain('Mirgor')
  })

  it('con dos clientes parecidos pregunta; con el nombre exacto, no', () => {
    const a = { id: '1', legal_name: 'NEWSAN SA', trade_name: null }
    const b = { id: '2', legal_name: 'NEWSAN SA - MOTOS', trade_name: null }
    expect(elegir([a, b], 'newsan')).toHaveProperty('error')
    expect(elegir([a, b], 'newsan sa')).toBe(a)
    expect(elegir([], 'x')).toHaveProperty('error')
  })
})
