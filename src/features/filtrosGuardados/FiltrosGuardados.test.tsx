// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const servicio = vi.hoisted(() => ({ listarFiltros: vi.fn(), guardarFiltro: vi.fn(), borrarFiltro: vi.fn() }))
vi.mock('./servicio', () => servicio)
vi.mock('@/features/empresa/useEmpresa', () => ({ useEmpresa: () => ({ activa: { companyId: 'c1' } }) }))

import { FiltrosGuardados } from './FiltrosGuardados'
import { aplicarConsulta, consultaParaGuardar } from './consulta'

const limpiar = vi.fn()
const Url = () => <output data-testid="url">{useLocation().search}</output>

function montar(url: string, hayFiltros: boolean, ignorar?: string[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <FiltrosGuardados listado="cotizaciones" hayFiltros={hayFiltros} onLimpiar={limpiar} {...(ignorar ? { ignorar } : {})} />
        <Url />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  servicio.listarFiltros.mockResolvedValue([{ id: 'f1', nombre: 'Abiertas en USD', consulta: 'abierta=1&moneda=USD' }])
  servicio.guardarFiltro.mockResolvedValue(undefined)
  servicio.borrarFiltro.mockResolvedValue(undefined)
})

describe('la consulta que se guarda', () => {
  it('no lleva página ni tamaño, y el orden de los filtros no importa', () => {
    expect(consultaParaGuardar(new URLSearchParams('moneda=USD&page=3&per=50&abierta=1'))).toBe('abierta=1&moneda=USD')
  })

  it('deja afuera lo que el listado dice que no es filtro, y al aplicar lo conserva', () => {
    const url = new URLSearchParams('cliente=x&q=rex&page=2&per=50')
    expect(consultaParaGuardar(url, ['cliente'])).toBe('q=rex')
    expect(aplicarConsulta(url, 'rubro=Taller', ['cliente']).toString()).toBe('rubro=Taller&per=50&cliente=x')
  })
})

describe('FiltrosGuardados', () => {
  it('sin guardados ni filtros puestos no ocupa lugar', async () => {
    servicio.listarFiltros.mockResolvedValue([])
    montar('/', false)
    await waitFor(() => expect(servicio.listarFiltros).toHaveBeenCalledWith('c1', 'cotizaciones'))
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
  })

  it('si no se pueden leer, no molesta', async () => {
    servicio.listarFiltros.mockRejectedValue(new Error('red'))
    montar('/?moneda=USD', true)
    await waitFor(() => expect(servicio.listarFiltros).toHaveBeenCalled())
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
  })

  it('un clic aplica el filtro y vuelve a la primera página', async () => {
    montar('/?q=rex&page=4', true)
    fireEvent.click(await screen.findByRole('button', { name: 'Abiertas en USD' }))
    expect(screen.getByTestId('url')).toHaveTextContent('?abierta=1&moneda=USD')
    expect(screen.getByRole('button', { name: 'Abiertas en USD' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('tocar el que está puesto lo saca, y no se ofrece guardarlo otra vez', async () => {
    montar('/?moneda=USD&abierta=1', true)
    const chip = await screen.findByRole('button', { name: 'Abiertas en USD' })
    expect(screen.queryByRole('button', { name: 'Guardar este filtro' })).not.toBeInTheDocument()
    fireEvent.click(chip)
    expect(limpiar).toHaveBeenCalledOnce()
  })

  it('guarda lo que está filtrado, con el nombre sin espacios de más', async () => {
    montar('/?moneda=ARS&page=2', true)
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar este filtro' }))
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: '  En pesos ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(servicio.guardarFiltro).toHaveBeenCalledWith('c1', 'cotizaciones', 'En pesos', 'moneda=ARS'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('con un nombre repetido lo dice y no cierra', async () => {
    servicio.guardarFiltro.mockRejectedValue(new Error('Ya tenés un filtro con ese nombre.'))
    montar('/?moneda=ARS', true)
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar este filtro' }))
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Abiertas en USD' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Ya tenés un filtro con ese nombre.')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('borrar pide confirmación', async () => {
    montar('/', false)
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar el filtro Abiertas en USD' }))
    expect(servicio.borrarFiltro).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar filtro' }))
    await waitFor(() => expect(servicio.borrarFiltro).toHaveBeenCalledWith('f1'))
  })
})
