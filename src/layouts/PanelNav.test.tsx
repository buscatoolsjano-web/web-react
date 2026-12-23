// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PanelNav } from './PanelNav'
import { acomodarMas, navegacionPara } from './navegacion'

const noLeidos = vi.hoisted(() => ({ emails: 0, whatsapp: 2, chat: 1, consultas: 3 }))
vi.mock('./useNoLeidos', () => ({ useNoLeidos: () => noLeidos }))

const menu = (rol: string, ruta: string) => (
  <MemoryRouter initialEntries={[ruta]}>
    <PanelNav grupos={acomodarMas(navegacionPara(rol), rol)} />
  </MemoryRouter>
)

afterEach(cleanup)

describe('«Más»', () => {
  it('al recargar una pantalla de adentro se abre cuando llega el rol, y se puede cerrar', () => {
    const { rerender } = render(menu('', '/web/consultas'))
    rerender(menu('admin', '/web/consultas'))
    const mas = screen.getByRole('button', { name: /^Más/ })
    expect(mas).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: /Consultas del sitio/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Métricas' })).not.toHaveAttribute('aria-current')
    fireEvent.click(mas)
    expect(mas).toHaveAttribute('aria-expanded', 'false')
  })

  it('cerrado suma los sin leer de adentro; abierto no los repite', () => {
    render(menu('admin', '/clientes'))
    const mas = screen.getByRole('button', { name: /^Más/ })
    expect(mas).toHaveTextContent('6 sin leer')
    fireEvent.click(mas)
    expect(mas).not.toHaveTextContent('sin leer')
  })
})
