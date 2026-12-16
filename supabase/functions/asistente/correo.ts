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
