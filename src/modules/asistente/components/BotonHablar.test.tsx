// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type * as Charla from '../lib/charla'
import type * as Audio from '../lib/audioVoz'

/** El botón «Hablar» y lo que pasa en la pantalla mientras se habla. */
const voz = vi.hoisted(() => ({ disponible: true, piezas: null as Charla.PiezasDeCharla | null, colgar: vi.fn() }))

vi.mock('@/services/supabase/client', () => ({ supabase: { functions: { invoke: () => Promise.resolve({ data: null, error: null }) } } }))
vi.mock('../services/porSku', () => ({ resolverPorSku: () => Promise.resolve(new Map()) }))
vi.mock('@/features/auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'a@b.c', user_metadata: {} } }) }))
vi.mock('@/features/empresa/useEmpresa', () => ({ useEmpresa: () => ({ activa: { companyId: 'c1' } }) }))
vi.mock('../services/voz', () => ({
  abrirVoz: vi.fn(),
  consultarPorVoz: vi.fn(),
  guardarDicho: vi.fn(),
}))
vi.mock('../lib/vozHabilitados', () => ({ veLaLlamada: () => voz.disponible }))
vi.mock('../lib/audioVoz', async (o) => ({ ...(await o<typeof Audio>()), sePuedeHablar: () => true }))
vi.mock('../lib/charla', async (o) => ({
  ...(await o<typeof Charla>()),
  empezarCharla: (p: Charla.PiezasDeCharla) => {
    voz.piezas = p
    p.alCambiar({ fase: 'escuchando', pregunta: '', respuesta: '' })
    return {
      colgar: () => {
        voz.colgar()
        p.alFin({ motivo: null, segundos: 120, dolares: 0.02 })
      },
    }
  },
}))

const { ChatAsistente } = await import('./ChatAsistente')
const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ChatAsistente />
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  voz.disponible = true
  voz.piezas = null
  voz.colgar.mockClear()
})
afterEach(() => vi.restoreAllMocks())

describe('Hablar con el Asistente', () => {
  it('quien no está habilitado no ve el botón', async () => {
    voz.disponible = false
    montar()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Preguntar' })).toBeTruthy())
    expect(screen.queryByRole('button', { name: 'Hablar' })).toBeNull()
  })

  it('mientras se habla no se escribe; lo dicho queda en el hilo y al final dice cuánto costó', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Hablar' }))
    expect(screen.getByRole('region', { name: 'Charla por voz' }).textContent).toContain('Te escucho')
    expect(screen.queryByRole('button', { name: 'Preguntar' })).toBeNull()
    voz.piezas!.alTurno({ id: 't1', pregunta: '¿Hay PH2?', respuesta: 'Sí, cuatro.', productos: [], lista: [] })
    expect((await screen.findByLabelText('Lo que preguntaste')).textContent).toBe('¿Hay PH2?')
    expect(screen.getByLabelText('Respuesta del asistente').textContent).toContain('Sí, cuatro.')
    fireEvent.click(screen.getByRole('button', { name: 'Terminar' }))
    expect(await screen.findByText('Charla de 2 min · US$ 0,02 aprox.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Preguntar' })).toBeTruthy()
  })

  it('cerrar el panel corta la charla', async () => {
    const { unmount } = montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Hablar' }))
    unmount()
    expect(voz.colgar).toHaveBeenCalled()
  })
})
