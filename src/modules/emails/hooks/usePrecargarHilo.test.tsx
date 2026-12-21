// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { FilaBandeja } from '../types'

const traerHilo = vi.hoisted(() => vi.fn())
vi.mock('@/services/supabase/client', () => ({ supabase: {} }))
vi.mock('@/features/empresa/useEmpresa', () => ({
  useEmpresa: () => ({ activa: { companyId: 'empresa-a', rol: 'admin' } }),
}))
vi.mock('../services/contenido', () => ({ traerHilo }))

const { claves, usePrecargarHilo } = await import('./useEmails')

const fila = {
  id: 'h1',
  accountId: 'a1',
  gmailThreadId: 'g1',
  asunto: 'Pedido',
  participantes: ['x@ejemplo.test'],
  ultimoMensajeEn: '2026-12-21T10:00:00Z',
  cantidadMensajes: 2,
  tieneAdjuntos: false,
} as FilaBandeja

describe('usePrecargarHilo', () => {
  it('deja el hilo listo sin ir a la base, y pide el contenido una sola vez', async () => {
    traerHilo.mockResolvedValue({ mensajes: [] })
    const qc = new QueryClient()
    const envoltorio = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => usePrecargarHilo(), { wrapper: envoltorio })

    result.current(fila)
    result.current(fila)

    expect(qc.getQueryData(claves.hilo('empresa-a', 'h1'))).toMatchObject({
      id: 'h1',
      accountId: 'a1',
      gmailThreadId: 'g1',
      cantidadMensajes: 2,
    })
    await vi.waitFor(() => expect(qc.getQueryData(claves.contenido('a1', 'g1'))).toEqual({ mensajes: [] }))
    expect(traerHilo).toHaveBeenCalledTimes(1)
    expect(traerHilo).toHaveBeenCalledWith('a1', 'g1', expect.anything())
  })
})
