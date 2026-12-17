/**
 * Qué pedidos de un agente necesitan el OK de un administrador (2026-12-16).
 *
 * Módulo puro: lo usan `ejecutor.ts` (Deno) y los tests (vitest).
 *
 * ── LA REGLA ────────────────────────────────────────────────────────────────
 *
 * Una herramienta SENSIBLE, pedida por alguien que NO es administrador de esa
 * empresa —desde el Asistente del ERP o desde un agente externo (ChatGPT,
 * Grok: `erp-api` y `erp-mcp`)—, no se ejecuta: queda en la cola y la
 * aprueba un administrador.
 *
 * - Sensible = sale hacia afuera (un mail, un WhatsApp), toca plata (precio,
 *   costo, facturas) o toca el stock sin una mercadería de por medio, o cambia
 *   el estado de un documento (aceptar, confirmar, cancelar).
 * - Los borradores NO frenan: crear o editar una cotización, un pedido de
 *   compra o un cliente se puede corregir antes de que salga. Un descuento
 *   raro en una cotización se ve igual al aprobar el envío.
 * - El Asistente de adentro del ERP frena igual que los externos (2026-12-16):
 *   pasó a ser la puerta principal del personal, y que la persona esté mirando
 *   la pantalla no cambia que un mail a un cliente no se deshace.
 * - El administrador no frena: sería pedirse permiso a sí mismo. Igual queda
 *   en el registro.
 *
 * La regla vive acá, en el servidor, y no en las instrucciones del agente: un
 * agente puede ignorar un prompt, pero no puede llamar a la base sin pasar por
 * el ejecutor.
 */

export type Origen = 'asistente' | 'api' | 'mcp' | 'aprobacion'

/** Las herramientas que frenan, con cómo se las nombra al pedir el OK. */
export const SENSIBLES: Readonly<Record<string, string>> = {
  enviar_documento: 'Enviar un documento por mail',
  enviar_email: 'Enviar un mail',
  responder_email: 'Contestar un mail',
  enviar_whatsapp: 'Enviar un WhatsApp',
  cambiar_estado: 'Cambiar el estado de un documento',
  actualizar_producto: 'Cambiar precio, costo o nombre de un producto',
  ajustar_stock: 'Ajustar stock',
  crear_factura: 'Crear una factura de venta',
  registrar_factura_proveedor: 'Cargar una factura de proveedor',
}

/** Las que con `borrador: true` dejan el correo en Gmail sin mandarlo. */
export const CON_BORRADOR: ReadonlySet<string> = new Set(['enviar_email', 'responder_email'])

export function necesitaAprobacion(p: {
  herramienta: string
  origen: Origen
  rol: string | null | undefined
  argumentos?: Record<string, unknown>
}): boolean {
  if (p.origen === 'aprobacion') return false
  if (p.rol === 'admin') return false
  // Un borrador no sale: queda en Gmail para que la persona lo revise y lo mande.
  if (CON_BORRADOR.has(p.herramienta) && p.argumentos?.['borrador'] === true) return false
  return Object.hasOwn(SENSIBLES, p.herramienta)
}

/** Cómo se lee un valor en una línea, sin volcar objetos enteros. */
function valor(v: unknown): string {
  if (typeof v === 'string') return v.length > 120 ? `${v.slice(0, 117)}…` : v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v)) return `${v.length} ${v.length === 1 ? 'renglón' : 'renglones'}`
  return '…'
}

/**
 * La línea que ve el administrador en la cola: qué se quiere hacer y con qué.
 *
 * «Enviar un documento por mail — numero: COT00123 · para: x@y.com». Los
 * datos completos quedan igual en `argumentos` para abrirlos.
 */
export function resumenDelPedido(herramienta: string, argumentos: Record<string, unknown>): string {
  const que = SENSIBLES[herramienta] ?? herramienta
  const datos = Object.entries(argumentos)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .slice(0, 6)
    .map(([k, v]) => `${k}: ${valor(v)}`)
    .join(' · ')
  return datos === '' ? que : `${que} — ${datos}`
}

/** Lo que el agente recibe en lugar del resultado: tiene que poder decírselo a la persona. */
export function respuestaPendiente(numero: number): string {
  return JSON.stringify({
    pendiente_de_aprobacion: true,
    numero,
    mensaje:
      `Esto necesita el OK de un administrador y TODAVÍA NO SE HIZO. Quedó pedido con el número ${numero}. ` +
      'Decíselo así a la persona; puede ver cómo sigue con mis_aprobaciones.',
  })
}

/** ¿El texto del ejecutor es un error? Es la forma `{"error": "..."}` de siempre. */
export function errorDelResultado(texto: string): string | null {
  try {
    const o: unknown = JSON.parse(texto)
    if (o && typeof o === 'object' && !Array.isArray(o) && typeof (o as { error?: unknown }).error === 'string') {
      return (o as { error: string }).error
    }
  } catch {
    // No es JSON: no es la forma del error.
  }
  return null
}
