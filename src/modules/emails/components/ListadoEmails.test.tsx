// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { FilaBandeja } from '../types'

/*
 * Desde la Fase 59 · E3 la lista hace las acciones en lote, así que arrastra
 * el cliente de Supabase y la empresa activa. Estos tests son de PRESENTACIÓN
 * —qué se dibuja y dónde— así que el lote va mockeado; el comportamiento de la
 * selección tiene su propio archivo.
 */
const precargados = vi.hoisted(() => [] as string[])

vi.mock('../hooks/useEmails', () => ({
  usePrecargarHilo: () => (f: { id: string }) => precargados.push(f.id),
  useAccionesEnLote: () => ({
    marcarLeidos: { isPending: false, mutateAsync: () => Promise.resolve([]) },
    eliminar: { isPending: false, mutateAsync: () => Promise.resolve([]) },
  }),
}))

const { ListadoEmails } = await import('./ListadoEmails')

const fila = (p: Partial<FilaBandeja> = {}): FilaBandeja => ({
  id: 'h1',
  accountId: 'a1',
  gmailThreadId: 'g1',
  asunto: 'Pedido de cotización',
  extracto: 'Necesitamos precio',
  ultimoMensajeEn: '2026-09-14T15:00:00Z',
  ultimoRemitente: 'Cliente Uno',
  ultimaDireccion: 'in',
  participantes: ['cliente@ejemplo.test', 'buzon@ejemplo.test'],
  cantidadMensajes: 3,
  tieneAdjuntos: true,
  estado: 'en_proceso',
  asignadoA: null,
  asignadoNombre: null,
  clienteId: null,
  clienteNombre: null,
  vinculoOrigen: null,
  sinLeer: true,
  eliminado: false,
  etiquetas: [],
  ...p,
})

/** Las tres acciones de la fila van juntas: sin las tres no se dibuja ninguna. */
const acciones = () => ({
  asignables: [{ id: 'u1', nombre: 'Jano' }],
  etiquetas: [
    { id: 'et1', nombre: 'Cotizar', color: 'info' as const },
    { id: 'et2', nombre: 'Reclamo', color: 'danger' as const },
  ],
  onAsignar: () => {},
  onEtiquetar: () => {},
  onEliminar: () => {},
})

describe('Bandeja de Emails (presentación)', () => {
  it('sin leer, estado y adjuntos se dicen con texto; sin emoji', () => {
    render(
      <MemoryRouter initialEntries={['/emails?estado=pendiente']}>
        <ListadoEmails filas={[fila(), fila({ id: 'h2', asunto: null, sinLeer: false, tieneAdjuntos: false, estado: 'resuelto', cantidadMensajes: 1 })]} buzones={new Map([['a1', 'buzon@ejemplo.test']])} />
      </MemoryRouter>,
    )
    const lista = screen.getByRole('list', { name: 'Hilos de correo' })
    const [primera, segunda] = within(lista).getAllByRole('link')
    expect(primera).toHaveAttribute('href', '/emails/h1')
    expect(within(primera!).getByText('Sin leer')).toBeInTheDocument()
    expect(within(primera!).getByText('En proceso')).toBeInTheDocument()
    expect(within(primera!).getByText('Tiene adjuntos')).toBeInTheDocument()
    expect(within(primera!).getByLabelText('3 mensajes')).toBeInTheDocument()
    expect(within(segunda!).queryByText('Sin leer')).toBeNull()
    expect(within(segunda!).getByText('(sin asunto)')).toBeInTheDocument()
    expect(within(segunda!).getByText('Resuelto')).toBeInTheDocument()
    expect(lista.textContent).not.toMatch(/\u{1F4CE}/u)
  })

  // Fase 28 · E2. El botón va afuera del enlace: un `<button>` dentro de un
  // `<a>` no es HTML válido y el teclado no llega a los dos.
  it('el botón de eliminar no está adentro del enlace', () => {
    render(
      <MemoryRouter>
        <ListadoEmails filas={[fila()]} buzones={new Map()} {...acciones()} />
      </MemoryRouter>,
    )
    const enlace = screen.getByRole('link')
    const boton = screen.getByRole('button', { name: 'Eliminar: Pedido de cotización' })
    expect(enlace.contains(boton)).toBe(false)
  })

  it('un hilo ya eliminado ofrece restaurarlo', () => {
    const tocados: [string, boolean][] = []
    render(
      <MemoryRouter>
        <ListadoEmails
          filas={[fila({ eliminado: true })]}
          buzones={new Map()}
          {...acciones()}
          onEliminar={(f, quitar) => tocados.push([f.id, quitar])}
        />
      </MemoryRouter>,
    )
    const boton = screen.getByRole('button', { name: 'Restaurar: Pedido de cotización' })
    boton.click()
    expect(tocados).toEqual([['h1', false]])
  })

  it('sin las acciones no se dibuja ningún control', () => {
    render(
      <MemoryRouter>
        <ListadoEmails filas={[fila()]} buzones={new Map()} />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  // Fase 28 · E8: asignar sin abrir el hilo.
  it('asignar desde la fila devuelve el usuario y su nombre', () => {
    const tocados: [string, string | null, string | null][] = []
    render(
      <MemoryRouter>
        <ListadoEmails
          filas={[fila()]}
          buzones={new Map()}
          {...acciones()}
          onAsignar={(f, u, n) => tocados.push([f.id, u, n])}
        />
      </MemoryRouter>,
    )
    const selector = screen.getByRole('combobox', { name: 'Asignar: Pedido de cotización' })
    fireEvent.change(selector, { target: { value: 'u1' } })
    expect(tocados).toEqual([['h1', 'u1', 'Jano']])

    // Volver a «Sin asignar» manda null, no la cadena vacía.
    fireEvent.change(selector, { target: { value: '' } })
    expect(tocados[1]).toEqual(['h1', null, null])
  })

  it('las etiquetas puestas se ven en la fila, y el menú deja marcarlas', () => {
    const tocados: [string, boolean][] = []
    render(
      <MemoryRouter>
        <ListadoEmails
          filas={[fila({ etiquetas: [{ id: 'et1', nombre: 'Cotizar', color: 'info' }] })]}
          buzones={new Map()}
          {...acciones()}
          onEtiquetar={(_f, e, poner) => tocados.push([e.nombre, poner])}
        />
      </MemoryRouter>,
    )
    // El chip, adentro del enlace: es información del hilo.
    expect(within(screen.getByRole('link')).getByText('Cotizar')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Etiquetas: Pedido de cotización' }))
    // La que ya está, marcada; la otra, no.
    expect(screen.getByRole('checkbox', { name: /Cotizar/ })).toBeChecked()
    const reclamo = screen.getByRole('checkbox', { name: /Reclamo/ })
    expect(reclamo).not.toBeChecked()

    fireEvent.click(reclamo)
    expect(tocados).toEqual([['Reclamo', true]])
  })

  it('mientras una fila está trabajando, sus controles no se pueden tocar', () => {
    render(
      <MemoryRouter>
        <ListadoEmails filas={[fila()]} buzones={new Map()} {...acciones()} trabajando="h1" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('combobox', { name: /Asignar/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Eliminar/ })).toBeDisabled()
  })
})

describe('adelantar el hilo antes del clic', () => {
  it('apoyar el mouse un instante, tocar o llegar con el teclado lo adelanta; cruzar de pasada no', () => {
    vi.useFakeTimers()
    try {
      precargados.length = 0
      render(
        <MemoryRouter>
          <ListadoEmails filas={[fila(), fila({ id: 'h2', asunto: 'Otro' })]} buzones={new Map()} />
        </MemoryRouter>,
      )
      const [primera, segunda] = screen.getAllByRole('link')

      fireEvent.pointerEnter(primera!)
      fireEvent.pointerLeave(primera!)
      vi.advanceTimersByTime(500)
      expect(precargados).toEqual([])

      fireEvent.pointerEnter(primera!)
      vi.advanceTimersByTime(200)
      expect(precargados).toEqual(['h1'])

      fireEvent.pointerDown(segunda!)
      fireEvent.focus(segunda!)
      expect(precargados).toEqual(['h1', 'h2', 'h2'])
    } finally {
      vi.useRealTimers()
    }
  })
})
