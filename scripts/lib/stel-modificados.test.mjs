/*
 * Qué documentos relee el sync porque STEL los modificó.
 *
 *   node scripts/lib/stel-modificados.test.mjs
 *
 * Node suelto, sin vitest, como el resto de `scripts/lib/*.test.mjs`.
 */
import { leerDocsModificados } from '../fase14-stel-api-auditoria.mjs'

let fallos = 0
const chequeo = (nombre, got, esperado) => {
  const ok = JSON.stringify(got) === JSON.stringify(esperado)
  if (!ok) fallos++
  console.log(`${ok ? '✓' : '✗'} ${nombre}${ok ? '' : ` — esperado ${JSON.stringify(esperado)}, dio ${JSON.stringify(got)}`}`)
}
const doc = (id, mod, creado = '2026-10-01', mas = {}) => ({ id, 'full-reference': `COTI${id}`, 'utc-last-modification-date': `${mod}T12:00:00+0000`, 'creation-date': `${creado}T12:00:00+0000`, ...mas })
const stel = (docs) => { let n = 0; return { llamadas: () => n, get: async (_r, p) => { n++; return docs.slice(p.start, p.start + p.limit) } } }
const leer = async (docs, o = {}) => { const c = stel(docs); const r = await leerDocsModificados(c, 'x', { corte: '2026-12-10T00:00:00Z', conocidos: new Set(['1', '2', '3']), ...o }); return { ids: r.docs.map((d) => d.id), ajenos: r.ajenos, llamadas: c.llamadas() } }

chequeo('viejo pero corregido ahora: entra', await leer([doc(1, '2026-12-17'), doc(2, '2026-12-01')]), { ids: [1], ajenos: [], llamadas: 1 })
chequeo('el que ya vino por fecha no se repite', await leer([doc(1, '2026-12-17')], { yaLeidos: new Set([1]) }), { ids: [], ajenos: [], llamadas: 1 })
chequeo('viejo que el ERP nunca tuvo: se avisa, no entra', await leer([doc(9, '2026-12-17')]), { ids: [], ajenos: ['COTI9'], llamadas: 1 })
chequeo('creado hoy con fecha de antes: entra', await leer([doc(9, '2026-12-17', '2026-12-17')]), { ids: [9], ajenos: [], llamadas: 1 })
chequeo('borrado en STEL: no entra', await leer([doc(1, '2026-12-17', '2026-10-01', { deleted: true })]), { ids: [], ajenos: [], llamadas: 1 })
chequeo('corta en cuanto pasa la fecha', await leer([doc(1, '2026-12-17'), doc(2, '2026-12-01'), doc(3, '2026-11-01')], { limite: 2 }), { ids: [1], ajenos: [], llamadas: 1 })
chequeo('sigue a la página siguiente si hace falta', await leer([doc(1, '2026-12-17'), doc(2, '2026-12-16'), doc(3, '2026-12-15')], { limite: 2 }), { ids: [1, 2, 3], ajenos: [], llamadas: 2 })
let tiro = ''
try { await leer([doc(1, '2026-12-17'), doc(2, '2026-12-16')], { limite: 1, maxPaginas: 1 }) } catch (e) { tiro = e.message.slice(0, 16) }
chequeo('demasiadas páginas: falla en vez de leer a medias', tiro, 'STEL x: más de 1')

console.log(fallos ? `\n${fallos} fallo(s)` : '\ntodo bien')
process.exit(fallos ? 1 : 0)
