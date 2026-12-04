#!/usr/bin/env node
/**
 * Fotos de teflón de buscatool.com → app (2026-12-04).
 *
 * «Las que son teflón, las puntas y los tubos, tienen esa foto con la funda
 * azul. Necesito que las pongas también en app.buscatools.»
 *
 * En buscatool.com (WooCommerce) cada producto con protección de teflón tiene
 * una foto genérica por tipo y largo con la funda azul (`tef-punta-hex-70`,
 * `tef-emb-corta`…). En la app esos productos tenían la foto de la versión
 * SIN funda. Este script, sólo para Buscatools:
 *
 *   1. lee el mapa SKU → foto de la Store API pública de la tienda
 *      (`/wp-json/wc/store/v1/products?search=teflon`), o de un JSON ya bajado;
 *   2. por cada producto de Buscatools con ese SKU, deja esa foto como
 *      PRINCIPAL. La que estaba queda como secundaria: no se borra nada;
 *   3. guarda antes un respaldo (qué foto era la principal) para deshacer.
 *
 * Las miniaturas y medianas las arma solo `miniaturas-fotos.mjs` (cada 15 min),
 * que además copia la foto de buscatool.com al bucket propio.
 *
 *   set -a; source .env.migration; set +a
 *   node scripts/fotos-teflon-buscatool.mjs --mapa mapa.json            # prueba
 *   node scripts/fotos-teflon-buscatool.mjs --mapa mapa.json --aplicar
 */
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null)
// Una empresa por corrida, nunca mezcladas. `--empresa torquetools` (2026-12-04)
// hace lo mismo en Torquetools, cuyo catálogo es un clon con los mismos SKU.
const EMPRESAS = {
  buscatools: 'bbcb2cee-aeaa-43c9-a7a0-da0fb2b2f59c',
  torquetools: '492a0ee9-220f-4dc8-9eaa-ec914ea10907',
}
const BUSCATOOLS = EMPRESAS[arg('--empresa') ?? 'buscatools']
if (!BUSCATOOLS) {
  console.error(`--empresa debe ser una de: ${Object.keys(EMPRESAS).join(', ')}`)
  process.exit(1)
}
console.log(`Empresa: ${arg('--empresa') ?? 'buscatools'}`)
const aplicar = process.argv.includes('--aplicar')

if (!process.env.SUPABASE_SECRET_KEY) {
  console.error('Falta SUPABASE_SECRET_KEY (set -a; source .env.migration; set +a)')
  process.exit(1)
}
const sb = createClient(
  process.env.SUPABASE_URL ?? 'https://jiudqbusyknubonpedde.supabase.co',
  process.env.SUPABASE_SECRET_KEY,
  {
    auth: { persistSession: false },
  },
)

async function mapaDeLaTienda() {
  if (arg('--mapa')) return JSON.parse(readFileSync(arg('--mapa'), 'utf8'))
  const mapa = {}
  for (let pagina = 1; ; pagina++) {
    const r = await fetch(
      `https://www.buscatool.com/wp-json/wc/store/v1/products?search=teflon&per_page=100&page=${pagina}`,
    )
    const lote = await r.json()
    if (!Array.isArray(lote) || lote.length === 0) break
    for (const p of lote) mapa[p.sku] = p.images?.[0]?.src ?? null
  }
  return mapa
}

// Sólo las fotos CON funda: el nombre del archivo lo dice (`tef-…`, `…-tef-…`, `…proteccion…`).
const conFunda = (url) => !!url && /tef|proteccion/i.test(url.split('/').pop())

const mapa = Object.fromEntries(
  Object.entries(await mapaDeLaTienda()).filter(([, u]) => conFunda(u)),
)
const skus = Object.keys(mapa)
console.log(`Tienda: ${skus.length} productos con foto de teflón.`)

// Productos de Buscatools con esos SKU.
const productos = []
for (let i = 0; i < skus.length; i += 150) {
  const { data, error } = await sb
    .from('products')
    .select('id, sku')
    .eq('company_id', BUSCATOOLS)
    .in('sku', skus.slice(i, i + 150))
  if (error) throw error
  productos.push(...data)
}
console.log(`App (${arg('--empresa') ?? 'buscatools'}): ${productos.length} coinciden por SKU.`)

// Sus fotos actuales.
const fotos = new Map()
const ids = productos.map((p) => p.id)
for (let i = 0; i < ids.length; i += 150) {
  const { data, error } = await sb
    .from('product_images')
    .select('id, product_id, source_url, is_primary, position')
    .eq('company_id', BUSCATOOLS)
    .in('product_id', ids.slice(i, i + 150))
  if (error) throw error
  for (const f of data) fotos.set(f.product_id, [...(fotos.get(f.product_id) ?? []), f])
}

const plan = { yaEstaba: 0, promover: [], nueva: [] }
const respaldo = []
for (const p of productos) {
  const url = mapa[p.sku]
  const suyas = fotos.get(p.id) ?? []
  const principal = suyas.find((f) => f.is_primary) ?? null
  if (principal?.source_url === url) {
    plan.yaEstaba++
    continue
  }
  respaldo.push({
    product_id: p.id,
    sku: p.sku,
    principal_anterior: principal?.id ?? null,
    principal_anterior_url: principal?.source_url ?? null,
  })
  const existente = suyas.find((f) => f.source_url === url)
  if (existente) plan.promover.push({ p, principal, existente })
  else plan.nueva.push({ p, principal, url })
}
console.log(
  `Ya tenían la foto de teflón: ${plan.yaEstaba}. A cambiar: ${plan.nueva.length} (foto nueva) + ${plan.promover.length} (ya la tenían como secundaria).`,
)
console.log(`Sin foto antes: ${respaldo.filter((r) => !r.principal_anterior).length}. Ejemplos:`)
for (const x of plan.nueva.slice(0, 4))
  console.log(
    `  ${x.p.sku}: ${x.principal?.source_url?.split('/').pop() ?? '(sin foto)'} → ${x.url.split('/').pop()}`,
  )

if (!aplicar) {
  console.log('\nModo prueba: no se tocó nada. Con --aplicar se cambia.')
  process.exit(0)
}

const archivo = `respaldo-fotos-teflon-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
writeFileSync(archivo, JSON.stringify(respaldo, null, 1))
console.log(`Respaldo: ${archivo}`)

let hechos = 0
for (const x of [...plan.nueva, ...plan.promover]) {
  // Primero se baja la principal actual: hay un único índice de «una principal por producto».
  if (x.principal) {
    const { error } = await sb
      .from('product_images')
      .update({ is_primary: false })
      .eq('id', x.principal.id)
    if (error) throw error
  }
  if (x.existente) {
    const { error } = await sb
      .from('product_images')
      .update({ is_primary: true, position: 0 })
      .eq('id', x.existente.id)
    if (error) throw error
  } else {
    const { error } = await sb.from('product_images').insert({
      company_id: BUSCATOOLS,
      product_id: x.p.id,
      source_url: x.url,
      kind: 'product_image',
      is_primary: true,
      position: 0,
      alt_text: 'Con protección de teflón',
    })
    if (error) throw error
  }
  if (++hechos % 200 === 0) console.log(`  ${hechos}…`)
}
console.log(`Listo: ${hechos} productos con la foto de teflón como principal.`)
