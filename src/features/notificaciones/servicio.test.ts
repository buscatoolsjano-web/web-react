import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase/client', () => ({ supabase: {} }))

const bandeja = vi.hoisted(() => ({
  asignadosAMi: vi.fn(),
  asignacionesParaMi: vi.fn(),
  avisosDeSincronizacion: vi.fn(),
}))
const chat = vi.hoisted(() => ({ listarChats: vi.fn() }))

vi.mock('@/modules/emails/services/bandeja', () => bandeja)
vi.mock('@/modules/chat/services/chat', () => chat)
const notas = vi.hoisted(() => ({ misMenciones: vi.fn() }))
vi.mock('@/features/notas/servicio', () => notas)

const { misNotificaciones } = await import('./servicio')

const CORREO = {
  id: 'hilo-abc',
  de: 'no-responder@mercadolibre.com',
  asunto: '¡Vendiste con Mercado Envíos!',
  resumen: 'Venta #2000015538612061',
  cuando: '2026-10-14T18:00:00Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  bandeja.asignadosAMi.mockResolvedValue([])
  bandeja.asignacionesParaMi.mockResolvedValue([])
  bandeja.avisosDeSincronizacion.mockResolvedValue([])
  chat.listarChats.mockResolvedValue([])
  notas.misMenciones.mockResolvedValue([])
})

it('una nota que me menciona avisa y abre las notas de ese documento', async () => {
  notas.misMenciones.mockResolvedValue([
    { notaId: 'n1', numero: 'COTI02879', autor: 'Jano', texto: '@Facundo ¿llegamos?', creada: '2026-12-23T15:00:00Z', destino: '/ventas/cotizaciones/q1?tab=notas' },
  ])
  const [n] = await misNotificaciones('c1', 'u1')
  expect(n).toMatchObject({ tipo: 'nota', de: 'Jano', titulo: 'Te mencionó en COTI02879', destino: '/ventas/cotizaciones/q1?tab=notas' })
})

describe('info@ en equipo: lo que otro me pasó', () => {
  it('dice quién lo pasó y abre ese correo', async () => {
    bandeja.asignacionesParaMi.mockResolvedValue([
      { id: 'hilo-abc', asunto: 'Pedido de Mirgor', de: 'compras@mirgor.com', asignadoPor: 'Ana', cuando: '2026-12-17T15:00:00Z' },
    ])

    const [n] = await misNotificaciones('c1', 'u1')

    expect(n?.de).toBe('Ana')
    expect(n?.titulo).toBe('Te pasó «Pedido de Mirgor»')
    expect(n?.destino).toBe('/emails/hilo-abc')
  })

  it('el mismo hilo no aparece dos veces si además está sin leer', async () => {
    bandeja.asignadosAMi.mockResolvedValue([CORREO])
    bandeja.asignacionesParaMi.mockResolvedValue([
      { id: CORREO.id, asunto: CORREO.asunto, de: CORREO.de, asignadoPor: 'Ana', cuando: '2026-12-17T15:00:00Z' },
    ])

    const lista = await misNotificaciones('c1', 'u1')

    expect(lista.filter((n) => n.id === `email:${CORREO.id}`)).toHaveLength(1)
    expect(lista[0]?.de).toBe('Ana')
  })

  it('si falla, quedan los asignados sin leer de siempre', async () => {
    bandeja.asignadosAMi.mockResolvedValue([CORREO])
    bandeja.asignacionesParaMi.mockRejectedValue(new Error('x'))

    const lista = await misNotificaciones('c1', 'u1')

    expect(lista.map((n) => n.id)).toContain(`email:${CORREO.id}`)
  })
})

describe('a dónde lleva cada notificación', () => {
  /*
   * ── EL ARREGLO ────────────────────────────────────────────────────────────
   *
   * Llevaba a `/emails`, la bandeja entera. O sea que la notificación te
   * mostraba el correo, lo tocabas, y tenías que volver a buscarlo a mano
   * entre mil noventa hilos. El id es el de `email_threads`, el mismo que usa
   * cada fila del listado para enlazar: las dos cosas salen de
   * `listar_bandeja_email`.
   */
  it('un correo asignado abre ESE correo, no la bandeja', async () => {
    bandeja.asignadosAMi.mockResolvedValue([CORREO])

    const [n] = await misNotificaciones('c1', 'u1')

    expect(n?.destino).toBe('/emails/hilo-abc')
    expect(n?.destino).not.toBe('/emails')
  })

  /*
   * Mismo problema que tenían los correos: «Te escribió un mensaje» te dejaba
   * en el chat y tenías que buscar a la persona en la lista. Va la PERSONA y
   * no la conversación, que es lo que `ChatPage` usa para saber qué abrir.
   */
  it('un mensaje de chat abre ESA conversación', async () => {
    chat.listarChats.mockResolvedValue([
      {
        id: 'conv-1',
        conQuienId: 'persona-7',
        conQuien: 'Ana',
        sinLeer: 2,
        ultimoMensaje: 'hola',
        ultimoMensajeEn: '2026-10-14T10:00:00Z',
      },
    ])

    const [n] = await misNotificaciones('c1', 'u1')

    expect(n?.destino).toBe('/chat?con=persona-7')
  })

  /* Sin con quién, al chat a secas: abrir una conversación que no existe
     mostraría una pantalla vacía sin decir por qué. */
  it('una conversación sin persona lleva al chat, no a una pantalla vacía', async () => {
    chat.listarChats.mockResolvedValue([
      { id: null, conQuienId: null, conQuien: null, sinLeer: 1, ultimoMensaje: null, ultimoMensajeEn: null },
    ])

    const [n] = await misNotificaciones('c1', 'u1')

    expect(n?.destino).toBe('/chat')
  })

  /*
   * El aviso de sincronización SÍ va a la bandeja, y no es una inconsistencia:
   * no habla de un correo, habla de que dejaron de entrar todos.
   */
  it('un problema de sincronización sí lleva a la bandeja entera', async () => {
    bandeja.avisosDeSincronizacion.mockResolvedValue([
      {
        cuenta: 'info@buscatools.com.ar',
        nivel: 'critico',
        clave: 'push_vencido',
        titulo: 'El correo dejó de entrar',
        detalle: 'Hace 3 días que no llega nada.',
      },
    ])

    const [n] = await misNotificaciones('c1', 'u1')

    expect(n?.tipo).toBe('alerta')
    expect(n?.destino).toBe('/emails')
  })
})

describe('el orden', () => {
  it('los problemas van primero aunque no tengan fecha', async () => {
    bandeja.avisosDeSincronizacion.mockResolvedValue([
      { cuenta: 'x', nivel: 'critico', clave: 'k', titulo: 'Se cortó', detalle: 'd' },
    ])
    bandeja.asignadosAMi.mockResolvedValue([CORREO])

    const tipos = (await misNotificaciones('c1', 'u1')).map((n) => n.tipo)

    expect(tipos[0]).toBe('alerta')
  })

  it('y lo personal, lo más reciente arriba', async () => {
    bandeja.asignadosAMi.mockResolvedValue([
      { ...CORREO, id: 'viejo', cuando: '2026-10-10T10:00:00Z' },
      { ...CORREO, id: 'nuevo', cuando: '2026-10-14T10:00:00Z' },
    ])

    const destinos = (await misNotificaciones('c1', 'u1')).map((n) => n.destino)

    expect(destinos).toEqual(['/emails/nuevo', '/emails/viejo'])
  })
})

/*
 * Tres fuentes independientes. Que una se caiga no puede dejar el panel vacío:
 * mostrar dos de tres es mejor que no mostrar nada y que la persona crea que
 * no tiene nada pendiente.
 */
describe('cuando una fuente falla', () => {
  it('las otras se muestran igual', async () => {
    bandeja.asignadosAMi.mockRejectedValue(new Error('se cayó'))
    chat.listarChats.mockResolvedValue([
      { id: 'c', conQuien: 'Ana', sinLeer: 2, ultimoMensaje: 'hola', ultimoMensajeEn: '2026-10-14T10:00:00Z' },
    ])

    const n = await misNotificaciones('c1', 'u1')

    expect(n.map((x) => x.tipo)).toEqual(['chat'])
  })

  it('y si fallan todas, la lista queda vacía en vez de romper', async () => {
    bandeja.asignadosAMi.mockRejectedValue(new Error('x'))
    bandeja.avisosDeSincronizacion.mockRejectedValue(new Error('x'))
    chat.listarChats.mockRejectedValue(new Error('x'))

    await expect(misNotificaciones('c1', 'u1')).resolves.toEqual([])
  })
})
