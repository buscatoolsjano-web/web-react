/**
 * Revisiones de cotización (2026-12-01).
 *
 * La revisión 0 es la A (la original), la 1 la B… Una cotización que nunca se
 * revisó no muestra letra: «Rev. A» aparece recién cuando existe una B.
 */

/** 0 → A, 1 → B… (más allá de la Z, AA, AB…, por si acaso). */
export function letraRevision(n: number): string {
  let i = Math.max(0, Math.floor(n))
  let s = ''
  do {
    s = String.fromCharCode(65 + (i % 26)) + s
    i = Math.floor(i / 26) - 1
  } while (i >= 0)
  return s
}

/** «COTI-00012 · Rev. B»; sin revisiones, el número solo. */
export function numeroConRevision(numero: string, revision: number | null | undefined): string {
  return revision && revision > 0 ? `${numero} · Rev. ${letraRevision(revision)}` : numero
}

/** Una línea para comparar versiones: lo que el cliente ve y le importa. */
export interface LineaComparable {
  productId: string | null
  sku: string | null
  nombre: string | null
  cantidad: number
  precioUnitario: number | null
  descuentoPct: number | null
  alternativa?: boolean
  tipoLinea?: string
}

export type CambioDeLinea =
  | { tipo: 'agregada'; linea: LineaComparable }
  | { tipo: 'quitada'; linea: LineaComparable }
  | {
      tipo: 'cambiada'
      antes: LineaComparable
      ahora: LineaComparable
      /** Qué cambió, en castellano: «cantidad 2 → 5», «precio 100 → 90»… */
      detalles: string[]
    }

/** Cómo se reconoce «la misma línea» entre versiones: el producto, o el texto. */
function clave(l: LineaComparable): string {
  if (l.productId) return `p:${l.productId}`
  return `t:${(l.sku ?? '').trim().toLowerCase()}|${(l.nombre ?? '').trim().toLowerCase()}`
}

const num = (n: number | null | undefined) => (n === null || n === undefined ? null : Number(n))
const fmt = (n: number | null) => (n === null ? '—' : n.toLocaleString('es-AR', { maximumFractionDigits: 2 }))

/**
 * Qué cambió entre una versión anterior y la actual.
 *
 * Las líneas se emparejan por producto (o por SKU + nombre si son libres); si
 * el mismo producto aparece varias veces se emparejan en orden. Los capítulos
 * (títulos) no cuentan: no son algo que el cliente pidió.
 */
export function compararLineas(antes: readonly LineaComparable[], ahora: readonly LineaComparable[]): CambioDeLinea[] {
  const sinCapitulos = (ls: readonly LineaComparable[]) => ls.filter((l) => l.tipoLinea !== 'chapter')
  const pendientes = new Map<string, LineaComparable[]>()
  for (const l of sinCapitulos(antes)) {
    const k = clave(l)
    pendientes.set(k, [...(pendientes.get(k) ?? []), l])
  }

  const cambios: CambioDeLinea[] = []
  for (const l of sinCapitulos(ahora)) {
    const k = clave(l)
    const cola = pendientes.get(k)
    const previa = cola?.shift()
    if (!previa) {
      cambios.push({ tipo: 'agregada', linea: l })
      continue
    }
    const detalles: string[] = []
    if (num(previa.cantidad) !== num(l.cantidad)) detalles.push(`cantidad ${fmt(num(previa.cantidad))} → ${fmt(num(l.cantidad))}`)
    if (num(previa.precioUnitario) !== num(l.precioUnitario))
      detalles.push(`precio ${fmt(num(previa.precioUnitario))} → ${fmt(num(l.precioUnitario))}`)
    if ((num(previa.descuentoPct) ?? 0) !== (num(l.descuentoPct) ?? 0))
      detalles.push(`descuento ${fmt(num(previa.descuentoPct) ?? 0)} % → ${fmt(num(l.descuentoPct) ?? 0)} %`)
    if (Boolean(previa.alternativa) !== Boolean(l.alternativa))
      detalles.push(l.alternativa ? 'pasó a alternativa' : 'dejó de ser alternativa')
    if (detalles.length > 0) cambios.push({ tipo: 'cambiada', antes: previa, ahora: l, detalles })
  }
  for (const cola of pendientes.values()) for (const l of cola) cambios.push({ tipo: 'quitada', linea: l })
  return cambios
}
