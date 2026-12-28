// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/services/supabase/client', () => ({ supabase: { rpc } }))
vi.mock('../hooks/useUsuarios', () => ({
  useUsuarios: () => ({ data: [{ userId: 'u-1', nombre: 'Ana' }] }),
}))

const { HistorialAsistente } = await import('./HistorialAsistente')

const turno = (extra: Record<string, unknown>) => ({
  id: 't1',
  quien: 'Ana',
  cuando: '2026-12-28T18:00:00Z',
  segundos: 4.2,
  pregunta: 'cotizame 10 tubos',
  adjunto: null,
  respuesta: 'Listo, **COTI1**',
  tapada: false,
  estado: 'ok',
  error: null,
  acciones: [
    { id: 1, herramienta: 'buscar_productos', ok: true, error: null, aprobacion: null, aprobacion_estado: null },
    { id: 2, herramienta: 'enviar_email', ok: true, error: null, aprobacion: 7, aprobacion_estado: 'rechazada' },
    { id: 3, herramienta: 'buscar_cliente', ok: false, error: 'no está', aprobacion: null, aprobacion_estado: null },
  ],
  ...extra,
})

const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HistorialAsistente companyId="bt" />
    </QueryClientProvider>,
  )

describe('HistorialAsistente', () => {
  beforeEach(() => rpc.mockReset())

  it('muestra quién pidió, qué dijo, qué hizo y, al abrirla, la respuesta', async () => {
    rpc.mockResolvedValue({ data: { total: 1, filas: [turno({})] }, error: null })
    montar()
    expect(await screen.findByText('cotizame 10 tubos')).toBeTruthy()
    expect(screen.getByText('Buscar productos')).toBeTruthy()
    expect(screen.getByText(/n\.º 7, rechazada/)).toBeTruthy()
    expect(screen.getByText('Buscar cliente · falló')).toBeTruthy()
    expect(screen.queryByText('COTI1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ver la respuesta' }))
    expect(screen.getByText('COTI1')).toBeTruthy()
  })

  it('una respuesta con correo personal ajeno no se ofrece', async () => {
    rpc.mockResolvedValue({ data: { total: 1, filas: [turno({ tapada: true, respuesta: null })] }, error: null })
    montar()
    expect(await screen.findByText(/sólo la ve su dueño/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ver la respuesta' })).toBeNull()
  })

  it('busca y filtra por persona siempre dentro de la empresa', async () => {
    rpc.mockResolvedValue({ data: { total: 0, filas: [] }, error: null })
    montar()
    fireEvent.change(await screen.findByLabelText('Buscar'), { target: { value: ' tubos ' } })
    fireEvent.change(screen.getByLabelText('Quién'), { target: { value: 'u-1' } })
    await waitFor(() =>
      expect(rpc).toHaveBeenLastCalledWith('asistente_historial', {
        p_company: 'bt', p_buscar: 'tubos', p_usuario: 'u-1', p_offset: 0, p_limite: 20,
      }),
    )
    expect(await screen.findByText('No hay pedidos con ese filtro.')).toBeTruthy()
  })
})
