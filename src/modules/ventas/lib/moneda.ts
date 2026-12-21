/**
 * Moneda de los documentos de venta (Fase 14 E3).
 *
 * No hay moneda por defecto: una cotización sin moneda no se guarda, y un
 * pedido o un remito conservan la moneda de su documento de origen. La base lo
 * impone con `app.exigir_moneda_documento` (DOCUMENT_CURRENCY_REQUIRED /
 * DOCUMENT_CURRENCY_MISMATCH); esto lo anticipa ANTES de pedir un número, para
 * no quemar uno de la serie en un guardado que va a fallar.
 *
 * FX_POLICY = UNDEFINED: no se convierte entre monedas. Un precio de lista en
 * otra moneda no se sugiere (ver `precioSugerido`).
 */

/**
 * Las monedas de `public.currencies`. Desde 2026-12-01 también las de los países
 * de los distribuidores (CLP, UYU, PYG, BOB, BRL, PEN, COP, MXN).
 */
export const MONEDAS_DOCUMENTO = ['USD', 'ARS', 'EUR', 'CLP', 'UYU', 'PYG', 'BOB', 'BRL', 'PEN', 'COP', 'MXN'] as const

export const CODIGO_MONEDA_REQUERIDA = 'DOCUMENT_CURRENCY_REQUIRED'

/**
 * El precio de la tarifa, sólo si está en la moneda del documento.
 *
 * Sin esto, un producto de 100 USD entraba en una cotización en pesos como
 * 100 pesos. Devuelve `null` (sin precio) en vez de convertir. Mientras no se
 * sabe alguna de las dos monedas, no se descarta nada.
 */
export function precioEnMoneda(
  precio: number | null,
  monedaDelPrecio: string | null,
  monedaDocumento: string | null,
): number | null {
  if (!monedaDelPrecio || !monedaDocumento) return precio
  return monedaDelPrecio === monedaDocumento ? precio : null
}

/** Devuelve la moneda o corta con el código estable. Nunca completa un valor. */
export function exigirMoneda(moneda: string | null | undefined): string {
  const m = (moneda ?? '').trim()
  if (!m) throw new Error(CODIGO_MONEDA_REQUERIDA)
  return m
}
