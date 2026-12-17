/**
 * Lo que la pantalla muestra de cada paso, y adónde la lleva (2026-12-17).
 *
 * El panel del Asistente cuenta en vivo qué hace —«Buscando en el catálogo:
 * PH2 → 135 resultados»— y, cuando abre o crea algo, la pantalla de al lado va
 * ahí. Las dos cosas salen de acá: de los argumentos con que se llamó a la
 * herramienta y del JSON que devolvió.
 *
 * ES PURO A PROPÓSITO. Recibe texto y devuelve datos chicos: no consulta nada,
 * no sabe de rutas del front —eso lo resuelve la pantalla— y se prueba sin
 * base ni modelo.
 *
 * Lo que sale de acá viaja a la pantalla de quien preguntó y nada más: son SUS
 * datos, leídos con SU sesión. Igual se recorta: un argumento puede ser el
 * cuerpo entero de un mail, y la pantalla sólo necesita una línea.
 */

/** Los documentos que se pueden abrir. Los mismos tipos de `buscar_documentos`. */
export const DOCUMENTOS = [
  'cotizacion',
  'pedido',
  'remito',
  'factura',
  'pedido_compra',
  'recepcion',
  'factura_proveedor',
] as const
export type TipoDocumento = (typeof DOCUMENTOS)[number]

/** Adónde llevar la pantalla. La ruta la arma el front: acá sólo QUÉ es. */
export type Destino =
  | { tipo: 'producto'; sku: string }
  | { tipo: 'documento'; doc: TipoDocumento; numero: string; id?: string }

export type Detalle = Record<string, string | number | boolean>

export interface ParaPantalla {
  /** Una línea: «135 resultados», «Creada COTI02870», el error. Puede ser ''. */
  resumen: string
  error: boolean
  destino: Destino | null
}

const MAX_TEXTO = 90
const MAX_RESUMEN = 140

const recortar = (s: string, n: number): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`
}

/**
 * Los argumentos, achicados para mostrarlos.
 *
 * Texto recortado, números y sí/no tal cual, listas por su largo (la pantalla
 * dice «3 renglones», no los renglones) y lo demás afuera.
 */
export function detalleDe(argumentos: Record<string, unknown>): Detalle {
  const d: Detalle = {}
  for (const [k, v] of Object.entries(argumentos)) {
    if (typeof v === 'string') {
      if (v.trim() !== '') d[k] = recortar(v, MAX_TEXTO)
    } else if (typeof v === 'number' && Number.isFinite(v)) d[k] = v
    else if (typeof v === 'boolean') d[k] = v
    else if (Array.isArray(v)) d[k] = v.length
  }
  return d
}

const cadena = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

const esDocumento = (v: unknown): v is TipoDocumento =>
  typeof v === 'string' && (DOCUMENTOS as readonly string[]).includes(v)

/** Herramientas que trabajan sobre UN producto: la pantalla va a su ficha. */
const DE_UN_PRODUCTO = new Set([
  'ficha_producto',
  'crear_producto',
  'actualizar_producto',
  'ajustar_stock',
  'ver_fotos_producto',
  'foto_principal',
  'quitar_foto_producto',
])

/** Las que crean un documento, y bajo qué clave devuelven su número. */
const CREA_DOCUMENTO: Record<string, { clave: string; doc: TipoDocumento }> = {
  crear_cotizacion: { clave: 'numero', doc: 'cotizacion' },
  editar_cotizacion: { clave: 'numero', doc: 'cotizacion' },
  convertir_a_pedido: { clave: 'pedido', doc: 'pedido' },
  crear_entrega: { clave: 'entrega', doc: 'remito' },
  crear_factura: { clave: 'factura', doc: 'factura' },
  crear_pedido_compra: { clave: 'pedido_compra', doc: 'pedido_compra' },
  registrar_recepcion: { clave: 'recepcion', doc: 'recepcion' },
  registrar_factura_proveedor: { clave: 'factura_proveedor', doc: 'factura_proveedor' },
}

function destinoDe(nombre: string, argumentos: Record<string, unknown>, o: Record<string, unknown>): Destino | null {
  if (DE_UN_PRODUCTO.has(nombre)) {
    const sku = cadena(o['sku']) || cadena(argumentos['sku'])
    return sku === '' ? null : { tipo: 'producto', sku }
  }
  const crea = CREA_DOCUMENTO[nombre]
  if (crea) {
    const numero = cadena(o[crea.clave])
    if (numero === '') return null
    const id = cadena(o['id'])
    return nombre === 'crear_cotizacion' && id !== ''
      ? { tipo: 'documento', doc: crea.doc, numero, id }
      : { tipo: 'documento', doc: crea.doc, numero }
  }
  if (nombre === 'ver_documento' || nombre === 'cambiar_estado') {
    const numero = cadena(o['numero'])
    const doc = o['tipo'] ?? argumentos['tipo']
    return numero !== '' && esDocumento(doc) ? { tipo: 'documento', doc, numero } : null
  }
  return null
}

const CLAVES_NUMERO = ['numero', 'pedido', 'entrega', 'factura', 'pedido_compra', 'recepcion', 'factura_proveedor']

function resumenDe(nombre: string, o: Record<string, unknown>): string {
  const numero = CLAVES_NUMERO.map((k) => cadena(o[k])).find((v) => v !== '') ?? ''
  const sku = cadena(o['sku'])

  if (o['ya_existia'] === true) return `Ya existía${numero ? ` ${numero}` : sku ? ` ${sku}` : ''}`
  if (o['creada'] === true || o['creado'] === true) {
    return `Creado${numero ? ` ${numero}` : sku ? ` ${sku}` : ''}`
  }
  if (o['editada'] === true) return `Guardada ${numero}`.trim()
  if (o['borrador_guardado'] === true) return 'Quedó como borrador'
  if (nombre === 'mandar_chat' && o['enviado'] === true) {
    const a = cadena(o['a'])
    // «el grupo Equipo» → «al grupo Equipo».
    return a === '' ? 'Mandado por el chat' : `Mandado ${a.startsWith('el ') ? `al ${a.slice(3)}` : `a ${a}`}`
  }
  if (o['enviado'] === true) return 'Enviado'
  if (nombre === 'asignar_email') {
    const a = cadena(o['asignado_a'])
    return a === '' ? 'Sin asignar' : a === 'vos' ? 'A tu cargo' : `A cargo de ${a}`
  }
  if (nombre === 'ver_documento' && numero !== '') return numero
  if (nombre === 'ficha_producto' && sku !== '') return sku

  // El borrador de una cotización: su «total» es plata, no una cantidad de
  // resultados (salía «→ 87.6 resultados», 2026-12-17).
  if (nombre === 'preparar_cotizacion') {
    const faltan = typeof o['sin_resolver'] === 'number' ? o['sin_resolver'] : 0
    if (faltan > 0) return faltan === 1 ? '1 renglón sin resolver' : `${faltan} renglones sin resolver`
    const total = typeof o['total'] === 'number' ? o['total'] : null
    const moneda = cadena(o['moneda'])
    return total === null
      ? 'Borrador listo'
      : `Borrador listo · ${moneda ? `${moneda} ` : ''}${total.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }

  // Una cantidad es un entero: un importe no se cuenta como resultados.
  const entero = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null)
  const n = entero(o['resultados']) ?? entero(o['total'])
  if (n !== null) return n === 1 ? '1 resultado' : `${n} resultados`
  const lista = Object.values(o).find(Array.isArray)
  if (lista) return lista.length === 1 ? '1 resultado' : `${lista.length} resultados`
  return ''
}

/** El resultado de una herramienta, en lo poco que la pantalla necesita. */
export function paraPantalla(nombre: string, argumentos: Record<string, unknown>, texto: string): ParaPantalla {
  let datos: unknown
  try {
    // Un texto cortado por largo trae una cola que ya no es JSON: se saca.
    datos = JSON.parse(texto.replace(/\n\[…cortado[^\]]*\]$/, ''))
  } catch {
    return { resumen: '', error: false, destino: null }
  }
  if (Array.isArray(datos)) {
    return { resumen: datos.length === 1 ? '1 resultado' : `${datos.length} resultados`, error: false, destino: null }
  }
  if (datos === null || typeof datos !== 'object') return { resumen: '', error: false, destino: null }
  const o = datos as Record<string, unknown>
  if (typeof o['error'] === 'string' && o['error'].trim() !== '') {
    return { resumen: recortar(o['error'], MAX_RESUMEN), error: true, destino: null }
  }
  return { resumen: recortar(resumenDe(nombre, o), MAX_RESUMEN), error: false, destino: destinoDe(nombre, argumentos, o) }
}

/** Un paso que corre el proveedor (buscar o leer en internet). `ref` es su id propio. */
export type EventoServidor =
  | { fase: 'inicio'; ref: string; nombre: string; detalle: Detalle }
  | { fase: 'fin'; ref: string; resumen: string; error: boolean }

/**
 * Un bloque terminado de Claude, si es de la búsqueda o la lectura web.
 *
 * Esas herramientas las corre Anthropic de su lado y vuelven como bloques de
 * la respuesta: `server_tool_use` cuando las pide (con la búsqueda o la
 * dirección) y `*_tool_result` con lo que encontró.
 */
export function eventoDelBloqueWeb(b: unknown): EventoServidor | null {
  if (b === null || typeof b !== 'object') return null
  const o = b as Record<string, unknown>
  if (o['type'] === 'server_tool_use') {
    const ref = cadena(o['id'])
    const nombre = cadena(o['name'])
    if (ref === '' || (nombre !== 'web_search' && nombre !== 'web_fetch')) return null
    const input = (o['input'] ?? {}) as Record<string, unknown>
    return { fase: 'inicio', ref, nombre, detalle: detalleDe(input) }
  }
  if (o['type'] === 'web_search_tool_result' || o['type'] === 'web_fetch_tool_result') {
    const ref = cadena(o['tool_use_id'])
    if (ref === '') return null
    const c = o['content']
    if (Array.isArray(c)) {
      return { fase: 'fin', ref, resumen: c.length === 1 ? '1 resultado' : `${c.length} resultados`, error: false }
    }
    const tipo = c && typeof c === 'object' ? cadena((c as Record<string, unknown>)['type']) : ''
    const falla = tipo.endsWith('_error')
    return { fase: 'fin', ref, resumen: falla ? 'No se pudo' : '', error: falla }
  }
  return null
}
