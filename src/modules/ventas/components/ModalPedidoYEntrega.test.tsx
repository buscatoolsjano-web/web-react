// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { LineaDocumento } from '../types'
import { ModalPedidoYEntrega, type ModalPedidoYEntregaProps } from './ModalPedidoYEntrega'

const linea = (p: Partial<LineaDocumento>): LineaDocumento =>
  ({ id: 'l1', productId: 'p1', sku: 'PRO1', nombre: 'Tubo', cantidad: 2, ...p }) as LineaDocumento

const montar = (p: Partial<ModalPedidoYEntregaProps> = {}) => {
  const onConfirmar = vi.fn()
  render(
    <ModalPedidoYEntrega
      lineas={[linea({})]}
      disponibilidad={new Map([['p1', { libre: 3 }]])}
      seriesPedido={[{ codigo: 'PDV-ERP', esPorDefecto: true, autoridad: 'ERP' }]}
      seriesEntrega={[{ codigo: 'RT-ERP', esPorDefecto: true, autoridad: 'ERP' }]}
      guardando={false}
      error={null}
      onConfirmar={onConfirmar}
      onCerrar={vi.fn()}
      {...p}
    />,
  )
  return onConfirmar
}

describe('ModalPedidoYEntrega', () => {
  it('con stock no avisa nada', () => {
    montar()
    expect(screen.queryByText(/No alcanza el stock/)).not.toBeInTheDocument()
  })

  it('suma las líneas del mismo producto antes de comparar, y deja seguir', () => {
    montar({ lineas: [linea({}), linea({ id: 'l2' })] })
    expect(screen.getByText(/PRO1 \(van 4, hay 3\)/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generar los dos' })).toBeEnabled()
  })

  it('las alternativas no cuentan', () => {
    montar({ lineas: [linea({}), linea({ id: 'l2', cantidad: 50, alternativa: true })] })
    expect(screen.queryByText(/No alcanza el stock/)).not.toBeInTheDocument()
  })

  it('con una serie de STEL bloquea; eligiendo la del ERP la manda', () => {
    const onConfirmar = montar({
      seriesEntrega: [
        { codigo: 'RT', esPorDefecto: true, autoridad: 'STEL' },
        { codigo: 'RT-ERP', esPorDefecto: false, autoridad: 'ERP' },
      ],
    })
    expect(screen.getByRole('button', { name: 'Generar los dos' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Serie de la nota de entrega'), {
      target: { value: 'RT-ERP' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Generar los dos' }))
    expect(onConfirmar).toHaveBeenCalledWith(
      expect.objectContaining({ seriePedido: null, serieEntrega: 'RT-ERP' }),
    )
  })
})
