// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PanelNotas } from './PanelNotas'
import type { Nota } from './servicio'

const api = vi.hoisted(() => ({
  listarNotas: vi.fn(),
  personasParaNotas: vi.fn(),
  agregarNota: vi.fn(),
  marcarMencionesVistas: vi.fn(),
  misMenciones: vi.fn(),
}))
vi.mock('./servicio', () => api)
vi.mock('@/lib/segundoPlano', () => ({ enSegundoPlano: (f: () => unknown) => f(), META_SEGUNDO_PLANO: {} }))
vi.mock('@/features/auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'yo' } }) }))
vi.mock('@/features/empresa/useEmpresa', () => ({ useEmpresa: () => ({ activa: { companyId: 'c1' } }) }))

const nota = (over: Partial<Nota> = {}): Nota => ({ id: 'n1', autor: 'Facundo', texto: 'Hola', creada: '2026-12-23T15:00:00Z', menciones: [], ...over })
const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PanelNotas tipo="pedido" documentoId="p1" />
    </QueryClientProvider>,
  )

beforeEach(() => {
  vi.resetAllMocks()
  api.listarNotas.mockResolvedValue([])
  api.personasParaNotas.mockResolvedValue([{ id: 'yo', nombre: 'Jano' }, { id: 'f', nombre: 'Facundo' }])
  api.agregarNota.mockResolvedValue(undefined)
  api.marcarMencionesVistas.mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('PanelNotas', () => {
  it('agrega una nota avisando a quien se eligió, y no ofrece avisarse a uno mismo', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: '@Facundo' }))
    expect(screen.queryByRole('button', { name: '@Jano' })).toBeNull()
    expect(screen.getByRole('button', { name: '@Facundo' })).toHaveAttribute('aria-pressed', 'true')
    const caja = screen.getByLabelText('Nueva nota')
    fireEvent.change(caja, { target: { value: '@Facundo ¿llegamos?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar nota' }))
    await waitFor(() => expect(api.agregarNota).toHaveBeenCalledWith('pedido', 'p1', '@Facundo ¿llegamos?', ['f']))
    await waitFor(() => expect(caja).toHaveValue(''))
  })

  it('si falla, lo dice y no pierde lo escrito', async () => {
    api.agregarNota.mockRejectedValue(new Error('No se pudo guardar la nota. Probá de nuevo.'))
    montar()
    fireEvent.change(screen.getByLabelText('Nueva nota'), { target: { value: 'algo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar nota' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar')
    expect(screen.getByLabelText('Nueva nota')).toHaveValue('algo')
    // Y vuelve a estar al cambiar de pestaña.
    cleanup()
    montar()
    expect(screen.getByLabelText('Nueva nota')).toHaveValue('algo')
    fireEvent.change(screen.getByLabelText('Nueva nota'), { target: { value: '' } })
  })

  it('leer una nota que me menciona la marca vista, una sola vez', async () => {
    api.listarNotas.mockResolvedValueOnce([nota({ menciones: [{ id: 'yo', nombre: 'Jano', visto: false }] })])
    api.listarNotas.mockResolvedValue([nota({ menciones: [{ id: 'yo', nombre: 'Jano', visto: true }] })])
    montar()
    expect(await screen.findByText('Jano: la vio')).toBeInTheDocument()
    expect(api.marcarMencionesVistas).toHaveBeenCalledTimes(1)
  })

  it('una mención a otra persona no se marca', async () => {
    api.listarNotas.mockResolvedValue([nota({ menciones: [{ id: 'f', nombre: 'Facundo', visto: false }] })])
    montar()
    expect(await screen.findByText('Facundo: sin ver')).toBeInTheDocument()
    expect(api.marcarMencionesVistas).not.toHaveBeenCalled()
  })
})
