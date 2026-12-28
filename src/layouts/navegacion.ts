import type { IconName } from '@/components/icons/Icon'
import { ROLES_EMAILS } from '@/modules/emails/lib/permisos'
import { ROLES_WHATSAPP } from '@/modules/whatsapp/lib/permisos'
import { ROLES_CHAT } from '@/modules/chat/lib/permisos'
import { ROLES_INFORMES } from '@/modules/informes/lib/permisos'
import { ROLES_CONFIGURACION } from '@/modules/configuracion/lib/permisos'
import { rutaHabilitada } from '@/features/empresa/modulos'

/**
 * Navegación del shell (Fase 13 · E2): agrupada, pero con EXACTAMENTE los
 * mismos destinos y los mismos roles que la lista plana de Fase 1.
 * `navegacion.test.ts` lo compara rol por rol.
 *
 * Ocultar un enlace es una cortesía, no el control de acceso: lo que protege
 * los datos es RLS (y las RPC). Un ítem sin `roles` lo ve cualquiera.
 */

/** Los roles que escriben en Compras: el conjunto de `app.current_writer_company_ids()`. */
const ESCRIBEN_COMPRAS = ['admin', 'employee'] as const

/**
 * Quién ve las listas de precios (Fase 49). Son costos: información
 * comercial. Coincide con `app.current_internal_company_ids()`, que es lo que
 * de verdad protege los datos — esconder el enlace es una cortesía.
 */
const SOLO_INTERNOS = ['admin', 'employee'] as const

/**
 * Los roles de Mantenimiento. Hoy el mismo conjunto que Compras, pero por su
 * propia razón: `app.current_maintenance_company_ids()` es admin + employee.
 * Son dos helpers distintos y pueden divergir, así que son dos constantes.
 */
const ESCRIBEN_MANTENIMIENTO = ['admin', 'employee'] as const

export interface Destino {
  to: string
  label: string
  /** Coincidencia exacta (sólo Inicio). */
  end?: boolean
  roles?: readonly string[]
}

export interface EntradaNav {
  id: string
  label: string
  icon: IconName
  /** Hoja: navega directo. */
  destino?: Destino
  /** Módulo con subsecciones: se despliega. */
  hijos?: Destino[]
  /** Visible pero sin enlace (módulo todavía no migrado). */
  proximamente?: boolean
  /**
   * Qué contador de sin leer lleva la entrada (Fase 27 · E3).
   *
   * El número no vive acá: esto dice CUÁL mostrar, y quien dibuja el menú lo
   * pide. Así la navegación sigue siendo una lista de destinos y no algo que
   * consulta la base.
   */
  contador?: 'emails' | 'whatsapp' | 'chat' | 'consultas'
}

export interface GrupoNav {
  id: string
  /** `null`: sin título. */
  label: string | null
  /** Se muestra cerrado, detrás de un botón con su nombre. */
  plegable?: boolean
  entradas: EntradaNav[]
}

/**
 * El menú corto (2026-12-23): a la vista, lo de todos los días; el resto en
 * «Más». No se separa por rol porque la gente de adentro es admin o employee,
 * y los dos ven lo mismo. Nada cambia de ruta ni de permisos.
 *
 * 2026-12-28, pedido de Jano: WhatsApp y Chat van debajo de Emails (son la
 * misma tarea: contestar) y Mantenimiento debajo de Compras.
 */
export const NAVEGACION: GrupoNav[] = [
  {
    id: 'principal',
    label: null,
    entradas: [
      { id: 'inicio', label: 'Inicio', icon: 'home', destino: { to: '/inicio', label: 'Inicio', end: true } },
      { id: 'emails', label: 'Emails', icon: 'mail', contador: 'emails', destino: { to: '/emails', label: 'Emails', roles: ROLES_EMAILS } },
      { id: 'whatsapp', label: 'WhatsApp', icon: 'message-circle', contador: 'whatsapp', destino: { to: '/whatsapp', label: 'WhatsApp', roles: ROLES_WHATSAPP } },
      // Fase 28 · E15: el único que no habla con afuera.
      { id: 'chat', label: 'Chat', icon: 'message-square', contador: 'chat', destino: { to: '/chat', label: 'Chat', roles: ROLES_CHAT } },
      { id: 'clientes', label: 'Clientes', icon: 'users', destino: { to: '/clientes', label: 'Clientes' } },
      { id: 'catalogo', label: 'Catálogo', icon: 'package', destino: { to: '/catalogo', label: 'Catálogo' } },
      {
        id: 'ventas',
        label: 'Ventas',
        icon: 'cart',
        hijos: [
          { to: '/ventas/cotizaciones', label: 'Cotizaciones' },
          { to: '/ventas/pedidos', label: 'Pedidos' },
          { to: '/ventas/entregas', label: 'Notas de entrega' },
          // Fase 238: lo vendido que falta entregar, acumulado por producto.
          { to: '/ventas/pendiente-entregar', label: 'Pendiente de entregar' },
          { to: '/ventas/facturas', label: 'Facturas' },
        ],
      },
      {
        id: 'compras',
        label: 'Compras',
        icon: 'truck',
        hijos: [
          { to: '/compras/proveedores', label: 'Proveedores', roles: ESCRIBEN_COMPRAS },
          // Los nombres que usa la empresa, con su abreviatura de numeración:
          // PAP para el pedido a proveedor y NTEP para la nota de entrega de
          // proveedor, que es la que ya numera `goods_receipts.series_code`.
          { to: '/compras/pedidos', label: 'Pedidos de compra', roles: ESCRIBEN_COMPRAS },
          { to: '/compras/recepciones', label: 'Notas de entrega de proveedor', roles: ESCRIBEN_COMPRAS },
          // Fase 238: lo pedido a proveedores que falta recibir, por producto.
          { to: '/compras/pendiente-recibir', label: 'Pendiente de recibir', roles: ESCRIBEN_COMPRAS },
          // «de proveedor» como sus hermanas: desde la Fase 29 · E7 hay
          // Facturas en Ventas, y dos entradas con el mismo nombre en el
          // mismo menú no se distinguen —ni a simple vista ni con un lector
          // de pantalla, que las lee como dos enlaces idénticos—.
          { to: '/compras/facturas', label: 'Facturas de proveedor', roles: ESCRIBEN_COMPRAS },
        ],
      },
      {
        id: 'mantenimiento',
        label: 'Mantenimiento',
        icon: 'wrench',
        hijos: [
          { to: '/mantenimiento/activos', label: 'Equipos', roles: ESCRIBEN_MANTENIMIENTO },
          { to: '/mantenimiento/ordenes', label: 'Órdenes de servicio', roles: ESCRIBEN_MANTENIMIENTO },
          { to: '/mantenimiento/lotes', label: 'Lotes de cotización', roles: ESCRIBEN_MANTENIMIENTO },
          { to: '/mantenimiento/modelos', label: 'Modelos', roles: ESCRIBEN_MANTENIMIENTO },
          { to: '/mantenimiento/historico', label: 'Histórico', roles: ESCRIBEN_MANTENIMIENTO },
        ],
      },
      { id: 'informes', label: 'Informes', icon: 'bar-chart', destino: { to: '/informes', label: 'Informes', roles: ROLES_INFORMES } },
    ],
  },
  {
    id: 'mas',
    label: 'Más',
    plegable: true,
    entradas: [
      // 2026-12-17: qué hizo cada uno y quién está conectado.
      {
        id: 'actividad',
        label: 'Actividad del equipo',
        icon: 'eye',
        destino: { to: '/actividad', label: 'Actividad del equipo', roles: SOLO_INTERNOS },
      },
      // Los precios que MANDA el fabricante, no los de venta. Sólo roles
      // internos: un costo es información comercial, y RLS lo vuelve a decidir
      // (`app.current_internal_company_ids()`).
      {
        id: 'precios',
        label: 'Listas de precios',
        icon: 'inbox',
        destino: { to: '/precios', label: 'Listas de precios', roles: SOLO_INTERNOS },
      },
      // El sitio público (Fase 115): lo que ven los clientes.
      {
        id: 'web',
        label: 'Web',
        icon: 'external-link',
        contador: 'consultas',
        hijos: [
          { to: '/web', label: 'Métricas', roles: SOLO_INTERNOS, end: true },
          { to: '/web/consultas', label: 'Consultas del sitio', roles: SOLO_INTERNOS },
          { to: '/web/visibilidad', label: 'Visibilidad', roles: SOLO_INTERNOS },
        ],
      },
      // Para un admin sube al menú principal: ver `acomodarMas`.
      {
        id: 'configuracion',
        label: 'Configuración',
        icon: 'sliders',
        destino: { to: '/configuracion', label: 'Configuración', roles: ROLES_CONFIGURACION },
      },
    ],
  },
]

/** Con menos que esto, «Más» sería un clic de más: va todo a la vista. */
const MINIMO_EN_MAS = 3

/**
 * El último paso, con el menú ya filtrado: a un admin le deja Configuración a
 * la vista, y si en «Más» queda muy poco (un vendedor, un distribuidor), lo
 * suma al menú principal.
 */
export function acomodarMas(grupos: GrupoNav[], rol: string): GrupoNav[] {
  const principal = grupos.find((g) => g.id === 'principal')
  const mas = grupos.find((g) => g.id === 'mas')
  if (!principal || !mas) return grupos
  const suben = (e: EntradaNav) => rol === 'admin' && e.id === 'configuracion'
  const resto = mas.entradas.filter((e) => !suben(e))
  if (resto.length < MINIMO_EN_MAS) return [{ ...principal, entradas: [...principal.entradas, ...mas.entradas] }]
  return [
    { ...principal, entradas: [...principal.entradas, ...mas.entradas.filter(suben)] },
    { ...mas, entradas: resto },
  ]
}

/**
 * Términos de venta propios de cada empresa (Fase 114).
 *
 * España (Torquetools) llama «Presupuestos» a las cotizaciones y «Albaranes de
 * venta» a las notas de entrega. La RUTA no cambia —es la misma pantalla—, sólo
 * la etiqueta del menú. Por slug y no por moneda porque el menú no tiene la
 * moneda a mano y el slug es estable; el título del documento sí se decide por
 * la moneda (ver `tituloDocumento`).
 */
const TERMINOS_POR_SLUG: Record<string, Record<string, string>> = {
  torquetools: {
    '/ventas/cotizaciones': 'Presupuestos',
    '/ventas/entregas': 'Albaranes de venta',
  },
}

/**
 * La sección Web administra el sitio PÚBLICO, así que sólo tiene sentido en una
 * empresa que tiene catálogo público (hoy sólo Buscatools). En las demás se
 * saca entera.
 */
export function filtrarPorEmpresa(grupos: GrupoNav[], catalogoPublico: boolean): GrupoNav[] {
  if (catalogoPublico) return grupos
  return grupos
    .map((g) => ({ ...g, entradas: g.entradas.filter((e) => e.id !== 'web') }))
    .filter((g) => g.entradas.length > 0)
}

/**
 * Saca lo que la empresa no tiene habilitado (módulos por empresa, 2026-11-27).
 * Con `modulos` nulo no saca nada: es «todos». Un módulo que se queda sin
 * hijos se va entero, y un grupo vacío también.
 */
export function filtrarPorModulos(grupos: GrupoNav[], modulos: readonly string[] | null | undefined): GrupoNav[] {
  if (modulos == null) return grupos
  return grupos
    .map((g) => ({
      ...g,
      entradas: g.entradas.flatMap<EntradaNav>((e) => {
        // Un distribuidor arranca en el catálogo: el Inicio (tablero de la
        // empresa) es de más para él (2026-11-30, «mientras menos cosas, mejor»).
        if (e.id === 'inicio') return []
        if (e.destino) return rutaHabilitada(e.destino.to, modulos) ? [e] : []
        if (!e.hijos) return [e]
        const hijos = e.hijos.filter((h) => rutaHabilitada(h.to, modulos))
        return hijos.length ? [{ ...e, hijos }] : []
      }),
    }))
    .filter((g) => g.entradas.length > 0)
}

/** Reemplaza las etiquetas del menú por las que usa la empresa activa. */
export function aplicarTerminologia(grupos: GrupoNav[], companySlug: string | undefined): GrupoNav[] {
  const overrides = TERMINOS_POR_SLUG[companySlug ?? '']
  if (!overrides) return grupos
  return grupos.map((g) => ({
    ...g,
    entradas: g.entradas.map((e) =>
      e.hijos
        ? { ...e, hijos: e.hijos.map((h) => (overrides[h.to] ? { ...h, label: overrides[h.to]! } : h)) }
        : e,
    ),
  }))
}

const permitido = (d: Destino, rol: string) => !d.roles || d.roles.includes(rol)

/**
 * La navegación que corresponde a un rol: hijos filtrados, módulos sin hijos
 * visibles y grupos vacíos fuera. «Próximamente» se muestra a todos, como hoy.
 */
export function navegacionPara(rol: string): GrupoNav[] {
  return NAVEGACION.map((g) => ({
    ...g,
    entradas: g.entradas.flatMap<EntradaNav>((e) => {
      if (e.proximamente) return [e]
      if (e.destino) return permitido(e.destino, rol) ? [e] : []
      const hijos = (e.hijos ?? []).filter((h) => permitido(h, rol))
      return hijos.length ? [{ ...e, hijos }] : []
    }),
  })).filter((g) => g.entradas.length > 0)
}

/** Todos los destinos navegables de un rol, en orden (para tests y el drawer compacto). */
export function destinosPara(rol: string): string[] {
  return navegacionPara(rol).flatMap((g) => g.entradas.flatMap((e) => (e.destino ? [e.destino.to] : (e.hijos ?? []).map((h) => h.to))))
}

/** ¿La ruta actual pertenece a esta entrada? (para desplegar el módulo activo) */
/**
 * Las secciones con color propio en el menú, uno distinto para cada una (los
 * colores están en `Shell.module.css`). Va en la entrada siempre, no sólo
 * cuando se está adentro: así se distinguen de un vistazo. Inicio,
 * Configuración y lo de «Más» quedan neutros.
 */
const SECCIONES_CON_COLOR = new Set([
  'emails',
  'whatsapp',
  'chat',
  'clientes',
  'catalogo',
  'ventas',
  'compras',
  'mantenimiento',
  'informes',
])

export function seccionDe(id: string): string | undefined {
  return SECCIONES_CON_COLOR.has(id) ? id : undefined
}

export function entradaActiva(e: EntradaNav, pathname: string): boolean {
  const coincide = (to: string, end?: boolean) => (end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`))
  if (e.destino) return coincide(e.destino.to, e.destino.end)
  return (e.hijos ?? []).some((h) => coincide(h.to))
}
