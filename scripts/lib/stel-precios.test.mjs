/*
 * Los precios de Torquetools que trae el sync, y los que frena.
 *
 *   node scripts/lib/stel-precios.test.mjs
 *
 * Node suelto, sin vitest, como el resto de `scripts/lib/*.test.mjs`.
 */
import { decidirPrecios, sincronizarPrecios } from './stel-sync.mjs'

let fallos = 0
const chequeo = (nombre, got, esperado) => {
  const ok = JSON.stringify(got) === JSON.stringify(esperado)
  if (!ok) fallos++
  console.log(`${ok ? '✓' : '✗'} ${nombre}${ok ? '' : ` — esperado ${JSON.stringify(esperado)}, dio ${JSON.stringify(got)}`}`)
}
const uno = (erp, stel, o) => {
  const r = decidirPrecios([{ stel_id: '1', sku: 'A', precio: stel }], new Map([['1', { sku: 'A', name: 'a', precio: erp }]]), o)
  return r.aplicar.length ? 'aplica' : r.frenados.length ? 'frena' : r.sinPrecio ? 'sin precio' : r.sinCambios ? 'igual' : '?'
}
chequeo('cambio normal: aplica', uno(2543.29, 1486.8), 'aplica')
chequeo('igual: nada', uno('65.0000', 65), 'igual')
chequeo('4.140 → 4,14: frena', uno(4140, 4.14), 'frena')
chequeo('4,14 → 4.140: también frena', uno(4.14, 4140), 'frena')
chequeo('justo el doble: aplica', uno(100, 200), 'aplica')
chequeo('más del doble: frena', uno(100, 201), 'frena')
chequeo('aceptado por una persona: aplica', uno(100, 300, { aceptados: new Set(['A']) }), 'aplica')
chequeo('0 en STEL no borra el precio', uno(100, 0), 'sin precio')
chequeo('sin precio en el ERP: lo carga', uno(null, 50), 'aplica')
chequeo('no enlazado: se avisa, no se toca', decidirPrecios([{ stel_id: '9', sku: 'Z', precio: 5 }], new Map()).sinEnlace, ['Z'])

// La corrida entera, con una base de mentira.
function base({ resumen = {}, productos, falla = false }) {
  const llamadas = []
  const consulta = (tabla) => {
    const datos = { stel_sync_state: { last_summary: resumen }, products: productos.map((p) => ({ id: p.id, sku: p.id, name: p.id, external_id: p.stel })), product_prices: productos.filter((p) => p.precio != null).map((p) => ({ product_id: p.id, amount: p.precio })) }[tabla]
    const q = { select: () => q, eq: () => q, is: () => q, in: () => q, maybeSingle: async () => ({ data: datos }), then: (ok) => ok({ data: datos }) }
    return q
  }
  return { llamadas, from: consulta, rpc: async (f, p) => { llamadas.push([f, p]); if (f === 'stel_sync_tomar') return { data: { run: 'r', cursor_modified_at: '2026-12-17T00:00:00Z' } }; return falla && f === 'stel_sync_precio' ? { error: { message: 'boom' } } : { data: { resultado: 'actualizado' } } } }
}
const item = (id, precio, dia = '18') => ({ id, 'full-reference': `P${id}`, 'sales-price': precio, 'utc-last-modification-date': `2026-12-${dia}T10:00:00+0000` })
const stel = (items) => ({ llamadas: () => 1, get: async () => items })
const correr = async (b, items, o = {}) => { try { return (await sincronizarPrecios(b, stel(items), { company: 'c', listaPreciosId: 'l', owner: 'x', ...o })).resumen } catch (e) { return e.message } }
const cierre = (b) => b.llamadas.find(([f]) => f === 'stel_sync_cerrar')[1]
const guardados = (b) => b.llamadas.filter(([f]) => f === 'stel_sync_precio').map(([, p]) => [p.p.stel_id, p.p.amount])

let b = base({ productos: [{ id: 'P1', stel: '1', precio: 100 }, { id: 'P2', stel: '2', precio: 4140 }] })
let r = await correr(b, [item(1, 120), item(2, 4.14)])
chequeo('guarda sólo el razonable', guardados(b), [['1', 120]])
chequeo('y deja anotado el frenado', r.preciosFrenados.map((f) => [f.sku, f.de, f.a]), [['P2', 4140, 4.14]])
chequeo('el punto de control avanza', cierre(b).p_cursor, '2026-12-18T10:00:00+0000')

const frenado = { preciosFrenados: [{ stel_id: '2', sku: 'P2', nombre: 'P2', de: 4140, a: 4.14 }] }
b = base({ resumen: frenado, productos: [{ id: 'P2', stel: '2', precio: 4140 }] })
r = await correr(b, [])
chequeo('al otro día sigue a la vista', r.preciosFrenados.length, 1)
chequeo('sin novedades, el punto de control queda donde estaba', cierre(b).p_cursor, '2026-12-17T00:00:00Z')
b = base({ resumen: frenado, productos: [{ id: 'P2', stel: '2', precio: 4140 }] })
r = await correr(b, [item(2, 4200)])
chequeo('corregido en STEL: entra y deja de avisar', [guardados(b), r.preciosFrenados.length], [[['2', 4200]], 0])

b = base({ productos: [{ id: 'P1', stel: '1', precio: 100 }] })
await correr(b, [item(1, 120)], { soloLectura: true })
chequeo('en ensayo no guarda ni avanza', [guardados(b), cierre(b).p_cursor], [[], null])
b = base({ productos: [{ id: 'P1', stel: '1', precio: 100 }], falla: true })
await correr(b, [item(1, 120)])
chequeo('si un precio no entra, la corrida falla y no avanza', [cierre(b).p_estado, cierre(b).p_cursor], ['failed', null])

console.log(fallos ? `\n${fallos} fallo(s)` : '\ntodo bien')
process.exit(fallos ? 1 : 0)
