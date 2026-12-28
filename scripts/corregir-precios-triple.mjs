/**
 * Baja a precio de STEL los precios de la «Lista base» de Buscatools que quedaron al triple.
 *
 *   node scripts/corregir-precios-triple.mjs                       simula, no escribe
 *   node scripts/corregir-precios-triple.mjs aplicar --plan <hash> escribe el plan revisado
 *   node scripts/corregir-precios-triple.mjs deshacer <respaldo>   simula volver atrás (con --si, escribe)
 *
 * Sólo cambia una fila si sigue vigente y con el precio que vio el plan. Al deshacer, igual:
 * un precio que alguien cambió después no se pisa.
 */
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const CARPETA = 'scripts/output/precios-lista/'
const EMPRESA = 'bbcb2cee-aeaa-43c9-a7a0-da0fb2b2f59c'
const [modo = 'simular', extra] = process.argv.slice(2)
if (!['simular', 'aplicar', 'deshacer'].includes(modo)) throw new Error(`Modo desconocido: ${modo}`)

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data }

const cambios = modo === 'deshacer'
  ? JSON.parse(fs.readFileSync(extra)).map((f) => ({ price_id: f.id, sku: f.sku, antes: f.despues, despues: f.amount }))
  : JSON.parse(fs.readFileSync(CARPETA + 'plan.json'))
const hash = createHash('sha256').update(JSON.stringify(cambios)).digest('hex').slice(0, 12)
const lista = ok(await sb.from('price_lists').select('id').eq('company_id', EMPRESA).eq('is_default', true).single())

const COLUMNAS = 'id,company_id,price_list_id,product_id,amount,valid_from,valid_to'
async function leer() {
  const m = new Map()
  for (let i = 0; ; i += 1000) {
    const d = ok(await sb.from('product_prices').select(COLUMNAS).eq('company_id', EMPRESA)
      .eq('price_list_id', lista.id).is('valid_to', null).order('id').range(i, i + 999))
    for (const f of d) m.set(f.id, f)
    if (d.length < 1000) return m
  }
}
const igual = (a, b) => Math.abs(Number(a) - Number(b)) < 0.00005

const hoy = await leer()
const listos = cambios.filter((c) => hoy.has(c.price_id) && igual(hoy.get(c.price_id).amount, c.antes))
console.log(`Plan ${hash}: ${cambios.length} · para cambiar ${listos.length} · salteados ${cambios.length - listos.length} · lista ${hoy.size}`)

const escribe = modo === 'aplicar' || (modo === 'deshacer' && process.argv.includes('--si'))
if (!escribe) { console.log('Simulación: no se escribió nada.'); process.exit(0) }
if (modo === 'aplicar' && process.argv[process.argv.indexOf('--plan') + 1] !== hash) throw new Error('El plan no es el que se revisó')

if (modo === 'aplicar') {
  const archivo = `${CARPETA}respaldo-${hash}-${Date.now()}.json`
  fs.writeFileSync(archivo, JSON.stringify(listos.map((c) => ({ ...hoy.get(c.price_id), sku: c.sku, despues: c.despues }))))
  console.log(`Respaldo: ${archivo}`)
}
for (let i = 0; i < listos.length; i += 500) {
  const filas = listos.slice(i, i + 500).map((c) => ({ ...hoy.get(c.price_id), amount: c.despues }))
  ok(await sb.from('product_prices').upsert(filas, { onConflict: 'id' }))
}

const final = await leer()
const bien = listos.filter((c) => igual(final.get(c.price_id)?.amount, c.despues)).length
const tocados = new Set(listos.map((c) => c.price_id))
const ajenos = [...hoy].filter(([id, f]) => !tocados.has(id) && !igual(final.get(id)?.amount, f.amount)).length
console.log(`Verificación: ${bien} de ${listos.length} con el precio nuevo · ${ajenos} cambios fuera del plan · lista ${final.size}`)
if (bien !== listos.length || ajenos) process.exit(1)
