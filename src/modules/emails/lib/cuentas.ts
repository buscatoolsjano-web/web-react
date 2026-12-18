import type { CuentaEmail } from '../types'

/**
 * Las casillas como pestañas: «Todas · info@ · Mi Gmail» (2026-12-18).
 *
 * Cada uno tiene la casilla de la empresa (compartida) y puede sumar su Gmail
 * (privada). Arriba de la bandeja se cambia de una a otra al instante; esto
 * decide el orden, el nombre de cada pestaña y cuál se recuerda.
 */

/** Las compartidas primero (lo de la empresa), después las propias. */
export function ordenarCuentas(cuentas: readonly CuentaEmail[]): CuentaEmail[] {
  return [...cuentas].sort(
    (a, b) => Number(a.propia) - Number(b.propia) || a.direccion.localeCompare(b.direccion),
  )
}

/**
 * El nombre de la pestaña.
 *
 * - La propia, si es una sola: «Mi Gmail» (la dirección va en el title).
 * - Una compartida: la parte de antes de la arroba, «info@», salvo que otra
 *   casilla visible empiece igual; ahí va la dirección entera.
 */
export function etiquetaCuenta(c: CuentaEmail, todas: readonly CuentaEmail[]): string {
  if (c.propia) return todas.filter((x) => x.propia).length === 1 ? 'Mi Gmail' : c.direccion
  const local = c.direccion.split('@')[0] ?? c.direccion
  const repetida = todas.some((x) => x.id !== c.id && x.direccion.split('@')[0] === local)
  return repetida ? c.direccion : `${local}@`
}

/**
 * Desde qué casilla sale un mail nuevo: la de la pestaña en la que estás; en
 * «Todas», la tuya si la tenés (lo que escribís vos sale con tu nombre), y si
 * no, la de la empresa.
 */
export function cuentaParaRedactar(
  cuentas: readonly CuentaEmail[],
  elegida: string | null,
): CuentaEmail | null {
  return (
    cuentas.find((c) => c.id === elegida) ??
    cuentas.find((c) => c.propia) ??
    ordenarCuentas(cuentas)[0] ??
    null
  )
}

// ── La última pestaña, recordada por empresa ───────────────────────────────

const CLAVE = (companyId: string) => `emails.cuenta.${companyId}`
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** La última casilla elegida en esta empresa; `null` = «Todas» (o nada guardado). */
export function leerCuentaGuardada(companyId: string | null): string | null {
  if (!companyId) return null
  try {
    const v = window.localStorage.getItem(CLAVE(companyId))
    return v && UUID.test(v) ? v : null
  } catch {
    return null
  }
}

export function guardarCuenta(companyId: string | null, cuenta: string | null): void {
  if (!companyId) return
  try {
    window.localStorage.setItem(CLAVE(companyId), cuenta ?? '')
  } catch {
    /* sin almacenamiento (modo privado): no se recuerda y listo */
  }
}

// ── Los motivos por los que no se pudo conectar ────────────────────────────

/** Traduce el código del inicio o del callback de la conexión a algo legible. */
export function textoErrorConexion(codigo: string): string {
  if (codigo === 'access_denied') return 'Cancelaste el permiso en Google. Si querés conectarla, volvé a intentarlo.'
  if (codigo === 'no_admin') return 'Sólo un administrador de la empresa puede conectar la casilla de la empresa.'
  if (codigo === 'sin_emails') return 'Tu usuario no tiene acceso a Emails en esta empresa.'
  if (codigo === 'casilla_ajena')
    return 'Esa casilla ya está conectada como de la empresa o de otra persona: no se puede sumar como tuya.'
  if (codigo === 'casilla_otra_empresa') return 'Esa casilla ya está conectada en otra empresa.'
  if (codigo === 'sin_refresh_token')
    return 'Google no otorgó el acceso continuo. Volvé a intentarlo y aceptá todos los permisos.'
  if (codigo === 'sin_email') return 'No se pudo leer la dirección de la casilla. Probá de nuevo.'
  if (codigo.startsWith('state_')) return 'El pedido venció o no es válido. Volvé a iniciar la conexión.'
  return 'No se pudo completar la conexión. Volvé a intentarlo.'
}
