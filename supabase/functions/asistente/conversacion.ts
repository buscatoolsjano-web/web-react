/**
 * Lo que se guarda de cada pedido al Asistente (2026-12-28). Sin HTTP ni base:
 * corre en vitest.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** La charla que mandó la pantalla, o una nueva si no vino o no tiene forma. */
export function conversacionDe(crudo: unknown, nueva: () => string): string {
  return typeof crudo === 'string' && UUID.test(crudo) ? crudo.toLowerCase() : nueva()
}

/**
 * Separa lo que la persona ESCRIBIÓ del documento que adjuntó.
 *
 * El documento viaja adentro de la pregunta (ver `ChatAsistente`), y puede ser
 * una lista de precios de diez páginas: del adjunto se guarda sólo el nombre.
 */
export function separarAdjunto(texto: string): { pregunta: string; adjunto: string | null } {
  const inicio = /^\[Documento adjunto: (.+)\]\n/.exec(texto)
  if (!inicio) return { pregunta: texto.trim(), adjunto: null }
  // La ÚLTIMA marca: el documento podría traer una igual en el medio.
  const marca = '\n[Pregunta]\n'
  const corte = texto.lastIndexOf(marca)
  if (corte < 0) return { pregunta: texto.trim(), adjunto: null }
  return { pregunta: texto.slice(corte + marca.length).trim(), adjunto: inicio[1]! }
}

/**
 * Las que leen o escriben correo. Si se usó alguna, la respuesta puede traer
 * mails de una casilla personal: la base la tapa para los demás.
 */
const DE_CORREO: ReadonlySet<string> = new Set([
  'buscar_emails',
  'enviar_email',
  'responder_email',
  'asignar_email',
  'resumen_del_dia',
])

export const tocaCorreo = (herramienta: string): boolean => DE_CORREO.has(herramienta)
