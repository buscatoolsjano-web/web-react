import { ultimaConexionTexto } from './presencia'

/**
 * Lo puro del chat en tiempo real (2026-12-18): qué decir bajo el nombre, los
 * tildes de leído, quién está escribiendo y qué parte de un mensaje es un
 * número de documento. Sin red ni React, para poder probarlo entero.
 */

/**
 * El renglón bajo el nombre.
 *
 * `enPresencia` manda cuando la presencia está andando: si la persona tiene el
 * ERP abierto está «en línea», y si no, se dice su última vez aunque el latido
 * sea de hace un minuto. Con `null` (presencia caída) queda el latido de antes.
 */
export function estadoConexion(
  iso: string | null,
  enPresencia: boolean | null,
  donde: string | null = null,
  ahora: Date = new Date(),
): string {
  if (enPresencia === true) return donde ? `en línea · ${donde}` : 'en línea'
  if (enPresencia === null) return ultimaConexionTexto(iso, ahora)
  // Desconectado: la última vez, nunca «en línea» (el latido puede ser de
  // hace un minuto y la pestaña ya estar cerrada).
  const texto = ultimaConexionTexto(iso, ahora)
  if (texto !== 'en línea' || !iso) return texto
  const hora = new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
  return `últ. vez hoy a las ${hora}`
}

export interface Lectura {
  userId: string
  nombre: string
  leidoHasta: string | null
}

export type Tilde = { tipo: 'enviado' } | { tipo: 'visto'; por: string[] } | { tipo: 'visto-parcial'; por: string[] }

/**
 * Los tildes de un mensaje mío: uno (enviado) o dos (visto). En un grupo, dos
 * tildes recién cuando lo vieron todos; mientras tanto, quiénes lo vieron.
 */
export function tildeDe(creadoEn: string, otros: readonly Lectura[]): Tilde {
  const t = new Date(creadoEn).getTime()
  const vieron = otros.filter((o) => o.leidoHasta !== null && new Date(o.leidoHasta).getTime() >= t)
  if (vieron.length === 0) return { tipo: 'enviado' }
  const por = vieron.map((o) => o.nombre)
  return vieron.length === otros.length ? { tipo: 'visto', por } : { tipo: 'visto-parcial', por }
}

export function textoTilde(t: Tilde, esGrupo: boolean): string {
  if (t.tipo === 'enviado') return 'Enviado'
  if (!esGrupo) return 'Visto'
  return t.tipo === 'visto' ? 'Visto por todos' : `Visto por ${t.por.join(', ')}`
}

/** «Juan está escribiendo…», «Juan y Ana están escribiendo…». */
export function textoEscribiendo(nombres: readonly string[]): string {
  if (nombres.length === 0) return ''
  if (nombres.length === 1) return `${nombres[0]} está escribiendo…`
  if (nombres.length === 2) return `${nombres[0]} y ${nombres[1]} están escribiendo…`
  return `${nombres.length} personas están escribiendo…`
}

/**
 * Lo que parece un número de documento: letras, un guion opcional, y al menos
 * tres dígitos. COV00011, PDV01255, PL00000012, COT-BTS00011. La base decide
 * después cuáles existen y cuáles puede ver quien lee: acá se adivina de más.
 */
const NUMERO = /\b[A-Za-z]{2,5}-?[A-Za-z]{0,4}\d{3,}\b/g

export function numerosDeDocumento(textos: readonly string[]): string[] {
  const vistos = new Set<string>()
  for (const t of textos) for (const m of t.matchAll(NUMERO)) vistos.add(m[0].toUpperCase())
  return [...vistos].sort()
}

export interface Trozo {
  texto: string
  /** Si el trozo es un número de documento, en mayúsculas. */
  numero?: string
}

/** El mensaje partido en texto y números, para dibujar los números como enlace. */
export function partirConNumeros(texto: string): Trozo[] {
  const trozos: Trozo[] = []
  let desde = 0
  for (const m of texto.matchAll(NUMERO)) {
    const i = m.index ?? 0
    if (i > desde) trozos.push({ texto: texto.slice(desde, i) })
    trozos.push({ texto: m[0], numero: m[0].toUpperCase() })
    desde = i + m[0].length
  }
  if (desde < texto.length) trozos.push({ texto: texto.slice(desde) })
  return trozos
}
