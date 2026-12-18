// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { guardarCuenta } from '../lib/cuentas'
import { useFiltrosEmails } from './useEmails'

// Sin el cliente de verdad: en el CI no hay .env y al importarlo falla.
vi.mock('@/services/supabase/client', () => ({ supabase: {} }))
vi.mock('@/features/empresa/useEmpresa', () => ({
  useEmpresa: () => ({ activa: { companyId: 'empresa-a', rol: 'admin' } }),
}))

const GMAIL = '22222222-2222-2222-2222-222222222222'
const envoltorio = ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={['/emails']}>{children}</MemoryRouter>
)
const montar = () => renderHook(() => useFiltrosEmails(), { wrapper: envoltorio })

describe('useFiltrosEmails: la casilla recordada', () => {
  beforeEach(() => guardarCuenta('empresa-a', GMAIL))
  afterEach(() => window.localStorage.clear())

  it('abre en la última casilla elegida', () => {
    expect(montar().result.current.filtros.cuenta).toBe(GMAIL)
  })

  it('tocar «Todas» recién entrado cambia de verdad, y queda recordado', () => {
    const { result } = montar()
    act(() => result.current.aplicar({ cuenta: null }))
    expect(result.current.filtros.cuenta).toBeNull()
    act(() => result.current.aplicar({ soloNoLeidos: true }))
    expect(result.current.filtros).toMatchObject({ cuenta: null, soloNoLeidos: true })
    act(() => result.current.limpiar())
    expect(result.current.filtros.cuenta).toBeNull()
    expect(montar().result.current.filtros.cuenta).toBeNull()
  })

  it('de «Todas» a una casilla', () => {
    const { result } = montar()
    act(() => result.current.aplicar({ cuenta: null }))
    act(() => result.current.aplicar({ cuenta: GMAIL }))
    expect(result.current.filtros.cuenta).toBe(GMAIL)
  })
})
