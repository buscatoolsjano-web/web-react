/**
 * Fase 14 · Entrega 4 — sync incremental STEL → React (CLI).
 *
 *   node scripts/fase14-e4-sync-stel.mjs productos --desde 2026-08-16T00:00:00Z            (sólo lectura)
 *   node scripts/fase14-e4-sync-stel.mjs productos --desde ... --aplicar [--crear-nuevos]
 *   node scripts/fase14-e4-sync-stel.mjs documentos --desde 2026-09-01                     (sólo lectura)
 *   node scripts/fase14-e4-sync-stel.mjs documentos --desde 2026-09-01 --aplicar
 *   node scripts/fase14-e4-sync-stel.mjs precios --empresa torquetools [--aplicar] [--aceptar SKU1,SKU2]
 *   node scripts/fase14-e4-sync-stel.mjs estado
 *
 * Sin `--aplicar` no escribe nada y el checkpoint no avanza. `--desde` sólo hace
 * falta la primera vez: después arranca del checkpoint guardado en la base.
 *
 * Presupuesto: el incremental de productos es 1-2 llamadas por corrida; el delta
 * de documentos ~12. Cupo compartido con Make: no hacer full scan diario.
 */
import { createClient } from '@supabase/supabase-js'
import fs from 'node:fs'
import path from 'node:path'
import { leerReactEmpresa, leerStel } from './fase14-stel-api-auditoria.mjs'
import { crearCliente, limpiar } from './lib/stel-api.mjs'
import { CATEGORIA_REVISION } from './lib/stel-reconciliacion.mjs'
import { sincronizarDocumentos, sincronizarPrecios, sincronizarProductos } from './lib/stel-sync.mjs'

const [, , comando] = process.argv
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null }
const bandera = (n) => process.argv.includes(n)
const SALIDA = path.resolve('scripts/output/e4')
const EMPRESA = arg('--empresa') ?? 'buscatools'
// Cada empresa, su propia cuenta de StelOrder: Buscatools en `.env.stel.local`,
// Torquetools en `.env.torquetools.local`. Así no se mezcla la data de una con
// la otra (Fase 184). Todo lo demás ya está acotado por company_id.
const ARCHIVO_CLAVE = EMPRESA === 'torquetools' ? '.env.torquetools.local' : '.env.stel.local'

const BASE = process.env.VITE_SUPABASE_URL
const SECRET = process.env.SUPABASE_SECRET_KEY
if (!BASE || !SECRET) { console.error('✗ Faltan VITE_SUPABASE_URL / SUPABASE_SECRET_KEY'); process.exit(1) }
const sb = createClient(BASE, SECRET, { auth: { persistSession: false } })
const guardar = (nombre, datos) => { fs.mkdirSync(SALIDA, { recursive: true }); const f = path.join(SALIDA, nombre); fs.writeFileSync(f, JSON.stringify(datos, null, 1)); return path.relative(process.cwd(), f) }

async function contexto() {
  const { data: emp, error } = await sb.from('companies').select('id').eq('slug', EMPRESA).single()
  /*
   * El error de abajo se decía SIEMPRE «empresa no encontrada», y eso esconde
   * el caso que de verdad pasa: la clave de servicio es de otro proyecto y la
   * base contesta 401 «Invalid API key». Buscar una empresa que sí existe, por
   * un mensaje que dice que no existe, cuesta un buen rato. Si vino un error
   * de la base, se dice ese.
   */
  if (error) throw new Error(`no se pudo leer la empresa ${EMPRESA}: ${error.message}`)
  if (!emp) throw new Error(`empresa ${EMPRESA} no encontrada`)
  const { data: cat } = await sb.from('product_categories').select('id, needs_review').eq('company_id', emp.id).eq('slug', CATEGORIA_REVISION.slug).maybeSingle()
  if (cat && cat.needs_review !== true) throw new Error('la categoría de revisión no está marcada como revisión')
  const { data: listas } = await sb.from('price_lists').select('id, name, currency_code, is_default').eq('company_id', emp.id)
  const base = (listas ?? []).filter((l) => l.is_default)
  if (base.length !== 1) throw new Error('la empresa no tiene exactamente una lista de precios por defecto')
  return { company: emp.id, categoriaRevisionId: cat?.id ?? null, lista: base[0] }
}

/** Un dueño legible para el candado; sin datos del entorno. */
const dueño = () => `${comando}@${new Date().toISOString().slice(0, 19)}`

async function productos() {
  const { company, categoriaRevisionId, lista } = await contexto()
  const aplicar = bandera('--aplicar')
  const conPrecios = !bandera('--sin-precios')
  const c = crearCliente({ maxLlamadas: Number(arg('--max-llamadas') ?? 20), usarCache: false, log: () => {}, archivoClave: ARCHIVO_CLAVE })
  console.log(`  empresa ${EMPRESA} · ${aplicar ? 'APLICA' : 'sólo lectura'} · precios → ${conPrecios ? `${lista.name} (${lista.currency_code})` : 'no'}`)
  const { run, resumen } = await sincronizarProductos(sb, c, {
    company, owner: dueño(), categoriaRevisionId,
    listaPreciosId: conPrecios ? lista.id : null,
    crearNuevos: bandera('--crear-nuevos'),
    maxNuevos: Number(arg('--max-nuevos') ?? 50),
    desde: arg('--desde'),
    forzarFullSync: bandera('--full-sync'),
    soloLectura: !aplicar,
    log: (m) => console.log(m),
  })
  const f = guardar(`sync-productos-${run}.json`, { run, llamadas: c.llamadas(), resumen })
  console.log(JSON.stringify({ run, llamadas: c.llamadas(), ...resumen }, null, 1))
  console.log(`  detalle: ${f}`)
}

/** Sólo precios. Los saltos grandes quedan frenados hasta que alguien los acepte con `--aceptar`. */
async function precios() {
  if (EMPRESA !== 'torquetools') throw new Error('«precios» es para torquetools: los de Buscatools van con «productos»')
  const { company, lista } = await contexto()
  const aplicar = bandera('--aplicar')
  const c = crearCliente({ maxLlamadas: Number(arg('--max-llamadas') ?? 15), usarCache: false, log: () => {}, archivoClave: ARCHIVO_CLAVE })
  console.log(`  empresa ${EMPRESA} · ${aplicar ? 'APLICA' : 'sólo lectura'} · precios → ${lista.name} (${lista.currency_code})`)
  const { run, resumen } = await sincronizarPrecios(sb, c, {
    company, owner: dueño(), listaPreciosId: lista.id, desde: arg('--desde'), soloLectura: !aplicar,
    aceptados: new Set((arg('--aceptar') ?? '').split(',').map((s) => s.trim()).filter(Boolean)),
  })
  const f = guardar(`sync-precios-${run}.json`, { run, llamadas: c.llamadas(), resumen })
  console.log(JSON.stringify({ run, llamadas: c.llamadas(), ...resumen }, null, 1))
  for (const p of resumen.preciosFrenados) console.log(`   · FRENADO ${p.sku} ${p.nombre}: ${p.de} → ${p.a}`)
  console.log(`  detalle: ${f}`)
}

async function documentos() {
  const { company, categoriaRevisionId, lista } = await contexto()
  const aplicar = bandera('--aplicar')
  const c = crearCliente({ maxLlamadas: Number(arg('--max-llamadas') ?? 40), usarCache: false, log: () => {}, archivoClave: ARCHIVO_CLAVE })
  console.log(`  empresa ${EMPRESA} · ${aplicar ? 'APLICA' : 'sólo lectura'}`)
  const { run, resumen, plan } = await sincronizarDocumentos(sb, c, {
    company, empresaSlug: EMPRESA, owner: dueño(), categoriaRevisionId, listaPreciosId: lista.id,
    // La moneda base de la empresa, para detectar el error de carga de STEL
    // (moneda extranjera con el monto en la base) y guardar la correcta (Fase 201).
    monedaBase: lista.currency_code,
    desde: arg('--desde'), soloLectura: !aplicar,
    leerStel, leerReact: leerReactEmpresa,
    // Sólo Buscatools: los pedidos de Torquetools todavía no se revisaron.
    enlazarEntregas: EMPRESA === 'buscatools',
    log: (m) => console.log(m),
  })
  const bloqueados = plan?.bloqueados ?? []
  const f = guardar(`sync-documentos-${run}.json`, { run, llamadas: c.llamadas(), resumen, bloqueados })
  console.log(JSON.stringify({ run, llamadas: c.llamadas(), ...resumen }, null, 1))
  /*
   * Los bloqueados, en pantalla y uno por línea.
   *
   * Antes esto era un número en el resumen y nada más, y así cinco documentos
   * que STEL no podía meter se quedaron semanas sin que nadie supiera cuáles
   * eran. Un bloqueado no es un error: es el planificador negándose a tocar
   * algo hasta que una persona decida. Para decidir hay que verlo.
   */
  if (bloqueados.length) {
    console.log(`\n  ${bloqueados.length} bloqueado(s) — esperan una decisión, no se tocan solos:`)
    for (const b of bloqueados) {
      const qué = b.numero ?? b.sku ?? b.stel_id ?? '?'
      console.log(`   · ${b.tipo} ${qué} — ${b.motivo}`)
    }
  }
  console.log(`  detalle: ${f}`)
}

async function estado() {
  const { company } = await contexto()
  const { data, error } = await sb.from('stel_sync_state').select('*').eq('company_id', company)
  if (error) throw new Error(error.message)
  console.log(JSON.stringify((data ?? []).map((s) => ({
    entidad: s.entity, estado: s.last_status, checkpoint: s.cursor_modified_at,
    inicio: s.last_started_at, fin: s.last_finished_at, llamadas: s.last_calls,
    error: s.last_error, bloqueado: Boolean(s.locked_at), resumen: s.last_summary,
  })), null, 1))
}

const acciones = { productos, precios, documentos, estado }
if (!acciones[comando]) { console.error('uso: productos | precios | documentos | estado  [--desde X] [--aplicar] [--crear-nuevos]'); process.exit(1) }
acciones[comando]().catch((e) => { console.error('✗', limpiar(e.message)); process.exit(1) })
