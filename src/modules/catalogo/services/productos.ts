import { supabase } from '@/services/supabase/client'
import { usaCatalogoCompartido } from '@/features/empresa/catalogoCompartido'
import type { PlanDeConsulta } from '../lib/planDeConsulta'
import { hoyIso, precioVigenteDe } from '../lib/precioVigente'
import { resolverPrecio, type PvpDeProducto } from '../lib/pvp'
import { ordenarPorRelevancia, type PosicionDeRelevancia } from '../lib/relevancia'
import { entraEnLaPortada, leerPortada } from './portada'
import { pedirPvp } from './pvp'
import type {
  ImagenProducto,
  PaginaDeProductos,
  ProductoDetalle,
  ProductoListado,
} from '../types'

/**
 * Columnas del listado.
 *
 * Nunca `select('*')`. Cada columna que sobra son bytes que viajan al
 * navegador de un cliente, y el legacy mandaba las 55 de cada uno de los
 * 21.772 productos.
 *
 * `product_prices` se embebe filtrado por lista; RLS decide de antemano qué
 * listas puede ver este usuario, así que un externo no puede pedir la lista
 * de otro. `stock_balances` sólo se pide para roles internos.
 */
const COLUMNAS_LISTADO = `
  id, sku, name, model_code, series, product_type, attributes, is_kit, needs_review,
  brands ( id, name, is_active ),
  product_categories!products_category_id_fkey ( id, name, slug, is_active ),
  product_prices ( amount, price_list_id, valid_from, valid_to ),
  product_images ( source_url, thumb_url, medium_url, kind, position, is_primary )
` as const

const COLUMNAS_LISTADO_INTERNO = `
  ${COLUMNAS_LISTADO},
  stock_balances ( on_hand, reserved )
` as const

const COLUMNAS_DETALLE = `
  id, sku, name, series, product_type, attributes, is_kit, needs_review,
  model_code, description, description_long, origin_country, ncm_code,
  weight_g, volume_cm3,
  brands ( id, name, is_active ),
  product_categories!products_category_id_fkey ( id, name, slug, is_active ),
  product_prices ( amount, price_list_id, valid_from, valid_to ),
  product_images ( source_url, thumb_url, medium_url, kind, position, is_primary )
` as const

/*
 * Lo interno, en el MISMO viaje y sólo para quien es interno (Fase 40).
 *
 * Las notas privadas y los links de compra viven en tablas propias justamente
 * para que no puedan pedirse desde afuera; acá se embeben para no pagar dos
 * consultas más al abrir un producto.
 */
const COLUMNAS_DETALLE_INTERNO = `
  ${COLUMNAS_DETALLE},
  stock_balances ( on_hand, reserved ),
  product_private_notes ( notes ),
  product_purchase_links ( id, label, url, notes, position )
` as const

/** Forma cruda que devuelve PostgREST. */
interface FilaProducto {
  id: string
  sku: string
  name: string
  model_code: string | null
  series: string | null
  product_type: string | null
  attributes: unknown
  is_kit: boolean
  needs_review: boolean
  brands: { id: string; name: string; is_active?: boolean } | null
  product_categories: { id: string; name: string; slug: string; is_active?: boolean } | null
  product_prices: { amount: number; price_list_id: string; valid_from: string | null; valid_to: string | null }[] | null
  product_images: FilaImagen[] | null
  stock_balances?: { on_hand: number; reserved: number }[] | null
}

interface FilaImagen {
  source_url: string | null
  thumb_url: string | null
  medium_url?: string | null
  kind: string
  position: number
  is_primary: boolean
}

interface FilaProductoDetalle extends FilaProducto {
  product_private_notes?: { notes: string } | { notes: string }[] | null
  product_purchase_links?:
    | { id: string; label: string; url: string; notes: string | null; position: number }[]
    | null
  description: string | null
  description_long: string | null
  origin_country: string | null
  ncm_code: string | null
  weight_g: number | null
  volume_cm3: number | null
}

const CLASES_IMAGEN = new Set(['product_image', 'shared_diagram', 'technical_diagram', 'unknown'])

function mapearImagen(f: FilaImagen): ImagenProducto | null {
  if (!f.source_url) return null
  return {
    url: f.source_url,
    // thumb_url sólo viene poblada si la verificación offline la encontró
    // con HTTP 200. Nunca se deriva reescribiendo el nombre del archivo:
    // medido, el 51 % de las de WordPress no tiene miniatura y el 100 % de
    // las de apexbits tampoco.
    thumbUrl: f.thumb_url,
    mediumUrl: f.medium_url ?? null,
    kind: (CLASES_IMAGEN.has(f.kind) ? f.kind : 'unknown') as ImagenProducto['kind'],
    posicion: f.position,
    esPrincipal: f.is_primary,
  }
}

function mapearImagenes(filas: FilaImagen[] | null): ImagenProducto[] {
  return (filas ?? [])
    .map(mapearImagen)
    .filter((i): i is ImagenProducto => i !== null)
    // A igual posición, la principal primero: 7.066 productos importados tienen
    // la principal empatada en la posición 0 con otra foto, y sin este desempate
    // el listado y la galería podían mostrar la otra.
    .sort((a, b) => a.posicion - b.posicion || Number(b.esPrincipal) - Number(a.esPrincipal))
}

function atributosDe(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {}
}

/**
 * Suma los saldos de todos los depósitos.
 *
 * Hoy hay un depósito por empresa, pero el modelo admite varios y la
 * consulta devuelve una fila por depósito. Sumar 1 o 2 filas de la página
 * actual no es el antipatrón del legacy: aquel sumaba sobre 21.772.
 *
 * Devuelve null (no cero) si no llegó ninguna fila: para un rol externo RLS
 * deniega la tabla, y "no sé" no es lo mismo que "hay cero".
 */
function agregarStock(filas: FilaProducto['stock_balances']): ProductoListado['stock'] {
  if (!filas || filas.length === 0) return null
  let real = 0
  let reservado = 0
  for (const f of filas) {
    real += f.on_hand
    reservado += f.reserved
  }
  return { real, virtual: real - reservado }
}

/**
 * Por qué un producto no está en el catálogo, cuando no está.
 *
 * Desde la Fase 25 · E1 hay dos interruptores —la marca y la categoría— y el
 * cartel del modal tiene que decir cuál, porque cuál es lo que hay que ir a
 * tocar en Configuración para arreglarlo.
 */
function motivoFuera(f: FilaProducto): ProductoListado['motivoFueraDelCatalogo'] {
  const marcaFuera = f.brands ? f.brands.is_active === false : false
  const categoriaFuera = f.product_categories ? f.product_categories.is_active === false : false
  if (marcaFuera && categoriaFuera) return 'ambas'
  if (marcaFuera) return 'marca'
  if (categoriaFuera) return 'categoria'
  return null
}

function mapearListado(f: FilaProducto): ProductoListado {
  /*
   * El embed viene filtrado por `price_list_id`, pero NO por vigencia: la
   * unique de `product_prices` es lista + producto + `valid_from`, así que la
   * misma lista puede traer varias filas del mismo producto.
   *
   * Hasta la Fase 51 se tomaba `[0]`, y con historia cargada eso es la fila
   * que el planner quiso devolver primero. Ahora decide `precioVigenteDe`, la
   * misma función que usa Ventas para sugerir el precio de una línea.
   */
  const vigente = precioVigenteDe(f.product_prices ?? [], hoyIso())
  const precio = vigente?.monto ?? null
  const motivoFueraDelCatalogo = motivoFuera(f)

  return {
    id: f.id,
    sku: f.sku,
    nombre: f.name,
    modelo: f.model_code,
    serie: f.series,
    tipo: f.product_type,
    esKit: f.is_kit,
    necesitaRevision: f.needs_review,
    marca: f.brands ? { id: f.brands.id, nombre: f.brands.name } : null,
    // Fase 22 · B: si la marca está desactivada, el producto NO está en el
    // catálogo. Se puede llegar por un link viejo o desde un documento, y la
    // pantalla lo aclara en vez de hacer como si nada.
    //
    // Fase 25 · E1: la categoría desactivada hace exactamente lo mismo. Las
    // dos condiciones están del lado del servidor dentro de `search_products`;
    // esto es sólo para lo que se abre por id o por SKU, que no pasa por ahí.
    enCatalogo: motivoFueraDelCatalogo === null,
    motivoFueraDelCatalogo,
    categoria: f.product_categories
      ? {
          id: f.product_categories.id,
          nombre: f.product_categories.name,
          // El `slug` es lo estable: el nombre visible se puede editar, y el
          // comparador decide por familia («punta», «balanceador»).
          slug: f.product_categories.slug,
        }
      : null,
    atributos: atributosDe(f.attributes),
    /* Lo que da la TARIFA. La fórmula se superpone después, en `aplicarPvp`,
       porque necesita una consulta más y esto es una función pura. */
    precio,
    precioOrigen: precio === null ? 'ninguno' : 'tarifa',
    precioTarifa: precio,
    // Desde cuándo rige ese precio: es «la última actualización» que pide la
    // ficha. Null cuando no hay precio, o cuando la fila no trae fecha.
    precioDesde: vigente?.desde ?? null,
    stock: agregarStock(f.stock_balances),
    disponible: null,
    // Sólo una FOTO puede ser principal. Un producto cuya única imagen sea
    // un diagrama de catálogo compartido queda sin imagen y muestra el
    // placeholder: 3.544 productos están en ese caso, y fingir que tienen
    // foto sería peor que no mostrar nada.
    imagen: mapearImagenes(f.product_images).find((i) => i.esPrincipal) ?? null,
  }
}

/**
 * Superpone el PVP de la fórmula sobre el precio de la tarifa (Fase 51).
 *
 * Va acá, en el ÚNICO lugar por donde pasan todos los caminos que leen un
 * producto —el listado, el detalle por id y el detalle por SKU—, y no en cada
 * pantalla. Así el catálogo, la ficha, el modal de «Añadir productos» y el
 * comparador muestran el mismo número sin que nadie tenga que acordarse de
 * aplicar la fórmula: el bug clásico de este tipo de cambio es la pantalla que
 * quedó mostrando el precio viejo.
 *
 * Una consulta más por página. Son hasta 50 ids en un solo viaje contra una
 * vista indexada por producto, y la alternativa —calcular el PVP en la misma
 * consulta— obligaría a meter `price_list_items` en el embed del catálogo.
 *
 * SI FALLA, NO ROMPE. Un error acá deja los precios de la tarifa, que es lo que
 * se mostraba hasta la Fase 51: el catálogo tiene que abrir igual. Para un rol
 * externo la RLS de la vista no devuelve nada y pasa lo mismo, sin ruido.
 */
/**
 * Superpone el PVP ya traído. PURA: no sale a la red (Fase 61).
 *
 * Separar el pedido de la aplicación es lo que permite pedirlo EN PARALELO con
 * las filas en `consultarProductos`. Antes era una sola función que pedía y
 * aplicaba, y por eso sólo podía arrancar cuando las filas ya habían llegado.
 */
function conPvpAplicado<T extends ProductoListado>(
  productos: readonly T[],
  mapa: ReadonlyMap<string, PvpDeProducto>,
): T[] {
  if (mapa.size === 0) return [...productos]
  return productos.map((p) => {
    const resuelto = resolverPrecio(mapa.get(p.id), p.precioTarifa)
    return { ...p, precio: resuelto.monto, precioOrigen: resuelto.origen }
  })
}

/**
 * Pide el PVP y lo aplica, en ese orden.
 *
 * Para los caminos donde NO se puede paralelizar: la ficha busca por SKU, así
 * que el id del producto no se conoce hasta que la fila llegó. Un producto
 * solo, una vez: no vale la pena mover nada para eso.
 */
async function aplicarPvp<T extends ProductoListado>(
  companyId: string,
  productos: readonly T[],
): Promise<T[]> {
  if (productos.length === 0) return [...productos]
  return conPvpAplicado(productos, await pedirPvp(companyId, productos.map((p) => p.id)))
}

function mapearDetalle(f: FilaProductoDetalle): ProductoDetalle {
  /* Una relación 1:1 embebida puede llegar como objeto o como array de uno,
     según cómo PostgREST resuelva la FK. Se normaliza acá y no en la pantalla. */
  const nota = Array.isArray(f.product_private_notes)
    ? (f.product_private_notes[0]?.notes ?? null)
    : (f.product_private_notes?.notes ?? null)

  return {
    ...mapearListado(f),
    imagenes: mapearImagenes(f.product_images),
    descripcion: f.description,
    descripcionLarga: f.description_long,
    origen: f.origin_country,
    ncm: f.ncm_code,
    pesoG: f.weight_g,
    volumenCm3: f.volume_cm3,
    /* `undefined` es «no se pidió» —la consulta de un externo no los trae— y
       se traduce a null: no hay dato que mostrar, y tampoco uno vacío que
       invite a escribir donde no corresponde. */
    notasPrivadas: f.product_private_notes === undefined ? null : nota,
    linksDeCompra:
      f.product_purchase_links === undefined
        ? null
        : [...(f.product_purchase_links ?? [])]
            .sort((a, b) => a.position - b.position)
            .map((l) => ({ id: l.id, label: l.label, url: l.url, notas: l.notes })),
  }
}

/**
 * Consulta del catálogo: listado y búsqueda, por el mismo camino.
 *
 * Desde la Fase 3.6 hay UNA sola definición de qué productos entran, dentro
 * de `search_products`. Antes el listado armaba su propia cadena de
 * PostgREST y la búsqueda usaba la RPC; mantener las dos en paralelo con
 * multiselección y rangos era pedir que el total del paginador y el de las
 * facetas se desincronizaran. Ya pasó una vez: el paginador decía
 * "1–50 de 407" mostrando 48 filas, porque el conteo no aplicaba los filtros.
 *
 * Son dos pasos porque la RPC devuelve sólo ids y score. Las columnas salen
 * de la MISMA consulta en los dos casos, así que no existe una segunda
 * definición de qué ve cada rol — que es donde suelen aparecer las
 * filtraciones.
 */
export async function consultarProductos(
  plan: PlanDeConsulta,
  priceListId: string | null,
  esInterno: boolean,
  /** Lo que se acaba de cambiar tiene que verse: `false` saltea lo guardado. */
  usarPortada = true,
): Promise<PaginaDeProductos> {
  // Un distribuidor lee el catálogo de su proveedor, con la misma forma.
  if (usaCatalogoCompartido(plan.companyId)) return consultarCompartido(plan)

  // El catálogo sin filtros ya está calculado: ver `portada.ts`.
  if (usarPortada && esInterno && entraEnLaPortada(plan)) {
    const portada = await leerPortada(plan.companyId)
    if (portada) {
      const ids = portada.ids.slice(plan.desplazamiento, plan.desplazamiento + plan.limite)
      return filasDeLaPagina(plan, priceListId, esInterno, ids.map((id, i) => ({ id, rank_position: plan.desplazamiento + i + 1 })), portada.total)
    }
  }

  const { data: ranking, error: errorRpc } = await supabase.rpc('search_products', {
    p_company: plan.companyId,
    // Ver la nota en facetas.ts: los ausentes se omiten, no se mandan en
    // null. Todos tienen DEFAULT NULL en la función.
    ...(plan.texto !== null && { p_query: plan.texto }),
    p_limit: plan.limite,
    p_offset: plan.desplazamiento,
    ...(plan.categoria !== null && { p_category: plan.categoria }),
    ...(plan.marca !== null && { p_brand: plan.marca }),
    p_attrs: plan.atributos,
    ...(plan.subtipos !== null && { p_type: plan.subtipos }),
    ...(plan.serie !== null && { p_series: [plan.serie] }),
    p_ranges: plan.rangos,
    p_orden: plan.orden,
    // Fase 22 · B: el catálogo NO muestra productos de marcas desactivadas.
    // «Sacar del catálogo» dejaba la marca fuera de los filtros y sus 3.807
    // productos seguían en la lista. El filtro va en la consulta —que es la
    // que pagina y cuenta— y no en un .filter() de React, que daría páginas
    // de tamaños raros y un total que no coincide con lo que se ve.
    //
    // Ventas NO manda esta bandera: se puede sacar un producto del catálogo
    // comercial sin perder la capacidad de cotizarlo.
    p_solo_catalogo: !esInterno,
  })

  if (errorRpc) {
    // La RPC calcula relevancia y facetas sobre todo el catálogo y puede
    // agotar el timeout cuando Supabase está bajo carga. Para una búsqueda
    // explícita hay un camino de rescate simple y determinista: buscar por
    // SKU/nombre directamente. Así un producto recién creado sigue siendo
    // encontrable aunque todavía tenga una categoría, marca o atributos mal
    // cargados.
    if (plan.texto !== null && plan.texto.trim() !== '') {
      return consultarProductosPorTextoDirecto(plan, priceListId, esInterno)
    }
    throw new Error(`No se pudo leer el catálogo: ${errorRpc.message}`)
  }

  const filasRanking = (ranking ?? []) as PosicionDeRelevancia[] &
    { total_count: number }[]

  if (filasRanking.length === 0) return { productos: [], total: 0 }

  // total_count viene repetido en cada fila (count(*) OVER ()).
  const total = Number(filasRanking[0]?.total_count ?? 0)
  return filasDeLaPagina(plan, priceListId, esInterno, filasRanking, total)
}

/** Las filas de una página, en el orden que ya decidió la base. */
async function filasDeLaPagina(
  plan: PlanDeConsulta,
  priceListId: string | null,
  esInterno: boolean,
  filasRanking: PosicionDeRelevancia[],
  total: number,
): Promise<PaginaDeProductos> {
  if (filasRanking.length === 0) return { productos: [], total }
  const ids = filasRanking.map((r) => r.id)

  let q = supabase
    .from('products')
    .select(esInterno ? COLUMNAS_LISTADO_INTERNO : COLUMNAS_LISTADO)
    .eq('company_id', plan.companyId)
    .in('id', ids)
    // Del listado sólo se trae la imagen PRINCIPAL: la segunda no se muestra
    // y bajarla sería peso puro. En el detalle sí vienen todas.
    .eq('product_images.is_primary', true)

  // Los filtros ya los aplicó la RPC; no hace falta repetirlos acá. Sólo se
  // acota el precio a la lista vigente.
  if (priceListId) q = q.eq('product_prices.price_list_id', priceListId)

  /*
   * LAS FILAS Y EL PVP, A LA VEZ (Fase 61).
   *
   * El listado eran TRES viajes en fila: la RPC que da los ids, las filas de
   * esos ids, y después el PVP de esos mismos ids. Desde Argentina cada uno
   * cuesta ~220 ms fijos de red, así que la cadena se llevaba ~660 ms antes de
   * pintar nada — y el tercero no tenía por qué esperar al segundo: el PVP
   * sólo necesita los IDS, que ya están desde el primero.
   *
   * Ahora son dos: la RPC, y después las filas y el PVP juntos. El que manda
   * es el más lento de los dos, no la suma.
   *
   * `pedirPvp` no tira a propósito: dentro de un `Promise.all` una excepción
   * acá voltearía también las filas, y el catálogo dejaría de abrir por no
   * haber podido calcular un precio. Si falla, quedan los de la tarifa.
   */
  const [respuesta, pvp] = await Promise.all([q, pedirPvp(plan.companyId, ids)])

  const { data, error } = respuesta
  if (error) throw new Error(`No se pudieron leer los resultados: ${error.message}`)

  const filas = (data ?? []) as unknown as FilaProducto[]

  // `.in()` NO conserva el orden de los ids. Sin esto se pierde el orden que
  // calculó Postgres —relevancia si hay búsqueda, nombre o SKU si no— y las
  // filas salen en orden arbitrario.
  const ordenadas = ordenarPorRelevancia(filas, filasRanking)

  return { productos: conPvpAplicado(ordenadas.map(mapearListado), pvp), total }
}

/**
 * El catálogo de un distribuidor (2026-11-30): el de su proveedor, por
 * `catalogo_compartido_pagina`, que hace el ranking de `search_products` y trae
 * las filas con la MISMA forma que el listado de acá, en un solo viaje. Sin
 * costos ni stock; `precio` es el PVP del proveedor y cada fila trae su costo.
 */
async function consultarCompartido(plan: PlanDeConsulta): Promise<PaginaDeProductos> {
  const { data, error } = await supabase.rpc('catalogo_compartido_pagina', {
    p_company: plan.companyId,
    ...(plan.texto !== null && { p_query: plan.texto }),
    p_limit: plan.limite,
    p_offset: plan.desplazamiento,
    ...(plan.categoria !== null && { p_category: plan.categoria }),
    ...(plan.marca !== null && { p_brand: plan.marca }),
    p_attrs: plan.atributos,
    ...(plan.subtipos !== null && { p_type: plan.subtipos }),
    ...(plan.serie !== null && { p_series: [plan.serie] }),
    p_ranges: plan.rangos,
    p_orden: plan.orden,
  })
  if (error) throw new Error(`No se pudo leer el catálogo: ${error.message}`)
  const r = (data ?? {}) as unknown as { total?: number; filas?: (FilaProducto & { costo_distribuidor?: number | null })[] }
  return {
    total: Number(r.total ?? 0),
    productos: (r.filas ?? []).map((f) => ({ ...mapearListado(f), costoDistribuidor: f.costo_distribuidor ?? null })),
  }
}

async function consultarProductosPorTextoDirecto(
  plan: PlanDeConsulta,
  priceListId: string | null,
  esInterno: boolean,
): Promise<PaginaDeProductos> {
  const texto = plan.texto!.trim().replace(/[,()%\\]/g, ' ')
  if (!texto) return { productos: [], total: 0 }

  let q = supabase
    .from('products')
    .select(esInterno ? COLUMNAS_LISTADO_INTERNO : COLUMNAS_LISTADO, { count: 'exact' })
    .eq('company_id', plan.companyId)
    .is('deleted_at', null)
    .or(`sku.ilike.%${texto}%,name.ilike.%${texto}%`)
    .order('name', { ascending: true })
    .range(plan.desplazamiento, plan.desplazamiento + plan.limite - 1)

  if (priceListId) q = q.eq('product_prices.price_list_id', priceListId)

  const { data, error, count } = await q
  if (error) throw new Error(`No se pudo leer el catálogo: ${error.message}`)

  const filas = (data ?? []) as unknown as FilaProducto[]
  const ids = filas.map((f) => f.id)
  const pvp = ids.length > 0 ? await pedirPvp(plan.companyId, ids) : new Map()
  return {
    productos: conPvpAplicado(filas.map(mapearListado), pvp),
    total: count ?? 0,
  }
}

/**
 * Detalle por SKU dentro de la empresa activa.
 *
 * El SKU es único por empresa (`products_company_id_sku_key`), así que el
 * mismo SKU puede existir en Buscatools y en Torquetools: la empresa activa
 * determina cuál se consulta.
 */
/**
 * El producto por su uuid, para el modal del catálogo (Fase 21 · E1).
 *
 * Misma consulta que por SKU —mismas columnas, misma lista de precios, mismo
 * `esInterno`— cambiando sólo por dónde se lo busca. El modal usa el uuid
 * porque es lo que viaja en la URL (`?producto=<uuid>`): un SKU puede tener
 * barras y eñes y termina escapado tres veces.
 */
export async function obtenerProductoPorId(
  companyId: string,
  id: string,
  priceListId: string | null,
  esInterno: boolean,
): Promise<ProductoDetalle | null> {
  let q = supabase
    .from('products')
    .select(esInterno ? COLUMNAS_DETALLE_INTERNO : COLUMNAS_DETALLE)
    .eq('company_id', companyId)
    .eq('id', id)
    .is('deleted_at', null)

  if (priceListId) q = q.eq('product_prices.price_list_id', priceListId)

  const { data, error } = await q
    .order('position', { referencedTable: 'product_images', ascending: true })
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer el producto: ${error.message}`)
  if (!data) return null

  const detalle = mapearDetalle(data as unknown as FilaProductoDetalle)
  return (await aplicarPvp(companyId, [detalle]))[0] ?? detalle
}

/**
 * Los productos hermanos: **misma marca, misma serie y mismo tipo**.
 *
 * Las tres son columnas reales del producto, no una semejanza de nombres. Un
 * `SP.2520/8B` («SPEEDRILL · Adaptador · Adaptador») trae a sus vecinos de
 * medida, que es exactamente lo que el sistema anterior mostraba como
 * «productos relacionados» —y lo que alguien busca cuando tiene el de 8 en la
 * mano y necesita el de 10.
 *
 * NO se relaciona por parecido de texto. Si el producto no tiene serie o no
 * tiene tipo, no hay familia y no se muestra nada: es preferible una sección
 * vacía a una lista de productos que no son variantes de éste.
 */
export async function relacionadosDe(
  companyId: string,
  producto: Pick<ProductoDetalle, 'id' | 'sku' | 'serie' | 'tipo' | 'marca'>,
  priceListId: string | null,
  limite = 8,
): Promise<ProductoListado[]> {
  if (!producto.marca || !producto.serie || !producto.tipo) return []

  let q = supabase
    .from('products')
    // Fase 22 · B: los relacionados son de la MISMA marca, así que si esa
    // marca está fuera del catálogo no hay nada que recomendar. El `!inner`
    // no es decorativo: con el join normal PostgREST devuelve el producto
    // igual y deja la marca en nulo, y se colarían los que hay que esconder.
    .select(COLUMNAS_LISTADO.replace('brands (', 'brands!inner ('))
    .eq('company_id', companyId)
    .eq('brand_id', producto.marca.id)
    .eq('brands.is_active', true)
    .eq('series', producto.serie)
    .eq('product_type', producto.tipo)
    .neq('id', producto.id)
    .is('deleted_at', null)

  if (priceListId) q = q.eq('product_prices.price_list_id', priceListId)

  // Se piden más de los que se muestran: los de la misma familia de SKU se
  // ordenan primero acá abajo, y con `limit` justo podrían quedar afuera.
  const { data, error } = await q.order('sku', { ascending: true }).limit(limite * 6)
  if (error) throw new Error(`No se pudieron leer los relacionados: ${error.message}`)

  const familia = familiaDeSku(producto.sku)
  return (data ?? [])
    .map((f) => mapearListado(f as unknown as FilaProducto))
    .sort((a, b) => {
      // Primero los de la misma raíz de SKU —`SP.2520/8B` y `SP.2520/10B` son
      // el mismo producto en otra medida—, después el resto de la serie.
      const ma = familia !== null && familiaDeSku(a.sku) === familia ? 0 : 1
      const mb = familia !== null && familiaDeSku(b.sku) === familia ? 0 : 1
      return ma !== mb ? ma - mb : a.sku.localeCompare(b.sku, 'es', { numeric: true })
    })
    .slice(0, limite)
}

/**
 * La raíz del código del fabricante: `SP.2520/8B` → `SP.2520`.
 *
 * Sin barra no hay familia. No es una heurística sobre el nombre: es la
 * numeración de parte del propio fabricante, donde lo que va después de la
 * barra es la medida o la variante.
 */
export function familiaDeSku(sku: string): string | null {
  const i = sku.lastIndexOf('/')
  return i > 0 ? sku.slice(0, i) : null
}

export async function obtenerProductoPorSku(
  companyId: string,
  sku: string,
  priceListId: string | null,
  esInterno: boolean,
): Promise<ProductoDetalle | null> {
  let q = supabase
    .from('products')
    .select(esInterno ? COLUMNAS_DETALLE_INTERNO : COLUMNAS_DETALLE)
    .eq('company_id', companyId)
    .eq('sku', sku)
    .is('deleted_at', null)

  if (priceListId) q = q.eq('product_prices.price_list_id', priceListId)

  const { data, error } = await q
    .order('position', { referencedTable: 'product_images', ascending: true })
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer el producto: ${error.message}`)
  if (!data) return null

  const detalle = mapearDetalle(data as unknown as FilaProductoDetalle)
  return (await aplicarPvp(companyId, [detalle]))[0] ?? detalle
}

/**
 * Productos similares por familia técnica (Fase 22 · Etapa B).
 *
 * Reemplaza a `relacionadosDe` como fuente de «parecidos». La diferencia no es
 * de implementación, es de resultado: aquélla exigía misma marca + misma serie
 * + mismo tipo, así que nunca proponía la alternativa de OTRA marca —que es lo
 * que uno busca cuando compara— y devolvía vacío para los 12.637 productos sin
 * datos técnicos.
 *
 * El puntaje lo calcula `productos_similares` en la base, sobre todo el
 * catálogo y no sobre la página que se está viendo. Acá sólo se hidratan las
 * filas con las MISMAS columnas del listado, así el comparador tiene atributos,
 * precio, stock e imagen sin inventar una segunda forma de leer un producto.
 *
 * Dos consultas por producto —el puntaje y las filas—, y las dos las cachea
 * TanStack Query: recorrer el listado dos veces no vuelve a pedir nada.
 */
export async function similaresDe(
  companyId: string,
  productId: string,
  priceListId: string | null,
  esInterno: boolean,
  limite = 6,
): Promise<SimilaresDeProducto> {
  const { data: puntajes, error: errorRpc } = await supabase.rpc('productos_similares', {
    p_product_id: productId,
    p_limite: limite,
  })
  if (errorRpc) throw new Error(`No se pudieron buscar similares: ${errorRpc.message}`)

  const filas = puntajes ?? []
  if (filas.length === 0) return { productos: [], fuentes: new Map() }

  let q = supabase
    .from('products')
    .select(esInterno ? COLUMNAS_LISTADO_INTERNO : COLUMNAS_LISTADO)
    .eq('company_id', companyId)
    .in('id', filas.map((f) => f.id))
    .eq('product_images.is_primary', true)
  if (priceListId) q = q.eq('product_prices.price_list_id', priceListId)

  const { data, error } = await q
  if (error) throw new Error(`No se pudieron leer los similares: ${error.message}`)

  // `.in()` no conserva el orden, y acá el orden ES el resultado: lo calculó
  // la base por cercanía técnica. Sin esto los similares salen alfabéticos.
  const porId = new Map((data ?? []).map((f) => [(f as unknown as FilaProducto).id, f]))
  return {
    productos: filas
      .map((f) => porId.get(f.id))
      .filter((f): f is NonNullable<typeof f> => f !== undefined)
      .map((f) => mapearListado(f as unknown as FilaProducto)),
    // De dónde salió cada uno. La pantalla lo necesita para decir «equivalente»
    // sin pedir nada más, y viene en la MISMA consulta que el puntaje.
    fuentes: new Map(filas.map((f) => [f.id, f.fuente === 'legacy' ? ('legacy' as const) : ('calculated' as const)])),
  }
}

/**
 * Los similares de un producto, con su procedencia.
 *
 * `fuentes` distingue la equivalencia CURADA —alguien de Buscatools la
 * declaró— de la calculada por atributos. La curada va primero, pero eso no
 * cambia los colores del comparador: sigue mostrando en rojo lo que difiere,
 * que es justamente por qué sirve.
 */
export interface SimilaresDeProducto {
  productos: ProductoListado[]
  fuentes: Map<string, 'legacy' | 'calculated'>
}

/**
 * Todo lo que coincide con el filtro, no sólo la página (Fase 22 · paridad, #49).
 *
 * La exportación tiene que dar **lo que se está viendo**: si alguien filtró 37
 * productos, el archivo tiene 37, no 21.828. Pero la pantalla sólo pidió 50,
 * así que hace falta recorrer el resto — de a 500, con el mismo plan y el
 * mismo orden. Es la misma consulta paginada, no una segunda definición de
 * qué entra.
 *
 * El lote es de 500 y no más: el segundo paso hidrata los productos con un
 * `.in(ids)`, y con mil uuid la URL de PostgREST pasa los 37 KB y el
 * servidor devuelve 400. Medido.
 *
 * El tope es alto a propósito —el catálogo entero son 17.996 productos y el
 * legacy los exporta— pero existe: si alguna vez son 100.000, es mejor
 * avisar que colgar la pestaña. Si se llega, se avisa en vez de entregar un
 * archivo cortado en silencio.
 */
export const TOPE_EXPORTACION = 25_000

/** Cada lote traído, para poder decir «llevo 3.500 de 17.996». */
export type AvanceExportacion = (traidos: number, total: number) => void

export async function consultarTodosLosProductos(
  plan: PlanDeConsulta,
  priceListId: string | null,
  esInterno: boolean,
  opciones: { tope?: number; onAvance?: AvanceExportacion; signal?: AbortSignal } = {},
): Promise<{ productos: ProductoListado[]; total: number; truncado: boolean }> {
  const tope = opciones.tope ?? TOPE_EXPORTACION
  const LOTE = 500
  const productos: ProductoListado[] = []
  let total = 0

  for (let desde = 0; desde < tope; desde += LOTE) {
    // Cancelación (Fase 125): entre lote y lote se mira si se abortó. Exportar
    // el catálogo entero son decenas de viajes; si la persona cierra el modal,
    // acá se corta y el archivo no se baja.
    if (opciones.signal?.aborted) throw new DOMException('Exportación cancelada', 'AbortError')
    const pagina = await consultarProductos(
      { ...plan, desplazamiento: desde, limite: Math.min(LOTE, tope - desde) },
      priceListId,
      esInterno,
    )
    total = pagina.total
    productos.push(...pagina.productos)
    opciones.onAvance?.(productos.length, total)
    if (pagina.productos.length === 0 || productos.length >= pagina.total) break
  }

  return { productos, total, truncado: total > productos.length }
}

/** Un producto como candidato a componente de un kit. */
export interface CandidatoComponente {
  id: string
  sku: string
  nombre: string
}

/**
 * Busca productos para usarlos como COMPONENTES de un kit.
 *
 * Deliberadamente no reusa el selector de Ventas: aquel resuelve precio, lista
 * y moneda, que acá no significan nada. Esto sólo necesita id, referencia y
 * nombre.
 *
 * Excluye los kits: no se permiten kits dentro de kits —lo rechaza el trigger
 * de la base igual—, y ofrecerlos sería ofrecer algo que va a fallar.
 */
export async function buscarComponentes(
  companyId: string,
  texto: string,
): Promise<CandidatoComponente[]> {
  const q = texto.trim()
  // Con una o dos letras la búsqueda devuelve medio catálogo y no ayuda.
  if (q.length < 2) return []

  // `or()` de PostgREST se parsea por comas y paréntesis: si llegan del texto
  // de la persona, rompen el filtro o lo cambian de significado. Se van.
  const limpio = q.replace(/[,()%\\]/g, ' ').trim()
  if (limpio === '') return []

  const { data, error } = await supabase
    .from('products')
    .select('id, sku, name')
    .eq('company_id', companyId)
    .eq('is_kit', false)
    .is('deleted_at', null)
    .or(`sku.ilike.%${limpio}%,name.ilike.%${limpio}%`)
    .order('sku')
    .limit(20)

  if (error) throw new Error(`No se pudieron buscar los componentes: ${error.message}`)
  return (data ?? []).map((p) => ({ id: p.id, sku: p.sku, nombre: p.name }))
}
