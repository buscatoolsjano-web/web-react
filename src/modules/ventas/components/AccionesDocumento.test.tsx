// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { DocumentoDetalle } from '../types'

const estado = vi.hoisted((): { rol: string; stel: boolean; doc: unknown } => ({ rol: 'admin', stel: false, doc: null }))
const servicios = vi.hoisted(() => ({
  borrar: vi.fn(() => Promise.resolve()),
  cancelar: vi.fn(() => Promise.resolve()),
  duplicar: vi.fn(() => Promise.resolve('nuevo')),
  anular: vi.fn(() => Promise.resolve({ yaAnulada: false, movimientos: 4, unidades: 5 })),
}))

// El componente lee las series del tipo para saber en qué serie saldría el
// documento que Duplicar crearía (Fase 19 · E5). Eso arrastra el cliente de
// Supabase, que exige entorno al importarse.
vi.mock('@/services/supabase/client', () => ({ supabase: {} }))
vi.mock('../hooks/useDocumentos', () => ({
  useSeries: () => ({
    data: [{ codigo: 'PDV', esPorDefecto: true, autoridad: estado.stel ? 'STEL' : 'ERP' }],
    isPending: false,
  }),
}))
vi.mock('@/features/empresa/useEmpresa', () => ({
  useEmpresa: () => ({ activa: { companyId: 'c1', companyName: 'ZZ', rol: estado.rol, esInterno: true, customerId: null } }),
}))
vi.mock('../hooks/useAutoridadNumeracion', () => ({ useAutoridadNumeracion: () => ({ stel: () => estado.stel, cargando: false }) }))
vi.mock('../services/acciones', () => ({
  borrarDocumento: servicios.borrar,
  cancelarDocumento: servicios.cancelar,
  duplicarDocumento: servicios.duplicar,
}))
vi.mock('../services/entregas', () => ({ anularEntrega: servicios.anular }))
vi.mock('./ModalImpresion', () => ({ ModalImpresion: () => <div>vista previa</div> }))

const { useAccionesDocumento } = await import('./AccionesDocumento')

const pedido = { id: 'p1', tipo: 'pedido', numero: 'PED-00002', estado: 'confirmed', esHistorico: false } as unknown as DocumentoDetalle

function Barra() {
  const a = useAccionesDocumento((estado.doc as DocumentoDetalle | null) ?? pedido)
  return (
    <div id="root">
      {a.secundarias}
      {a.mas}
      {a.motivo}
      {a.capas}
    </div>
  )
}

const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Barra />
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  estado.rol = 'admin'
  estado.stel = false
  estado.doc = null
  vi.clearAllMocks()
})

describe('Acciones del documento (Fase 13)', () => {
  it('quien escribe ve Duplicar, Cancelar y Eliminar; todos ven Ver / Imprimir', () => {
    montar()
    for (const nombre of ['Ver / Imprimir', 'Duplicar pedido', 'Cancelar pedido', 'Eliminar pedido']) {
      expect(screen.getByRole('button', { name: nombre })).toBeInTheDocument()
    }
  })

  it.each(['salesperson', 'technician'])('%s sólo ve Ver / Imprimir (la base le rechaza escribir)', (rol) => {
    estado.rol = rol
    montar()
    expect(screen.getByRole('button', { name: 'Ver / Imprimir' })).toBeInTheDocument()
    for (const nombre of ['Duplicar pedido', 'Cancelar pedido', 'Eliminar pedido']) {
      expect(screen.queryByRole('button', { name: nombre })).toBeNull()
    }
  })

  /**
   * Fase 40: eliminar pide MOTIVO. Es lo único que queda cuando el documento
   * ya no está: su propia auditoría cuelga de él y se va con él.
   */
  it('Eliminar pide confirmación accesible y motivo; nunca window.confirm', async () => {
    const nativo = vi.spyOn(window, 'confirm')
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar pedido' }))
    const dialogo = screen.getByRole('alertdialog', { name: '¿Eliminar pedido PED-00002?' })
    expect(dialogo).toHaveAccessibleDescription(/Se borra el documento y sus líneas/)
    expect(screen.getByRole('button', { name: 'Volver' })).toHaveFocus()

    const confirmar = screen.getByRole('button', { name: 'Eliminar' })
    expect(confirmar).toBeDisabled()
    fireEvent.click(confirmar)
    expect(servicios.borrar).not.toHaveBeenCalled()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Error de carga' }))
    fireEvent.click(confirmar)
    await waitFor(() => expect(servicios.borrar).toHaveBeenCalledWith('pedido', 'p1', 'Error de carga'))
    expect(nativo).not.toHaveBeenCalled()
  })

  it('Cancelar: «Volver» cierra sin ejecutar nada', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }))
    expect(screen.getByRole('alertdialog', { name: '¿Cancelar pedido PED-00002?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(servicios.cancelar).not.toHaveBeenCalled()
  })

  /**
   * Fase 19 · E5: el motivo habla del documento que se CREARÍA, no del que se
   * está mirando. Duplicar saca el nuevo en la serie por defecto.
   */
  it('STEL: Duplicar deshabilitado, y el motivo nombra la serie del documento nuevo', () => {
    estado.stel = true
    montar()
    const duplicar = screen.getByRole('button', { name: 'Duplicar pedido' })
    expect(duplicar).toBeDisabled()
    const motivo = document.getElementById(duplicar.getAttribute('aria-describedby')!)
    expect(motivo).toHaveTextContent(/El pedido nuevo saldría en la serie PDV, que numera STEL/)
    expect(motivo).toHaveTextContent(/Este documento no se toca/)
  })

  /**
   * Un remito despachado no se cancela ni se borra —el stock ya salió— pero
   * desde la Fase 40 tampoco es un callejón sin salida: se anula, que devuelve
   * las unidades. Lo que se prueba es que la pantalla ofrezca ESA salida y no
   * las otras dos, porque la base rechaza las otras dos.
   */
  it.each(['shipped', 'delivered'])('Fase 40: remito %s se anula, no se cancela ni se borra', (est) => {
    estado.doc = { id: 'r1', tipo: 'entrega', numero: 'RT0000000001', estado: est, esHistorico: false }
    montar()
    expect(screen.queryByRole('button', { name: /^Cancelar/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Eliminar/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Anular la nota de entrega' })).toBeEnabled()
    // Y el cartel explica por qué ésa es la salida, no las otras dos.
    expect(screen.getByText(/ya descontó stock/)).toBeInTheDocument()
  })

  /**
   * El remito histórico vino de STEL: el documento es de allá. Si se anulara
   * acá, el próximo sync lo traería de vuelta vivo con el stock ya devuelto.
   */
  it('Fase 40: un remito histórico no se anula desde el ERP', () => {
    estado.doc = { id: 'r9', tipo: 'entrega', numero: 'RT0000001433', estado: 'shipped', esHistorico: true }
    montar()
    expect(screen.queryByRole('button', { name: 'Anular la nota de entrega' })).toBeNull()
  })

  it('Fase 40: anular pide confirmación y dice que el stock vuelve', async () => {
    estado.doc = { id: 'r1', tipo: 'entrega', numero: 'RT-ERP00002', estado: 'shipped', esHistorico: false }
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Anular la nota de entrega' }))

    // El texto habla de consecuencias —el stock y el pedido—, no de botones.
    expect(screen.getByText(/vuelven al stock/)).toBeInTheDocument()
    expect(screen.getByText(/pendientes de entrega/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Anular y devolver el stock' }))
    await waitFor(() => expect(servicios.anular).toHaveBeenCalledWith('r1'))
  })

  /** Ya anulado, el stock volvió: ahí sí se puede borrar. */
  it('Fase 40: el remito anulado se puede eliminar', () => {
    estado.doc = { id: 'r1', tipo: 'entrega', numero: 'RT-ERP00002', estado: 'cancelled', esHistorico: false }
    montar()
    expect(screen.getByRole('button', { name: /^Eliminar/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Anular la nota de entrega' })).toBeNull()
  })

  it('Fase 14 E3: remito en borrador sí se puede cancelar', () => {
    estado.doc = { id: 'r2', tipo: 'entrega', numero: 'RT0000000002', estado: 'draft', esHistorico: false }
    montar()
    expect(screen.getByRole('button', { name: /Cancelar/ })).toBeInTheDocument()
    expect(screen.queryByText(/ya generó movimiento de stock/)).toBeNull()
  })
})
