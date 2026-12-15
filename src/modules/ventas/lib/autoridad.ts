/**
 * Autoridad de numeración en Ventas (Fase 12, E2.5).
 *
 * Mientras STEL numere un tipo de documento de la empresa, el ERP no lo emite:
 * no lo crea, no lo duplica, no lo convierte, no lo marca enviado/aceptado, no
 * lo confirma ni lo despacha. Lo que lo IMPIDE es la base (`next_document_number`,
 * triggers y `confirmar_entrega`); esto sólo anticipa el bloqueo en pantalla y
 * traduce el error.
 */
import type { TipoDocumento } from '../types'

export type DocTypeVentas = 'quote' | 'sales_order' | 'delivery'
export type AutoridadNumeracion = 'STEL' | 'ERP'

export const DOC_TYPE_DE: Record<TipoDocumento, DocTypeVentas> = {
  cotizacion: 'quote',
  pedido: 'sales_order',
  entrega: 'delivery',
}

/** Código estable que devuelve la base. */
export const CODIGO_AUTORIDAD_EXTERNA = 'external_numbering_authority'

export const MENSAJE_AUTORIDAD_EXTERNA =
  'La numeración de este documento todavía está administrada por STEL. No se puede emitir desde el ERP hasta completar la migración.'

export const TITULO_BANNER_STEL = 'STEL sigue administrando la numeración de este documento.'

/**
 * Fase 19 · E3: cuando lo que STEL numera NO es este documento sino el que
 * saldría de él —una cotización en serie ERP que todavía no puede generar
 * pedido—, decir «este documento» es falso.
 */
export const TITULO_BANNER_STEL_DERIVADOS =
  'STEL sigue administrando la numeración de los documentos que salen de este.'

/**
 * Fase 19 · E3: en una pantalla donde el alta SÍ se puede abrir, lo que STEL
 * administra es la numeración de la serie por defecto, no la de todo.
 */
export const TITULO_BANNER_STEL_SERIE_DEFECTO =
  'STEL sigue administrando la numeración de la serie por defecto.'

/**
 * El motivo cuando lo que bloquea es LA SERIE elegida, no el tipo entero.
 *
 * Fase 19 · E3: con una serie del ERP disponible, decir «STEL numera las
 * cotizaciones de esta empresa» es falso y además deja sin salida a quien
 * puede elegir otra serie ahí mismo.
 */
export function motivoSerieStel(serie: string): string {
  return `Emisión desde el ERP bloqueada: la serie ${serie} la numera STEL. Elegí una serie que se emita desde el ERP.`
}

/**
 * El motivo cuando lo bloqueado NO es este documento sino el que la acción
 * CREARÍA (Fase 19 · E5).
 *
 * Duplicar un pedido de la serie `PDV-ERP` crea uno nuevo en la serie por
 * defecto, que puede estar en STEL. Explicarlo con el mismo cartel del
 * documento actual decía dos cosas distintas con una sola frase: parecía que
 * el pedido que se está mirando tampoco se podía tocar.
 */
export function motivoDelDocumentoNuevo(tipo: DocTypeVentas, serie: string): string {
  return `${SINGULAR_NUEVO[tipo]} saldría en la serie ${serie}, que numera STEL. Este documento no se toca.`
}

const SINGULAR_NUEVO: Record<DocTypeVentas, string> = {
  quote: 'La cotización nueva',
  sales_order: 'El pedido nuevo',
  delivery: 'La nota de entrega nueva',
}

const PLURAL: Record<DocTypeVentas, string> = {
  quote: 'las cotizaciones',
  sales_order: 'los pedidos',
  delivery: 'las notas de entrega',
}

/**
 * Motivo visible junto a las acciones deshabilitadas. Con más de un tipo
 * bloqueado en la misma barra va en una sola línea: en mobile la barra es fija.
 */
export function motivoBloqueo(...docTypes: DocTypeVentas[]): string {
  const nombres = docTypes.map((t) => PLURAL[t])
  const lista = nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}` : (nombres[0] ?? '')
  return `Emisión desde el ERP bloqueada: STEL numera ${lista} de esta empresa.`
}

/** Filas del servidor → mapa por tipo. Lo que no está configurado es ERP. */
export function mapaAutoridad(
  filas: readonly { doc_type: string; authority: string }[],
): Record<DocTypeVentas, AutoridadNumeracion> {
  const mapa: Record<DocTypeVentas, AutoridadNumeracion> = {
    quote: 'ERP',
    sales_order: 'ERP',
    delivery: 'ERP',
  }
  for (const f of filas) {
    if ((f.doc_type === 'quote' || f.doc_type === 'sales_order' || f.doc_type === 'delivery') && f.authority === 'STEL') {
      mapa[f.doc_type] = 'STEL'
    }
  }
  return mapa
}

export function esErrorAutoridadExterna(e: unknown): boolean {
  const texto = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  return texto.includes(CODIGO_AUTORIDAD_EXTERNA)
}

/**
 * Fase 14 E3: códigos estables de las invariantes de workflow (triggers de la base
 * y validaciones del servicio) → texto para la persona.
 */
export const MENSAJES_WORKFLOW: Record<string, string> = {
  /**
   * Fase 40: dejó de ser un callejón sin salida.
   *
   * El texto decía la verdad —no se puede cancelar— y ahí se terminaba, así
   * que quien tenía un remito mal despachado no sabía qué hacer. Ahora hay
   * una salida y el mensaje la nombra: anular devuelve las unidades y recién
   * entonces el remito se puede borrar.
   */
  DELIVERY_ALREADY_DISPATCHED:
    'La nota de entrega ya descontó stock: para dejarla sin efecto usá «Anular la nota de entrega», que devuelve las unidades.',
  DELIVERY_CANCELLED: 'La nota de entrega está cancelada.',
  DELIVERY_IMPORTED: 'La nota de entrega vino de STEL: se anula en STEL, no acá.',
  DELIVERY_NOT_DISPATCHED: 'La nota de entrega está en borrador: no movió stock, así que no hay nada que anular.',
  DELIVERY_STATUS_REQUIRES_DISPATCH: 'La nota de entrega sólo avanza con «Confirmar y despachar», que descuenta el stock.',
  DOCUMENT_CURRENCY_REQUIRED: 'Elegí la moneda del documento: no hay moneda por defecto.',
  DOCUMENT_CURRENCY_MISMATCH: 'El documento tiene que conservar la moneda de su documento de origen.',
}

/** Mensaje para mostrar de cualquier error de una acción de Ventas. */
export function mensajeErrorVentas(e: unknown): string {
  if (esErrorAutoridadExterna(e)) return MENSAJE_AUTORIDAD_EXTERNA
  const texto = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  const codigo = Object.keys(MENSAJES_WORKFLOW).find((c) => texto.includes(c))
  if (codigo) return MENSAJES_WORKFLOW[codigo]!
  if (e instanceof Error) return e.message
  return 'Ocurrió un error inesperado.'
}
