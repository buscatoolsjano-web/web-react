// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { PanelEmails } from './PanelEmails'

const estado: { consulta: Record<string, unknown> } = vi.hoisted(() => ({ consulta: {} }))

vi.mock('@/modules/emails/hooks/useEmails', () => ({
  useEmailsDelCliente: () => estado.consulta,
}))

function mostrar() {
  return render(
    <MemoryRouter>
      <PanelEmails clienteId="c1" />
    </MemoryRouter>,
  )
}

describe('PanelEmails', () => {
  it('lista los mails del cliente y cada uno abre su hilo', () => {
    estado.consulta = {
      isPending: false,
      isFetching: false,
      error: null,
      data: {
        total: 1,
        filas: [
          {
            id: 'h1',
            casilla: 'info@buscatools.com.ar',
            asunto: 'OC 9501400440 Puntas',
            extracto: 'Les pedimos cotización…',
            ultimoMensajeEn: '2026-12-20T12:00:00Z',
            ultimoRemitente: 'compras@mabe.com.ar',
            ultimaDireccion: 'in',
            cantidadMensajes: 3,
            tieneAdjuntos: true,
            estado: 'pendiente',
            sinLeer: true,
          },
        ],
      },
    }
    mostrar()
    const enlace = screen.getByRole('link', { name: /OC 9501400440 Puntas/ })
    expect(enlace).toHaveAttribute('href', '/emails/h1')
    expect(screen.getByText('Escribió el cliente')).toBeInTheDocument()
    expect(screen.getByText('3 mensajes')).toBeInTheDocument()
    expect(screen.getByText('1 conversación', { exact: false })).toBeInTheDocument()
  })

  it('sin mails, explica cómo llegan', () => {
    estado.consulta = { isPending: false, isFetching: false, error: null, data: { total: 0, filas: [] } }
    mostrar()
    expect(screen.getByText('Sin mails vinculados')).toBeInTheDocument()
  })
})
