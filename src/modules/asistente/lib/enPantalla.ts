import type { Destino, TipoDocumento } from '../services/asistente'
import type { ConsultaDeVoz } from '../services/voz'

/**
 * Lo que la voz hace EN LA PANTALLA de quien habla (2026-12-29).
 *
 * «Abrímela», «mostrame los pedidos de Mirgor», «bajá», «¿dónde está el total?».
 * Corre en el navegador, sin pasar por el servidor: es instantáneo.
 *
 * SÓLO ABRE, MUEVE, SEÑALA Y LEE. No aprieta botones ni escribe en ningún
 * campo: por acá no se puede crear, cambiar ni mandar nada.
 */

export type TipoAbrible = 'producto' | 'cliente' | 'proveedor' | TipoDocumento

/** Las secciones que se piden por su nombre. Las mismas de `PANTALLAS` en el servidor. */
export const SECCIONES: Record<string, { ruta: string; titulo: string }> = {
  inicio: { ruta: '/inicio', titulo: 'Inicio' },
  catalogo: { ruta: '/catalogo', titulo: 'Catálogo' },
  clientes: { ruta: '/clientes', titulo: 'Clientes' },
  cotizaciones: { ruta: '/ventas/cotizaciones', titulo: 'Cotizaciones' },
  pedidos: { ruta: '/ventas/pedidos', titulo: 'Pedidos' },
  notas_de_entrega: { ruta: '/ventas/entregas', titulo: 'Notas de entrega' },
  pendiente_de_entregar: { ruta: '/ventas/pendiente-entregar', titulo: 'Pendiente de entregar' },
  facturas: { ruta: '/ventas/facturas', titulo: 'Facturas' },
  proveedores: { ruta: '/compras/proveedores', titulo: 'Proveedores' },
  pedidos_de_compra: { ruta: '/compras/pedidos', titulo: 'Pedidos de compra' },
  notas_de_entrega_del_proveedor: { ruta: '/compras/recepciones', titulo: 'Notas de entrega de proveedor' },
  pendiente_de_recibir: { ruta: '/compras/pendiente-recibir', titulo: 'Pendiente de recibir' },
  facturas_de_proveedor: { ruta: '/compras/facturas', titulo: 'Facturas de proveedor' },
  equipos: { ruta: '/mantenimiento/activos', titulo: 'Equipos' },
  ordenes_de_servicio: { ruta: '/mantenimiento/ordenes', titulo: 'Órdenes de servicio' },
  informes: { ruta: '/informes', titulo: 'Informes' },
  emails: { ruta: '/emails', titulo: 'Emails' },
  whatsapp: { ruta: '/whatsapp', titulo: 'WhatsApp' },
  chat: { ruta: '/chat', titulo: 'Chat' },
  actividad_del_equipo: { ruta: '/actividad', titulo: 'Actividad del equipo' },
  listas_de_precios: { ruta: '/precios', titulo: 'Listas de precios' },
  configuracion: { ruta: '/configuracion', titulo: 'Configuración' },
}
/** Las que leen `?q=` de la dirección. */
const CON_BUSCADOR = new Set([
  'catalogo', 'clientes', 'cotizaciones', 'pedidos', 'notas_de_entrega', 'facturas', 'proveedores',
  'pedidos_de_compra', 'notas_de_entrega_del_proveedor', 'facturas_de_proveedor', 'equipos', 'ordenes_de_servicio',
])
const CON_FECHAS = new Set([
  'cotizaciones', 'pedidos', 'notas_de_entrega', 'facturas', 'pedidos_de_compra',
  'notas_de_entrega_del_proveedor', 'facturas_de_proveedor', 'ordenes_de_servicio',
])
const CON_ESTADO = new Set(['cotizaciones', 'pedidos', 'notas_de_entrega', 'facturas', 'pedidos_de_compra', 'facturas_de_proveedor'])

/** Lo que se lee de una casilla o de un chat es privado: no viaja a Google. */
const PRIVADAS = /^\/(emails|whatsapp|chat)(\/|$)/
/** Altas a medio cargar: salir puede perder lo escrito. */
const CARGANDO = /\/(nuevo|nueva|redactar)$/

/** La mano que se ve en la pantalla: dónde está, qué marca y qué dice. */
export interface Mano {
  x: number
  y: number
  texto: string
  tocando: boolean
  marco: { x: number; y: number; ancho: number; alto: number } | null
}

export interface PiezasDePantalla {
  navegar: (ruta: string | -1) => void
  /** La ruta de un producto, documento, cliente o proveedor; o por qué no. */
  buscar: (tipo: TipoAbrible, referencia: string) => Promise<{ ruta: string } | { error: string }>
  mostrar: (m: Mano | null) => void
  esperar?: (ms: number) => Promise<void>
}

const dormir = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))
const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
const cadena = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const fecha = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(cadena(v)) ? cadena(v) : '')

const zona = () => document.querySelector<HTMLElement>('main')
const seVe = (e: Element) => {
  const r = e.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/** Se ve ahora mismo, sin bajar ni desplegar nada. */
const aLaVista = (e: Element) => {
  const r = e.getBoundingClientRect()
  return seVe(e) && r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth
}
const enlaceA = (ruta: string) =>
  [...document.querySelectorAll('a[href]')].find((a) => a.getAttribute('href') === ruta && aLaVista(a)) ?? null

/** El elemento más chico de la pantalla que dice eso. */
export function encontrar(raiz: ParentNode, texto: string): HTMLElement | null {
  const q = plano(texto)
  if (q === '') return null
  let mejor: HTMLElement | null = null
  let largo = Infinity
  for (const e of raiz.querySelectorAll<HTMLElement>('*')) {
    const t = plano(e.textContent)
    // `<=`: con el mismo texto gana el de más adentro.
    if (t.length <= largo && t.includes(q) && seVe(e)) {
      mejor = e
      largo = t.length
    }
  }
  return mejor
}

const MAX_LEIDO = 4_000

export function crearPantalla(p: PiezasDePantalla) {
  const esperar = p.esperar ?? dormir
  const quieto = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  let ultima: Mano | null = null
  let vuelta = 0

  const mostrar = (m: Mano, ms = 3_500) => {
    ultima = m
    p.mostrar(m)
    const mia = ++vuelta
    void esperar(ms).then(() => {
      if (mia !== vuelta) return
      ultima = null
      p.mostrar(null)
    })
  }

  /** Lleva la mano hasta ahí y hace como que toca. */
  const tocar = async (e: Element | null, texto: string) => {
    // Sin nada que tocar va al medio de arriba: sobre un botón ajeno, confunde.
    const r = e && aLaVista(e) ? e.getBoundingClientRect() : null
    const m: Mano = {
      x: r ? r.left + Math.min(r.width / 2, 160) : window.innerWidth / 3,
      y: r ? r.top + r.height / 2 : 64,
      texto,
      tocando: false,
      marco: null,
    }
    if (ultima === null) mostrar({ ...m, x: window.innerWidth - 120, y: window.innerHeight - 60 })
    await esperar(30)
    mostrar(m)
    await esperar(quieto() ? 0 : 420)
    mostrar({ ...m, tocando: true })
    await esperar(quieto() ? 0 : 160)
    mostrar(m)
  }

  /** ¿Llegó? Si no, casi siempre es el aviso de cambios sin guardar. */
  const llegar = async (ruta: string) => {
    const camino = ruta.split('?')[0]!
    for (let i = 0; i < 20; i++) {
      if (decodeURI(window.location.pathname) === decodeURI(camino)) return true
      await esperar(50)
    }
    return false
  }

  const ir = async (ruta: string, titulo: string, enlace: Element | null) => {
    await tocar(enlace, `Abriendo ${titulo}`)
    p.navegar(ruta)
    if (await llegar(ruta)) {
      // Lo nuevo se ve desde arriba, no donde había quedado lo anterior.
      window.scrollTo({ top: 0, behavior: 'auto' })
      return bien(`Abierto en la pantalla: ${titulo}.`, titulo)
    }
    return mal('No se abrió: hay cambios sin guardar y la pantalla está preguntando qué hacer. Decíselo.', 'Hay cambios sin guardar')
  }

  const abrir = async (a: Record<string, unknown>) => {
    const tipo = cadena(a['tipo']) as TipoAbrible
    const referencia = cadena(a['referencia'])
    if (referencia === '') return mal('Falta qué abrir.', 'Faltó qué abrir')
    const r = await p.buscar(tipo, referencia)
    if ('error' in r) return mal(r.error, r.error)
    // Si está a la vista, la mano va al renglón.
    return ir(r.ruta, referencia, enlaceA(r.ruta) ?? encontrar(zona() ?? document, referencia))
  }

  const seccion = async (a: Record<string, unknown>) => {
    const id = cadena(a['pantalla'])
    const s = Object.hasOwn(SECCIONES, id) ? SECCIONES[id] : undefined
    if (!s) return mal('No conozco esa pantalla.', 'No conozco esa pantalla')
    const q = new URLSearchParams()
    const buscar = cadena(a['buscar'])
    if (buscar !== '' && CON_BUSCADOR.has(id)) q.set('q', buscar)
    if (cadena(a['estado']) !== '' && CON_ESTADO.has(id)) q.set('estado', cadena(a['estado']))
    if (CON_FECHAS.has(id)) {
      if (fecha(a['desde'])) q.set('desde', fecha(a['desde']))
      if (fecha(a['hasta'])) q.set('hasta', fecha(a['hasta']))
    }
    const cola = q.toString()
    const titulo = q.has('q') ? `${s.titulo} · ${buscar}` : s.titulo
    return ir(cola === '' ? s.ruta : `${s.ruta}?${cola}`, titulo, enlaceA(s.ruta))
  }

  const mover = async (a: Record<string, unknown>) => {
    const suave: ScrollBehavior = quieto() ? 'auto' : 'smooth'
    const paso = window.innerHeight * 0.75
    const alto = document.documentElement.scrollHeight
    switch (cadena(a['hacia'])) {
      case 'abajo':
        window.scrollBy({ top: paso, behavior: suave })
        return bien('Bajé.', 'Más abajo')
      case 'arriba':
        window.scrollBy({ top: -paso, behavior: suave })
        return bien('Subí.', 'Más arriba')
      case 'principio':
        window.scrollTo({ top: 0, behavior: suave })
        return bien('Estoy al principio.', 'Al principio')
      case 'final':
        window.scrollTo({ top: alto, behavior: suave })
        return bien('Estoy al final.', 'Al final')
      case 'atras': {
        const antes = window.location.href
        p.navegar(-1)
        for (let i = 0; i < 20 && window.location.href === antes; i++) await esperar(50)
        return window.location.href === antes ? mal('No pude volver: puede haber cambios sin guardar.', 'No pude volver') : bien('Volví a la pantalla anterior.', 'Pantalla anterior')
      }
      default:
        return mal('No sé moverme así.', 'No sé moverme así')
    }
  }

  const senalar = async (a: Record<string, unknown>) => {
    const texto = cadena(a['texto'])
    const e = encontrar(zona() ?? document, texto)
    if (!e) return mal(`En la pantalla no está «${texto}». Leela con leer_pantalla y probá con lo que dice.`, `No está «${texto}»`)
    e.scrollIntoView?.({ block: 'center', behavior: 'auto' })
    await esperar(60)
    const r = e.getBoundingClientRect()
    mostrar({
      x: r.left + r.width / 2,
      y: r.bottom,
      texto: '',
      tocando: false,
      marco: { x: r.left, y: r.top, ancho: r.width, alto: r.height },
    }, 9_000)
    return bien(`Lo estoy señalando en la pantalla.`, texto)
  }

  const leer = async () => {
    if (PRIVADAS.test(window.location.pathname)) {
      return mal('Los mails y los chats son privados: por voz no los leo.', 'No leo mails ni chats')
    }
    const z = zona()
    // Recién abierta puede estar cargando.
    for (let i = 0; i < 30 && z && (z.querySelector('[aria-busy="true"]') || /^\s*Cargando/.test(z.innerText ?? '')); i++) await esperar(100)
    const t = (z?.innerText ?? z?.textContent ?? '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()
    return bien(
      JSON.stringify({ pantalla: window.location.pathname, dice: t.slice(0, MAX_LEIDO), cortado: t.length > MAX_LEIDO }),
      'Pantalla leída',
    )
  }

  const acciones: Record<string, (a: Record<string, unknown>) => Promise<ConsultaDeVoz>> = {
    abrir_en_pantalla: abrir,
    ir_a_pantalla: seccion,
    mover_pantalla: mover,
    senalar_en_pantalla: senalar,
    leer_pantalla: leer,
  }

  /** `null`: no es de la pantalla, la resuelve el servidor. */
  return (nombre: string, a: Record<string, unknown>): Promise<ConsultaDeVoz> | null => {
    const accion = Object.hasOwn(acciones, nombre) ? acciones[nombre] : undefined
    if (!accion) return null
    const sale = nombre === 'abrir_en_pantalla' || nombre === 'ir_a_pantalla' || a['hacia'] === 'atras'
    if (sale && CARGANDO.test(window.location.pathname) && a['salir_igual'] !== true) {
      return Promise.resolve(
        mal('Hay una carga abierta y podría perderse. Preguntale si la dejás; si dice que sí, repetí con salir_igual en true.', 'Hay una carga abierta'),
      )
    }
    return accion(a)
  }
}

const respuesta = (texto: string, resumen: string, error: boolean): ConsultaDeVoz => ({
  texto,
  resumen,
  error,
  destino: null as Destino | null,
  detalle: {},
  productos: [],
})
const bien = (texto: string, resumen: string) => respuesta(texto, resumen, false)
const mal = (texto: string, resumen: string) => respuesta(JSON.stringify({ error: texto }), resumen, true)
