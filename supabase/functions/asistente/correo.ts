// Puro: sin imports de Deno, para que lo pruebe vitest.

/**
 * La API de correo exige que `client_request_id` sea un UUID, y la base lo arma
 * con `md5(...)`: 32 hex sin guiones. Hasta 2026-12-16 se mandaba así y la API
 * lo rechazaba con 422, así que ningún correo del Asistente llegó a salir.
 * Acá se le ponen los guiones; el valor —y la idempotencia— no cambia.
 */
export function comoUuid(id: unknown): unknown {
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/i.test(id)) return id
  const h = id.toLowerCase()
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Un mensaje del hilo, como lo devuelve `GET /gmail/thread` (sólo lo que se usa). */
export interface MensajeHilo {
  id: string
  fecha: number
  de: string
  para: string
  cc: string
  responderA: string
}

/** Las direcciones de una cabecera («"Ana" <ana@x.com>, b@y.com»), en minúscula. */
export function direcciones(cabecera: string): string[] {
  return (cabecera.match(/[^\s<>",;:()]+@[^\s<>",;:()]+\.[^\s<>",;:()]+/g) ?? []).map((d) => d.toLowerCase())
}

/**
 * A quién va la respuesta, y a qué mensaje responde.
 *
 * Se contesta el ÚLTIMO mensaje del hilo, como el botón «Responder» de Gmail.
 * Si ese último lo mandamos nosotros (un seguimiento), la respuesta vuelve a
 * ir a quien iba ese, no a nosotros mismos. Con «todos» se suman los demás
 * de «para» y CC, sin la casilla propia ni repetidos.
 */
export function destinatariosRespuesta(
  mensajes: MensajeHilo[],
  propia: string,
  todos: boolean,
): { ref: string; para: string[]; cc: string[] } | null {
  if (mensajes.length === 0) return null
  const yo = propia.toLowerCase()
  const ultimo = [...mensajes].sort((a, b) => a.fecha - b.fecha)[mensajes.length - 1]!
  const deMi = direcciones(ultimo.de).includes(yo)
  const para = deMi
    ? direcciones(ultimo.para)
    : direcciones(ultimo.responderA).length > 0
      ? direcciones(ultimo.responderA)
      : direcciones(ultimo.de)
  const usadas = new Set([yo, ...para])
  const cc: string[] = []
  if (todos) {
    for (const d of [...direcciones(ultimo.para), ...direcciones(ultimo.cc)]) {
      if (!usadas.has(d)) {
        usadas.add(d)
        cc.push(d)
      }
    }
  }
  // Un mail que uno se mandó a sí mismo se contesta a sí mismo, como en Gmail.
  const sinMi = [...new Set(para.filter((d) => d !== yo))]
  const paraLimpia = sinMi.length === 0 && para.includes(yo) ? [yo] : sinMi
  if (paraLimpia.length === 0) return null
  return { ref: ultimo.id, para: paraLimpia, cc }
}
