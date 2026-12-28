/**
 * Fase 14 · Entrega 4 — sync incremental STEL → React.
 *
 *   sincronizarProductos(sb, c, o)   catálogo y precios de catálogo
 *   sincronizarPrecios(sb, c, o)     sólo los precios de catálogo (Torquetools)
 *   sincronizarDocumentos(sb, c, o)  delta de cotizaciones, pedidos y remitos
 *
 * Reglas:
 *   · STEL es el maestro de producto y de precio de catálogo; React manda en
 *     categoría, marca, atributos y stock, y esos campos no se tocan;
 *   · identidad = `external_id` (id de STEL). El SKU sirve una sola vez, para no
 *     duplicar al crear; nunca para re-identificar algo ya vinculado;
 *   · nada de borrado físico: un producto que STEL desactiva queda
 *     `discontinued`;
 *   · el precio de catálogo no toca el precio de las líneas de documentos, que
 *     es historia;
 *   · checkpoint y candado viven en la base (`stel_sync_state`), nunca en el
 *     navegador ni en un archivo local: así el reintento y el resume son fiables;
 *   · un solo sync a la vez por empresa (candado con dueño y vencimiento, más el
 *     índice único de corridas en curso).
 *
 * La API de STEL no admite filtro por fecha en `products` (E000003): el
 * incremental ordena por `utc-last-modification-date:desc` y corta en cuanto
 * llega al checkpoint. Un día normal es 1 página.
 */
import { CATEGORIA_REVISION, ejecutarPlan, hashPlan, planificarE2 } from './stel-reconciliacion.mjs'

const RUTA_PRODUCTOS = 'products'
const RUTA_SERVICIOS = 'services'

/** Cuántos bloqueados se detallan en el resumen. Ver `sincronizarDocumentos`. */
const TOPE_DETALLE_BLOQUEADOS = 50

/**
 * Tope de productos NUEVOS que el sync diario crea solo (Fase 182). Un delta
 * diario normal trae unos pocos; si de golpe hacen falta muchos más, algo raro
 * pasó —un bulk en STEL, un error— y conviene mirarlo a mano antes de crear un
 * montón. Vincular productos que YA existen no cuenta: eso siempre se hace.
 */
const TOPE_PRODUCTOS_NUEVOS_AUTO = 25

/** Lo que STEL dice de un ítem, en los términos de React. */
export function productoDeStel(item, { categoriaRevisionId, crear = false } = {}) {
  return {
    stel_id: String(item.id),
    sku: (item['full-reference'] ?? '').trim(),
    name: item.name ?? '',
    description: item.description ?? '',
    product_type: item.clase === 'services' ? 'Servicio' : '',
    status: item.inactive || item.deleted ? 'discontinued' : 'active',
    crear,
    category_id: categoriaRevisionId ?? null,
  }
}

const ts = (x) => Date.parse(x ?? '') || 0

/**
 * Página a página desde el más reciente, hasta pasar el checkpoint.
 * Devuelve los ítems ordenados de más viejo a más nuevo (para que el checkpoint
 * avance de forma monótona aunque la corrida se corte por la mitad).
 */
export async function leerItemsModificados(c, { desde = null, maxPaginas = 40, limite = 200, incluirServicios = true } = {}) {
  const corte = ts(desde)
  const out = []
  let alcanzoElCheckpoint = false
  for (const [ruta, clase] of incluirServicios ? [[RUTA_PRODUCTOS, 'products'], [RUTA_SERVICIOS, 'services']] : [[RUTA_PRODUCTOS, 'products']]) {
    for (let p = 0; p < maxPaginas; p++) {
      const pagina = await c.get(ruta, { sort: 'utc-last-modification-date:desc', limit: limite, start: p * limite })
      const arr = Array.isArray(pagina) ? pagina : []
      for (const it of arr) {
        if (corte && ts(it['utc-last-modification-date']) <= corte) { alcanzoElCheckpoint = true; break }
        out.push({ ...it, clase })
      }
      if (alcanzoElCheckpoint || arr.length < limite) break
      if (p === maxPaginas - 1) throw new Error(`STEL ${ruta}: el incremental necesitó más de ${maxPaginas} páginas; correr un full sync a propósito`)
    }
    alcanzoElCheckpoint = false
  }
  return out.sort((a, b) => ts(a['utc-last-modification-date']) - ts(b['utc-last-modification-date']))
}

/** Productos de React ya vinculados a esos ids de STEL, con su precio en la lista. */
async function leerProductosVinculados(sb, company, stelIds, listaPreciosId) {
  const mapa = new Map()
  for (let i = 0; i < stelIds.length; i += 150) {
    const lote = stelIds.slice(i, i + 150)
    const { data, error } = await sb.from('products')
      .select('id, sku, name, description, status, product_type, external_id')
      .eq('company_id', company).eq('external_source', 'stel').in('external_id', lote)
    if (error) throw new Error(`productos vinculados: ${error.message}`)
    for (const p of data ?? []) mapa.set(p.external_id, { ...p, precio: null })
  }
  if (!listaPreciosId || mapa.size === 0) return mapa
  const ids = [...mapa.values()].map((p) => p.id)
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await sb.from('product_prices')
      .select('product_id, amount, valid_from').eq('company_id', company).eq('price_list_id', listaPreciosId)
      .is('valid_to', null).in('product_id', ids.slice(i, i + 150))
    if (error) throw new Error(`precios: ${error.message}`)
    for (const pr of data ?? []) {
      for (const p of mapa.values()) if (p.id === pr.product_id) p.precio = pr.amount
    }
  }
  return mapa
}

async function tomar(sb, company, entidad, owner) {
  const r = await sb.rpc('stel_sync_tomar', { p_company: company, p_entidad: entidad, p_owner: owner })
  if (r.error) throw new Error(`sync_tomar: ${r.error.message}`)
  return r.data
}

async function cerrar(sb, run, estado, cursor, cursorId, llamadas, resumen, error) {
  const r = await sb.rpc('stel_sync_cerrar', {
    p_run: run, p_estado: estado, p_cursor: cursor, p_cursor_id: cursorId,
    p_llamadas: llamadas, p_resumen: resumen, p_error: error ?? null,
  })
  if (r.error) throw new Error(`sync_cerrar: ${r.error.message}`)
}

/**
 * @param o {
 *   company, owner, categoriaRevisionId, listaPreciosId,
 *   crearNuevos = false, maxNuevos = 50, desde = null (fuerza el checkpoint),
 *   soloLectura = false, log
 * }
 */
export async function sincronizarProductos(sb, c, o) {
  const log = o.log ?? (() => {})
  const { run, cursor_modified_at: checkpoint } = await tomar(sb, o.company, 'products', o.owner)
  const desde = o.desde ?? checkpoint ?? null
  const resumen = {
    desde, leidos: 0, actualizados: 0, creados: 0, sinCambios: 0, nuevosNoCreados: 0,
    skuExistente: 0, desactivados: 0, precios: { creados: 0, actualizados: 0, sinCambios: 0, sinProducto: 0 },
    errores: [],
  }
  let cursor = desde
  let cursorId = null
  try {
    if (!desde && !o.forzarFullSync) {
      throw new Error('sin checkpoint: pasar --desde <fecha> para el primer incremental, o --full-sync a propósito')
    }
    const items = await leerItemsModificados(c, { desde, maxPaginas: o.maxPaginas ?? 40, incluirServicios: o.incluirServicios !== false })
    resumen.leidos = items.length
    // En sólo lectura se compara acá mismo contra React: el dry run tiene que
    // decir qué cambiaría, no limitarse a contar lo leído.
    const enReact = o.soloLectura ? await leerProductosVinculados(sb, o.company, items.map((i) => String(i.id)), o.listaPreciosId) : null
    if (o.soloLectura) resumen.cambiosPrevistos = { producto: [], precio: [] }
    let creados = 0
    for (const item of items) {
      const puedeCrear = Boolean(o.crearNuevos) && creados < (o.maxNuevos ?? 50)
      const payload = productoDeStel(item, { categoriaRevisionId: o.categoriaRevisionId, crear: puedeCrear })
      if (!payload.sku) { resumen.errores.push({ stel_id: payload.stel_id, error: 'sin referencia' }); continue }
      if (o.soloLectura) {
        const actual = enReact.get(payload.stel_id)
        if (!actual) {
          if (payload.crear) resumen.creados++
          else resumen.nuevosNoCreados++
        } else {
          const difieren = ['name', 'description', 'status', 'product_type'].filter((k) => (actual[k] ?? '') !== (payload[k] ?? ''))
          if (difieren.length) {
            resumen.actualizados++
            if (resumen.cambiosPrevistos.producto.length < 40) resumen.cambiosPrevistos.producto.push({ sku: payload.sku, campos: difieren })
          } else resumen.sinCambios++
        }
      } else {
        const r = await sb.rpc('stel_sync_producto', { p_run: run, p: payload })
        if (r.error) { resumen.errores.push({ stel_id: payload.stel_id, sku: payload.sku, error: r.error.message }); continue }
        const res = r.data.resultado
        if (res === 'creado') { resumen.creados++; creados++ } else if (res === 'actualizado') resumen.actualizados++
        else if (res === 'sin_cambios') resumen.sinCambios++
        else if (res === 'nuevo_no_creado') resumen.nuevosNoCreados++
        else if (res === 'sku_existente') resumen.skuExistente++
      }
      if (payload.status === 'discontinued') resumen.desactivados++

      const precio = Number(item['sales-price'])
      if (o.listaPreciosId && Number.isFinite(precio) && precio > 0 && o.soloLectura) {
        const actual = enReact.get(payload.stel_id)
        if (!actual) resumen.precios.sinProducto++
        else if (actual.precio === null || actual.precio === undefined) { resumen.precios.creados++; if (resumen.cambiosPrevistos.precio.length < 40) resumen.cambiosPrevistos.precio.push({ sku: payload.sku, de: null, a: precio }) }
        else if (Number(actual.precio) !== precio) { resumen.precios.actualizados++; if (resumen.cambiosPrevistos.precio.length < 40) resumen.cambiosPrevistos.precio.push({ sku: payload.sku, de: Number(actual.precio), a: precio }) }
        else resumen.precios.sinCambios++
      }
      if (o.listaPreciosId && Number.isFinite(precio) && precio > 0 && !o.soloLectura) {
        const rp = await sb.rpc('stel_sync_precio', { p_run: run, p: { stel_id: payload.stel_id, price_list_id: o.listaPreciosId, amount: precio } })
        if (rp.error) resumen.errores.push({ stel_id: payload.stel_id, error: `precio: ${rp.error.message}` })
        else if (rp.data.resultado === 'creado') resumen.precios.creados++
        else if (rp.data.resultado === 'actualizado') resumen.precios.actualizados++
        else if (rp.data.resultado === 'sin_cambios') resumen.precios.sinCambios++
        else resumen.precios.sinProducto++
      }
      cursor = item['utc-last-modification-date'] ?? cursor
      cursorId = payload.stel_id
      if ((resumen.actualizados + resumen.creados) % 100 === 0 && resumen.actualizados + resumen.creados > 0) log(`  productos con cambios: ${resumen.actualizados + resumen.creados}`)
    }
    // En sólo lectura el checkpoint no avanza: no se escribió nada.
    await cerrar(sb, run, 'finished', o.soloLectura ? null : cursor, cursorId, c.llamadas(), resumen)
    return { run, resumen }
  } catch (e) {
    await cerrar(sb, run, 'failed', null, null, c.llamadas(), resumen, String(e.message).slice(0, 400))
    throw e
  }
}

/** Un precio que se multiplica o se divide por más de esto no se aplica solo. */
export const SALTO_MAXIMO_PRECIO = 2

/**
 * Qué hacer con cada precio de STEL frente al del ERP.
 *
 * El freno existe por un caso real: STEL tuvo balanceadores de 4.140 EUR
 * cargados a 4,14. Con el sync solo, ese error llega a una cotización al otro
 * día. Un precio en 0 en STEL es «sin cargar», nunca «gratis»: no se toca nada.
 *
 * @param lecturas  [{ stel_id, sku, precio }]
 * @param vinculados Map stel_id → { sku, name, precio } del ERP
 * @param aceptados Set de SKU que una persona ya revisó
 */
export function decidirPrecios(lecturas, vinculados, { aceptados = new Set() } = {}) {
  const r = { aplicar: [], frenados: [], sinCambios: 0, sinPrecio: 0, sinEnlace: [] }
  for (const l of lecturas) {
    const a = Number(l.precio)
    const p = vinculados.get(l.stel_id)
    if (!p) { r.sinEnlace.push(l.sku); continue }
    if (!Number.isFinite(a) || a <= 0) { r.sinPrecio++; continue }
    const de = p.precio === null || p.precio === undefined ? null : Number(p.precio)
    if (de !== null && Math.abs(de - a) < 0.00005) { r.sinCambios++; continue }
    const cambio = { stel_id: l.stel_id, sku: p.sku, nombre: p.name, de, a }
    const salto = de ? Math.max(a / de, de / a) : 1
    if (salto > SALTO_MAXIMO_PRECIO && !aceptados.has(p.sku)) r.frenados.push(cambio)
    else r.aplicar.push(cambio)
  }
  return r
}

/**
 * Sólo los precios de catálogo, para una empresa cuyo maestro de productos no
 * se sincroniza (Torquetools: su catálogo tiene nombres y categorías propios
 * del ERP, y no se pisan).
 *
 * Lo frenado se guarda en el resumen y se vuelve a mirar en cada corrida. Si
 * no, al avanzar el checkpoint se perdería de vista para siempre.
 */
export async function sincronizarPrecios(sb, c, o) {
  const previo = await sb.from('stel_sync_state').select('last_summary').eq('company_id', o.company).eq('entity', 'products').maybeSingle()
  if (previo.error) throw new Error(`estado del sync: ${previo.error.message}`)
  const pendientes = previo.data?.last_summary?.preciosFrenados ?? []
  const { run, cursor_modified_at: checkpoint } = await tomar(sb, o.company, 'products', o.owner)
  const desde = o.desde ?? checkpoint ?? null
  const resumen = { soloPrecios: true, desde, leidos: 0, precios: { creados: 0, actualizados: 0, sinCambios: 0, sinProducto: 0, sinPrecio: 0 }, preciosFrenados: pendientes, sinEnlace: [], errores: [] }
  try {
    if (!desde) throw new Error('sin checkpoint: pasar --desde <fecha> la primera vez')
    const items = (await leerItemsModificados(c, { desde, maxPaginas: o.maxPaginas ?? 15, incluirServicios: false }))
    const lecturas = new Map(pendientes.map((f) => [f.stel_id, { stel_id: f.stel_id, sku: f.sku, precio: f.a }]))
    for (const i of items) {
      const id = String(i.id)
      if (i.deleted) lecturas.delete(id)
      else lecturas.set(id, { stel_id: id, sku: (i['full-reference'] ?? '').trim(), precio: i['sales-price'] })
    }
    const vinculados = await leerProductosVinculados(sb, o.company, [...lecturas.keys()], o.listaPreciosId)
    const d = decidirPrecios([...lecturas.values()], vinculados, { aceptados: o.aceptados })
    resumen.leidos = items.length
    resumen.preciosFrenados = d.frenados
    resumen.sinEnlace = d.sinEnlace.slice(0, 100)
    Object.assign(resumen.precios, { sinCambios: d.sinCambios, sinProducto: d.sinEnlace.length, sinPrecio: d.sinPrecio })
    if (o.soloLectura) resumen.cambiosPrevistos = d.aplicar
    for (const p of d.aplicar) {
      if (!o.soloLectura) {
        const r = await sb.rpc('stel_sync_precio', { p_run: run, p: { stel_id: p.stel_id, price_list_id: o.listaPreciosId, amount: p.a } })
        if (r.error) { resumen.errores.push({ sku: p.sku, error: r.error.message }); continue }
      }
      if (p.de === null) resumen.precios.creados++
      else resumen.precios.actualizados++
    }
    // Con un precio que no entró, el checkpoint no avanza: mañana se reintenta.
    if (resumen.errores.length) throw new Error(`${resumen.errores.length} precio(s) no se pudieron guardar: ${resumen.errores[0].sku} — ${resumen.errores[0].error}`)
    const ultimo = items.at(-1)
    await cerrar(sb, run, 'finished', o.soloLectura ? null : (ultimo?.['utc-last-modification-date'] ?? desde), ultimo ? String(ultimo.id) : null, c.llamadas(), resumen)
    return { run, resumen }
  } catch (e) {
    await cerrar(sb, run, 'failed', null, null, c.llamadas(), resumen, String(e.message).slice(0, 400))
    throw e
  }
}

/** Documentos enlazados a STEL que alguien editó en el ERP: ésos no se pisan. */
async function editadosEnElErp(sb, react) {
  const ids = new Set(Object.values(react.docs).flat().filter((d) => d.updated_by).map((d) => d.id))
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await sb.from('team_activity').select('id, entidad_id').eq('company_id', react.BT)
      .in('entidad', ['cotizacion', 'pedido', 'nota_entrega']).eq('accion', 'edito').not('entidad_id', 'is', null).order('id').range(desde, desde + 999)
    if (error) throw new Error(`actividad: ${error.message}`)
    for (const a of data) ids.add(a.entidad_id)
    if (data.length < 1000) return ids
  }
}

/** Qué cosas del ERP apuntan a un renglón: con una sola, no se borra solo. */
const USOS_DE_RENGLON = {
  quote: [['sales_order_lines', 'quote_line_id'], ['purchase_order_lines', 'sales_quote_line_id'], ['customer_purchase_order_lines', 'quote_line_id'], ['purchase_order_discrepancies', 'quote_line_id']],
  order: [['delivery_lines', 'order_line_id'], ['purchase_order_lines', 'sales_order_line_id'], ['sales_invoice_lines', 'order_line_id']],
  delivery: [['delivery_serials', 'delivery_line_id'], ['sales_invoice_lines', 'delivery_line_id']],
}

/**
 * Renglones que STEL sacó y se pueden sacar también del ERP: los de documentos
 * que nadie editó acá, sin nada que apunte a ellos. Si STEL devuelve un
 * documento SIN renglones no se toca: se parece más a una lectura rota.
 */
async function renglonesBorrables(sb, pendientes, editados) {
  const ok = pendientes.filter((p) => p.stel_lineas > 0 && !editados.has(p.react_id))
  const enUso = new Set()
  for (const [tipo, usos] of Object.entries(USOS_DE_RENGLON)) {
    const ids = ok.filter((p) => p.tipo === tipo).map((p) => p.react_linea_id)
    for (let i = 0; i < ids.length; i += 100) {
      for (const [tabla, columna] of usos) {
        const { data, error } = await sb.from(tabla).select(columna).in(columna, ids.slice(i, i + 100))
        if (error) throw new Error(`${tabla}: ${error.message}`)
        for (const x of data) enUso.add(x[columna])
      }
    }
  }
  return ok.map((p) => p.react_linea_id).filter((id) => !enUso.has(id))
}

/**
 * Enlaza las entregas que llegaron con los renglones de su pedido y pone al día
 * el estado del pedido. Sin esto queda «Sin entregar» para siempre: el pedido
 * entra pendiente y la entrega llega después.
 */
export async function enlazarEntregas(sb, run) {
  const r = await sb.rpc('stel_enlazar_entregas', { p_run: run })
  if (r.error) throw new Error(`enlazar_entregas: ${r.error.message}`)
  return r.data
}

/**
 * Delta de documentos: reutiliza la reconciliación de E2 sobre una ventana.
 *
 * La ventana son los documentos con fecha desde el checkpoint MÁS los que STEL
 * modificó desde entonces, sean de cuando sean.
 * Idempotente, sin efectos de stock y sin consumir secuencias: todo pasa por las
 * mismas RPC, que sólo escriben documentos históricos importados.
 */
export async function sincronizarDocumentos(sb, c, o) {
  const log = o.log ?? (() => {})
  const { run, cursor_modified_at: checkpoint } = await tomar(sb, o.company, 'documents', o.owner)
  const desde = (o.desde ?? checkpoint ?? '').toString().slice(0, 10)
  const resumen = { desde, documentos: 0, cambios: 0, insertados: 0, actualizados: 0, bloqueados: 0, pendientesBorrado: 0, errores: [] }
  try {
    if (!desde) throw new Error('sin checkpoint: pasar --desde <YYYY-MM-DD>')
    const react = await o.leerReact(sb, o.empresaSlug)
    // Un día de más: lo que se toca en STEL mientras corre el sync queda antes
    // del checkpoint nuevo. Releer de más no cuesta nada, es idempotente.
    const corte = new Date(Date.parse(`${desde}T00:00:00Z`) - 864e5).toISOString()
    const conocidos = Object.fromEntries(Object.entries(react.docs).map(([tipo, docs]) => [tipo, new Set(docs.filter((d) => d.external_source === 'stel').map((d) => d.external_id))]))
    const stel = await o.leerStel(c, { desde, conMaestro: false, loteReferencias: 80, modificados: { corte, conocidos } })
    const editados = await editadosEnElErp(sb, react)
    const opciones = (borrados) => ({ categoriaRevisionId: o.categoriaRevisionId, listaBaseId: o.listaPreciosId, monedaBase: o.monedaBase, editadosEnErp: editados, aprobados: { borrados } })
    // Dos vueltas: la primera dice qué renglones sobran; la segunda ya sabe
    // cuáles se pueden borrar y deja afuera los documentos que quedarían a medias.
    const borrables = await renglonesBorrables(sb, planificarE2(stel, react, opciones([])).plan.pendientesBorrado, editados)
    const { plan } = planificarE2(stel, react, { ...opciones(borrables), soloCompletos: true })
    resumen.renglonesBorrados = plan.documentos.reduce((n, d) => n + d.lineas.borrar.length, 0)
    resumen.modificadosQueNoEstanEnElErp = (stel.modificadosAjenos ?? []).slice(0, TOPE_DETALLE_BLOQUEADOS)
    resumen.documentos = plan.documentos.length
    resumen.insertados = plan.documentos.filter((d) => d.operacion === 'insert').length
    resumen.actualizados = plan.documentos.filter((d) => d.operacion === 'update').length
    resumen.bloqueados = plan.bloqueados.length
    /*
     * El DETALLE de los bloqueados, no sólo cuántos.
     *
     * Hasta acá el resumen guardaba `bloqueados: 5` y nada más. El detalle
     * existía sólo dentro del plan, que vive en un archivo ignorado por git en
     * la máquina de quien corrió el sync. Resultado: cinco documentos que STEL
     * no podía meter —dos clientes nuevos, un número repetido, un producto y
     * una cotización— estuvieron semanas en un número que nadie podía abrir.
     *
     * Un bloqueado NO es un error: es el planificador negándose a tocar algo
     * porque hace falta que una persona decida. Para que esa persona decida,
     * tiene que poder ver qué es. Va al resumen, que se guarda en
     * `stel_reconciliation_runs.summary`, así que se puede consultar desde la
     * base sin tener el archivo.
     *
     * Con tope: son casos para resolver a mano, y si alguna vez son cientos el
     * problema es otro y no hay que meter un jsonb gigante en cada corrida.
     */
    resumen.bloqueadosDetalle = plan.bloqueados.slice(0, TOPE_DETALLE_BLOQUEADOS)
    if (plan.bloqueados.length > TOPE_DETALLE_BLOQUEADOS) {
      resumen.bloqueadosDetalleTruncado = plan.bloqueados.length - TOPE_DETALLE_BLOQUEADOS
    }
    resumen.pendientesBorrado = plan.pendientesBorrado.length
    resumen.planHash = hashPlan(plan)
    if (o.soloLectura) {
      await cerrar(sb, run, 'finished', null, null, c.llamadas(), resumen)
      return { run, resumen, plan }
    }
    // Los CLIENTES nunca se crean ni se resuelven por heurística en el sync
    // automático: la identidad del cliente es sensible (match por nombre,
    // ambigüedades) y queda para la reconciliación manual. Los documentos que
    // necesiten un cliente nuevo quedan bloqueados y reportados, no se tocan.
    if (plan.clientes?.length) {
      throw new Error(`el delta necesita ${plan.clientes.length} cliente(s): corre la reconciliación manual`)
    }
    // Los PRODUCTOS faltantes SÍ se crean solos (Fase 182), en el rubro
    // "Pendiente de clasificación STEL", para que la sync no se trabe cada vez
    // que un documento referencia un producto nuevo. Es el MISMO camino que la
    // reconciliación manual (`ejecutarPlan` → `stel_reconciliar_producto`):
    // nacen marcados para revisar, se deduplican por id de STEL / SKU y es
    // idempotente y reversible. Con un tope de seguridad para un delta anormal.
    const aCrear = plan.productos.filter((p) => p.op === 'crear').length
    if (aCrear > TOPE_PRODUCTOS_NUEVOS_AUTO) {
      throw new Error(`el delta crearía ${aCrear} productos nuevos (tope ${TOPE_PRODUCTOS_NUEVOS_AUTO}): corre la reconciliación manual`)
    }
    // La corrida ya está abierta por `stel_sync_tomar`: se reusa (sólo puede
    // haber una por empresa) y la cierra `cerrar` más abajo.
    const hechos = await ejecutarPlan(sb, plan, { run, autorizacion: { planHash: hashPlan(plan), confirmado: true }, log })
    resumen.cambios = hechos.cambios
    // Cuántos productos nuevos se crearon solos y cuántos se vincularon, para que
    // quede registrado qué resolvió la sync sin intervención (Fase 182).
    resumen.productosNuevos = aCrear
    resumen.productosVinculados = plan.productos.length - aCrear
    resumen.errores = hechos.fallidos
    if (o.enlazarEntregas) resumen.entregas = await enlazarEntregas(sb, run)
    await cerrar(sb, run, hechos.fallidos.length ? 'failed' : 'finished', hechos.fallidos.length ? null : new Date().toISOString(), null, c.llamadas(), resumen)
    // El plan también acá: los bloqueados no desaparecen porque la corrida haya
    // aplicado el resto, y quien la corre tiene que poder verlos.
    return { run, resumen, hechos, plan }
  } catch (e) {
    await cerrar(sb, run, 'failed', null, null, c.llamadas(), resumen, String(e.message).slice(0, 400))
    throw e
  }
}

export { CATEGORIA_REVISION }
