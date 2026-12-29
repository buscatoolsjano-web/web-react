// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PedidoMail } from '../services/pedidos'
import type { HiloIndice } from '../types'

const m = vi.hoisted(() => ({ pedido: null as PedidoMail | null, leer: vi.fn(), decidir: vi.fn() }))
vi.mock('@/services/supabase/client', () => ({ supabase: {} }))
vi.mock('@/features/empresa/useEmpresa', () => ({ useEmpresa: () => ({ activa: { companyId: 'c', rol: 'admin' } }) }))
vi.mock('../hooks/usePedidosMail', () => ({
  usePedidoDelHilo: () => ({ data: m.pedido, isPending: false, isError: false }),
  useLeerMail: () => ({ mutate: m.leer, isPending: false, error: null }),
  useDecidirPedido: () => ({ mutate: m.decidir, isPending: false, error: null }),
}))
const { PanelPedido } = await import('./PanelPedido')

const hilo = { id: 'h', accountId: 'a', gmailThreadId: 'g', asunto: 'Puntas' } as HiloIndice
const base: PedidoMail = {
  id: 'p1', hiloId: 'h', estado: 'listo', resumen: 'Ana pide puntas', referencia: null, avisos: ['No leí «lista.xlsx»'],
  cotizacionId: null, error: null,
  renglones: [
    { codigo: 'A1', descripcion: 'punta ph2', cantidad: 10, sinCantidad: false, productId: 'x', sku: 'SP.A1', nombre: 'Punta PH2', opciones: [] },
    { codigo: null, descripcion: 'algo raro', cantidad: 1, sinCantidad: true, productId: null, sku: null, nombre: null, opciones: [{ sku: 'B2', nombre: 'b' }] },
  ],
}
const montar = (propia = true) =>
  render(
    <MemoryRouter>
      <PanelPedido hilo={hilo} estado={undefined} casillaPropia={propia} />
    </MemoryRouter>,
  )

beforeEach(() => {
  m.pedido = null
  m.leer.mockClear()
  m.decidir.mockClear()
})

describe('PanelPedido', () => {
  it('en una casilla que la IA no lee, no muestra nada', () => {
    const { container } = montar(false)
    expect(container).toBeEmptyDOMElement()
  })

  it('muestra lo que pidieron, lo no reconocido y lo que no se leyó', () => {
    m.pedido = base
    montar()
    expect(screen.getByText(/10 × SP.A1/)).toBeVisible()
    expect(screen.getByText('Sin reconocer')).toBeVisible()
    expect(screen.getByText('Puede ser: B2')).toBeVisible()
    expect(screen.getByText(/lista.xlsx/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Revisar y crear' })).toHaveAttribute(
      'href',
      '/ventas/cotizaciones/nueva?titulo=Puntas&pedido_mail=p1',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(m.decidir).toHaveBeenCalledWith({ id: 'p1', accion: 'descartar' })
  })

  it('ya cotizado, lleva a la cotización y no deja crear otra', () => {
    m.pedido = { ...base, estado: 'cotizado', cotizacionId: 'q9' }
    montar()
    expect(screen.getByRole('link', { name: 'Ver la cotización' })).toHaveAttribute('href', '/ventas/cotizaciones/q9')
    expect(screen.queryByText('Revisar y crear')).toBeNull()
  })

  it('si no pareció un pedido, se puede pedir que lo lea de nuevo', () => {
    m.pedido = { ...base, estado: 'no_es_pedido', renglones: [] }
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Volver a leer' }))
    expect(m.leer).toHaveBeenCalled()
  })
})
