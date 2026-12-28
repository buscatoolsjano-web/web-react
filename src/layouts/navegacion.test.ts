import { describe, expect, it } from 'vitest'
import { acomodarMas, aplicarTerminologia, destinosPara, entradaActiva, filtrarPorEmpresa, filtrarPorModulos, navegacionPara, NAVEGACION } from './navegacion'
import { ROLES_EMAILS } from '@/modules/emails/lib/permisos'
import { ROLES_INFORMES } from '@/modules/informes/lib/permisos'
import { ROLES_CONFIGURACION } from '@/modules/configuracion/lib/permisos'
import { ROLES_WHATSAPP } from '@/modules/whatsapp/lib/permisos'
import { ROLES_CHAT } from '@/modules/chat/lib/permisos'

/**
 * La lista plana de Fase 1 tal como estaba en AppLayout.tsx antes de la
 * Fase 13 (commit 0525de0). La navegación agrupada tiene que ofrecerle a cada
 * rol exactamente estos destinos: el rediseño no cambia permisos.
 *
 * Fase 16: se suma /whatsapp, que hasta ahora figuraba como «próximamente».
 *
 * Fase 28 · E15: se suma /chat, el chat interno.
 *
 * Fase 29 · E7: se suma /ventas/facturas. Va SIN restricción de rol, como el
 * resto de Ventas: quién ve qué factura lo decide `invoices_select` —internos
 * ven las de su empresa, un cliente sólo las suyas—, y quién puede emitirlas
 * lo decide la RPC. Ocultar el enlace sería una cortesía, no el control.
 *
 * Fase 30 · E6: se suma /ventas/importar-oc. También sin restricción de rol, y
 * por la misma razón: quién puede importar lo decide `importar_oc`, que exige
 * ser escritor de la empresa y lo dice con un motivo. Un enlace escondido no
 * es un permiso.
 */
const AC = ['admin', 'employee']
const NAV_FASE_1: { to: string; roles?: readonly string[] }[] = [
  { to: '/inicio' },
  { to: '/catalogo' },
  // Fase 49: las listas de precios son COSTOS, o sea información comercial.
  // Sólo roles internos, igual que Compras. Lo que de verdad lo protege es
  // RLS con `app.current_internal_company_ids()`; esconder el enlace es una
  // cortesía.
  { to: '/precios', roles: AC },
  { to: '/ventas/cotizaciones' },
  { to: '/ventas/pedidos' },
  { to: '/ventas/entregas' },
  // Fase 238: lo pendiente, por producto.
  { to: '/ventas/pendiente-entregar' },
  { to: '/ventas/facturas' },
  { to: '/clientes' },
  { to: '/compras/proveedores', roles: AC },
  { to: '/compras/pedidos', roles: AC },
  { to: '/compras/recepciones', roles: AC },
  { to: '/compras/pendiente-recibir', roles: AC },
  { to: '/compras/facturas', roles: AC },
  { to: '/mantenimiento/activos', roles: AC },
  { to: '/mantenimiento/ordenes', roles: AC },
  { to: '/mantenimiento/lotes', roles: AC },
  { to: '/mantenimiento/modelos', roles: AC },
  { to: '/mantenimiento/historico', roles: AC },
  { to: '/emails', roles: ROLES_EMAILS },
  { to: '/whatsapp', roles: ROLES_WHATSAPP },
  { to: '/chat', roles: ROLES_CHAT },
  // 2026-12-17: Actividad del equipo, sólo la gente de adentro.
  { to: '/actividad', roles: ['admin', 'employee'] },
  { to: '/informes', roles: ROLES_INFORMES },
  { to: '/configuracion', roles: ROLES_CONFIGURACION },
  // Fase 115: la sección Web (sitio público), al final. «Consultas del sitio»
  // se mudó de Ventas a acá.
  { to: '/web', roles: AC },
  { to: '/web/consultas', roles: AC },
  { to: '/web/visibilidad', roles: AC },
]
const fase1 = (rol: string) => NAV_FASE_1.filter((i) => !i.roles || i.roles.includes(rol)).map((i) => i.to)

describe('navegación agrupada', () => {
  it.each(['admin', 'employee', 'salesperson', 'technician', 'customer', 'distributor', ''])('rol «%s»: mismos destinos que la lista de Fase 1', (rol) => {
    expect(new Set(destinosPara(rol))).toEqual(new Set(fase1(rol)))
    expect(destinosPara(rol)).toHaveLength(fase1(rol).length)
  })

  const ids = (g: ReturnType<typeof navegacionPara>, grupo: string) => g.find((x) => x.id === grupo)?.entradas.map((e) => e.id)

  it('a la vista lo de todos los días; el resto en «Más»', () => {
    const empleado = acomodarMas(navegacionPara('employee'), 'employee')
    expect(ids(empleado, 'principal')).toEqual(['inicio', 'emails', 'whatsapp', 'chat', 'clientes', 'catalogo', 'ventas', 'compras', 'mantenimiento', 'informes'])
    expect(ids(empleado, 'mas')).toEqual(['actividad', 'precios', 'web', 'configuracion'])
  })

  it('un admin tiene Configuración a la vista, y una sola vez', () => {
    const admin = acomodarMas(navegacionPara('admin'), 'admin')
    expect(ids(admin, 'principal')!.at(-1)).toBe('configuracion')
    expect(ids(admin, 'mas')).not.toContain('configuracion')
  })

  it('sin catálogo público (Torquetools), un admin ve todo sin «Más»', () => {
    const admin = acomodarMas(filtrarPorEmpresa(navegacionPara('admin'), false), 'admin')
    expect(admin).toHaveLength(1)
    expect(ids(admin, 'principal')!.slice(-4)).toEqual(['informes', 'actividad', 'precios', 'configuracion'])
  })

  it('si en «Más» queda muy poco, no hay «Más»', () => {
    const vendedor = acomodarMas(navegacionPara('salesperson'), 'salesperson')
    expect(vendedor).toHaveLength(1)
    expect(ids(vendedor, 'principal')).toEqual(['inicio', 'whatsapp', 'chat', 'clientes', 'catalogo', 'ventas'])
  })

  it.each(['admin', 'employee', 'salesperson', 'technician', 'customer', ''])('rol «%s»: acomodar no saca ni repite nada', (rol) => {
    const todas = (g: ReturnType<typeof navegacionPara>) => g.flatMap((x) => x.entradas.map((e) => e.id)).sort()
    expect(todas(acomodarMas(navegacionPara(rol), rol))).toEqual(todas(navegacionPara(rol)))
  })

  it('la sección Web sólo aparece con catálogo público (Fase 129)', () => {
    expect(ids(filtrarPorEmpresa(navegacionPara('admin'), true), 'mas')).toContain('web')
    expect(ids(filtrarPorEmpresa(navegacionPara('admin'), false), 'mas')).not.toContain('web')
  })

  it('Web lleva el contador de consultas del sitio', () => {
    expect(NAVEGACION.flatMap((g) => g.entradas).find((e) => e.id === 'web')?.contador).toBe('consultas')
  })

  it('un vendedor no ve Compras ni Mantenimiento; los grupos sin enlaces desaparecen', () => {
    const nav = navegacionPara('salesperson')
    const entradas = nav.flatMap((g) => g.entradas.map((e) => e.id))
    expect(entradas).toContain('ventas')
    for (const id of ['compras', 'mantenimiento', 'configuracion', 'informes']) expect(entradas).not.toContain(id)
    expect(navegacionPara('customer').map((g) => g.id)).toEqual(['principal'])
  })

  it('WhatsApp ya no es «próximamente»: lleva a la bandeja de quien puede usarla', () => {
    for (const rol of ROLES_WHATSAPP) {
      const w = navegacionPara(rol).flatMap((g) => g.entradas).find((e) => e.id === 'whatsapp')!
      expect(w.proximamente).toBeUndefined()
      expect(w.destino?.to).toBe('/whatsapp')
    }
  })

  it('technician, customer y el sin rol no ven WhatsApp', () => {
    for (const rol of ['technician', 'customer', 'distributor', '']) {
      const w = navegacionPara(rol).flatMap((g) => g.entradas).find((e) => e.id === 'whatsapp')
      expect(w).toBeUndefined()
    }
  })

  it('Torquetools (España) renombra el menú: Presupuestos y Albaranes de venta', () => {
    const labelDe = (grupos: ReturnType<typeof navegacionPara>, to: string) =>
      grupos.flatMap((g) => g.entradas).flatMap((e) => e.hijos ?? []).find((h) => h.to === to)?.label

    const es = aplicarTerminologia(navegacionPara('admin'), 'torquetools')
    expect(labelDe(es, '/ventas/cotizaciones')).toBe('Presupuestos')
    expect(labelDe(es, '/ventas/entregas')).toBe('Albaranes de venta')
    expect(labelDe(es, '/ventas/pedidos')).toBe('Pedidos')

    // Buscatools (Argentina) no se toca.
    const ar = aplicarTerminologia(navegacionPara('admin'), 'buscatools')
    expect(labelDe(ar, '/ventas/cotizaciones')).toBe('Cotizaciones')
    expect(labelDe(ar, '/ventas/entregas')).toBe('Notas de entrega')
  })

  it('entrada activa por prefijo de ruta (Inicio sólo exacto)', () => {
    const [inicio] = NAVEGACION[0]!.entradas
    // Por id y no por posición: el orden de los grupos cambió en la Fase 27
    // y un test que cuenta posiciones se rompe cada vez que se reordena.
    const ventas = NAVEGACION.flatMap((g) => g.entradas).find((e) => e.id === 'ventas')!
    expect(entradaActiva(inicio!, '/inicio')).toBe(true)
    expect(entradaActiva(inicio!, '/catalogo')).toBe(false)
    expect(entradaActiva(ventas, '/ventas/pedidos/123')).toBe(true)
    expect(entradaActiva(ventas, '/ventas-historicas')).toBe(false)
    expect(entradaActiva(ventas, '/compras/pedidos')).toBe(false)
  })
})

describe('filtrarPorModulos (módulos por empresa)', () => {
  const destinos = (g: ReturnType<typeof navegacionPara>) =>
    g.flatMap((x) => x.entradas.flatMap((e) => (e.destino ? [e.destino.to] : (e.hijos ?? []).map((h) => h.to))))

  it('sin módulos definidos no saca nada', () => {
    const todo = navegacionPara('admin')
    expect(filtrarPorModulos(todo, null)).toEqual(todo)
  })

  it('un distribuidor ve lo básico, precios e informes; ni facturas, ni compras, ni mails', () => {
    const d = destinos(filtrarPorModulos(navegacionPara('admin'), ['precios', 'informes']))
    expect(d).toContain('/catalogo')
    expect(d).toContain('/clientes')
    expect(d).toContain('/ventas/cotizaciones')
    expect(d).toContain('/precios')
    expect(d).toContain('/informes')
    expect(d).toContain('/configuracion')
    for (const fuera of ['/ventas/facturas', '/ventas/pedidos', '/compras/proveedores', '/emails', '/whatsapp', '/mantenimiento/activos']) {
      expect(d).not.toContain(fuera)
    }
  })
})
