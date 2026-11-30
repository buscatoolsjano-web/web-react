import type { OrigenDePrecio } from '../lib/pvp'

/**
 * Cómo se ordena el catálogo (Fase 22 · paridad, #13; stock en Fase 25 · E2).
 *
 * Los que llevan `_desc` son la misma columna al revés. Siete columnas: SKU,
 * Producto, Marca, Categoría, Serie y los dos saldos de stock. Los saldos los
 * ordena la base desde la Fase 25 · E2 —`search_products` los trae con un
 * lateral sobre `stock_balances`, y sólo cuando el orden los pide—, con los
 * «sin saldo» al final en las dos direcciones.
 *
 * **Precio sigue afuera**, y no es un olvido: vive en `product_prices` y
 * depende de qué lista se esté mirando, que la RPC no recibe.
 *
 * Ordenar por stock es sólo para roles internos: `stock_balances` no la puede
 * leer un rol externo (policy `stockbal_select`), así que pedirlo desde afuera
 * no ordena nada ni filtra nada — y la pantalla tampoco lo ofrece.
 */
export const ORDENES_CATALOGO = [
  'relevancia',
  /**
   * El orden por defecto: primero lo que hay en el depósito, después lo que
   * tiene foto, y recién ahí el resto por nombre.
   *
   * Antes el defecto era `nombre`, y con 21.757 productos la primera página
   * eran los que empiezan con «*» o con un número — los que menos se usan.
   * Lo que se usa todos los días es otra cosa: 379 productos tienen stock y
   * 3.979 tienen foto, y que alguien se haya tomado el trabajo de cargarla ya
   * dice que ese producto importa.
   */
  'destacado',
  'nombre', 'nombre_desc',
  'sku', 'sku_desc',
  'modelo', 'modelo_desc',
  'marca', 'marca_desc',
  'categoria', 'categoria_desc',
  'serie', 'serie_desc',
  'tipo', 'tipo_desc',
  'stock_real', 'stock_real_desc',
  'stock_virtual', 'stock_virtual_desc',
] as const

/**
 * Orden del catálogo.
 *
 * Además de las columnas fijas, `attr:<clave>` ordena por un atributo —y
 * `attr:<clave>_desc` al revés— (Fase 28 · E7). No se enumeran: las claves
 * salen de `product_attribute_definitions`, que es dato y no código.
 */
export type OrdenCatalogo = (typeof ORDENES_CATALOGO)[number] | `attr:${string}`

/** `attr:encastre` → `encastre`; cualquier otra cosa → null. */
export function claveDeAtributoOrdenado(orden: OrdenCatalogo): string | null {
  const campo = orden.endsWith('_desc') ? orden.slice(0, -5) : orden
  return campo.startsWith('attr:') ? campo.slice(5) : null
}

/** Las columnas que se pueden ordenar, sin la dirección. */
export const COLUMNAS_ORDENABLES = ['sku', 'nombre', 'marca', 'categoria', 'serie', 'stock_real', 'stock_virtual'] as const

/** Estado completo del catálogo. Vive en la URL, no en useState. */
export interface FiltrosCatalogo {
  q: string
  /** id de marca, no el nombre. */
  marca: string | null
  /** id de categoría. */
  categoria: string | null
  /**
   * Subcategoría (`products.product_type`). Es multi-valor porque un mismo
   * subtipo puede convivir con otros dentro de la categoría elegida.
   */
  subtipos: string[]
  serie: string | null
  /**
   * Filtros por atributo. Multi-valor: OR dentro de la clave, AND entre
   * claves. Un link viejo con `?encastre=1/4+HEX` se sigue leyendo: un valor
   * suelto entra como array de uno.
   */
  atributos: Record<string, string[]>
  /** Rangos numéricos: `{ largo: { min: 25, max: 50 } }`. */
  rangos: Record<string, RangoNumerico>
  pagina: number
  porPagina: number
  orden: OrdenCatalogo
}

export interface RangoNumerico {
  min: number | null
  max: number | null
}

export const FILTROS_INICIALES: FiltrosCatalogo = {
  q: '',
  marca: null,
  categoria: null,
  subtipos: [],
  serie: null,
  atributos: {},
  rangos: {},
  pagina: 1,
  porPagina: 50,
  orden: 'destacado',
}

/** Las opciones del legacy, sin el 500 (que existía sólo porque ya se habían bajado todos). */
/**
 * Cuántos productos por página se pueden pedir.
 *
 * 500 es el techo a propósito y no es arbitrario: cada fila trae su imagen,
 * su precio y sus saldos, así que pedir «todos» con 21.752 productos no es
 * una página, es una descarga. Para llevarse el catálogo entero está Exportar,
 * que para eso existe.
 */
export const OPCIONES_POR_PAGINA = [10, 20, 50, 100, 200, 500] as const

export interface MarcaResumen {
  id: string
  nombre: string
}

/**
 * Una marca del catálogo, con el prefijo de sus referencias (Fase 45).
 *
 * Es aparte de `MarcaResumen` porque esa viaja dentro de cada producto del
 * listado —miles por página— y ahí el prefijo no hace falta. Sólo lo necesita
 * el alta, para proponer la referencia.
 *
 * `prefijo` es normalmente las dos primeras letras del nombre, pero no
 * siempre: TOHNICHI es `TC` porque TORERO ya ocupa `TO`, y CHICAGO PNEUMATIC
 * es `CP` porque es como se llama la marca a sí misma. Por eso es un dato
 * guardado y no algo que se calcule.
 */
export interface MarcaDelCatalogo extends MarcaResumen {
  prefijo: string | null
}

export interface CategoriaResumen {
  id: string
  nombre: string
  slug: string
  /** El slug del catálogo público, si lo tiene: con él matchean las fotos y la
   *  guía con el sitio web (los slugs del ERP son singulares: «punta»). */
  slugPublico: string | null
  necesitaRevision: boolean
}

export interface DefinicionAtributo {
  id?: string
  key: string
  label: string
  unidad: string | null
  tipo: 'text' | 'number' | 'boolean'
  filtrable: boolean
  posicion: number
  /**
   * Si es true el valor se ELIGE de `opciones` y no se escribe.
   *
   * Es lo que impide que «1/4 Hex» y «1/4 HEX» convivan: con el campo libre ya
   * pasó, en 1.176 productos.
   */
  enumerada: boolean
  /**
   * Si esta definición es un extremo de un rango de DOS atributos (Fase 57).
   *
   * `torq_min` y `torq_max` comparten grupo: la pantalla muestra UN filtro
   * «Torque desde … hasta …» en vez de cuatro controles. Viene de la base y no
   * se deduce del nombre, porque las dos convenciones que hay no coinciden:
   * `torq_min`/`torq_max` usa sufijo y `min_kg`/`max_kg` usa prefijo.
   */
  rango: { grupo: string; rol: 'min' | 'max'; label: string } | null
  /** Los valores permitidos, en orden. Vacío cuando no es enumerada. */
  opciones: string[]
  /**
   * `false` = residuo de la importación, no una característica del producto
   * (Fase 43).
   *
   * Seis claves —`catalogo_id`, `catalogo_pagina`, `codigo`, `categoria_full`,
   * `marca_disp` y `modelo`— se listaban en la ficha como si fueran datos
   * técnicos. Dos de ellas repiten columnas que ya están en la tabla y las
   * otras cuatro son plomería del import.
   *
   * El dato NO se borra y se sigue usando: la hoja de catálogo necesita
   * `catalogo_id` y `catalogo_pagina` para encontrar la página escaneada. Lo
   * que cambia es que deja de mostrarse como característica.
   */
  enFicha: boolean
}

export interface ListaDePrecios {
  id: string
  nombre: string
  moneda: string
  esPorDefecto: boolean
}

/** Saldo de stock agregado sobre todos los depósitos. Sólo para roles internos. */
export interface StockProducto {
  real: number
  virtual: number
}

export interface ProductoListado {
  /**
   * `false` cuando su marca (Fase 22 · B) o su categoría (Fase 25 · E1) están
   * fuera del catálogo.
   */
  enCatalogo: boolean
  /** Cuál de los dos interruptores lo dejó afuera. `null` si está adentro. */
  motivoFueraDelCatalogo: 'marca' | 'categoria' | 'ambas' | null
  id: string
  sku: string
  nombre: string
  /**
   * `model_code`: lo que identifica al producto dentro de su marca.
   *
   * Está en el listado y no sólo en el detalle porque es la columna por la que
   * se lee una fila. El `nombre` no sirve para eso: termina siendo la marca, el
   * modelo y los atributos concatenados —«APEX *5422 EMBOCADURA»—, o sea lo
   * mismo que ya dicen las otras columnas, pero ocupando el triple de ancho.
   */
  modelo: string | null
  serie: string | null
  tipo: string | null
  esKit: boolean
  necesitaRevision: boolean
  marca: MarcaResumen | null
  categoria: { id: string; nombre: string; slug: string } | null
  atributos: Record<string, unknown>
  /**
   * El precio que APLICA. null = no hay, y se muestra "Consultar".
   *
   * Desde la Fase 51 puede venir de la fórmula (costo × múltiplo) y no de la
   * tarifa de STEL: `precioOrigen` dice de cuál de las dos, y `precioTarifa`
   * conserva la otra para poder compararlas.
   */
  precio: number | null
  /** De dónde salió `precio`. */
  precioOrigen: OrigenDePrecio
  /**
   * Lo que STEL tiene cargado en la tarifa, siempre.
   *
   * Se conserva aunque mande la fórmula: son 84 productos de SPEEDRILL donde
   * STEL tiene algo que no sigue ninguna regla —de ×2,33 a ×6,73 sobre el mismo
   * costo— y esconder la diferencia sería esconder lo que hay que revisar.
   */
  precioTarifa: number | null
  /**
   * Desde cuándo rige ese precio, en ISO. Es la fecha de su última
   * actualización (Fase 51).
   *
   * Sale del `valid_from` de la fila que rige, no de un `updated_at`: lo que
   * interesa es desde cuándo el producto cuesta eso, no cuándo se tocó el
   * registro. Null cuando no hay precio.
   */
  precioDesde: string | null
  /** Sólo se completa para roles internos. */
  stock: StockProducto | null
  /** Sólo para roles externos: booleano de la vista product_availability. */
  disponible: boolean | null
  /**
   * Imagen principal para el listado. null cuando el producto no tiene
   * ninguna FOTO: un diagrama de catálogo compartido no cuenta como foto.
   */
  imagen: ImagenProducto | null
  /**
   * Sólo en el catálogo de un distribuidor (2026-11-30): lo que él le paga al
   * proveedor. Ahí `precio` es el PVP del proveedor («precio de venta
   * sugerido»). Ausente en el catálogo propio.
   */
  costoDistribuidor?: number | null
}

/**
 * Imagen de producto. `thumbUrl` sólo está poblada cuando la verificación
 * offline la encontró con HTTP 200: nunca se deriva reescribiendo la URL.
 */
export interface ImagenProducto {
  url: string
  thumbUrl: string | null
  /** La versión mediana WebP (1200 px) para verla grande; si falta, `url`. */
  mediumUrl?: string | null | undefined
  kind: 'product_image' | 'shared_diagram' | 'technical_diagram' | 'unknown'
  posicion: number
  esPrincipal: boolean
}

/** De dónde compramos este producto (Fase 40). Sólo para roles internos. */
export interface LinkDeCompra {
  id: string
  /** Quién lo vende: el proveedor, el marketplace, «el de la vuelta». */
  label: string
  url: string
  /** El precio al que se consiguió, cuándo, o lo que convenga recordar. */
  notas: string | null
}

export interface ProductoDetalle extends ProductoListado {
  /** Todas las imágenes, ordenadas por `posicion`. */
  imagenes: ImagenProducto[]
  descripcion: string | null
  descripcionLarga: string | null
  origen: string | null
  ncm: string | null
  pesoG: number | null
  volumenCm3: number | null
  /**
   * Lo que no se le muestra al cliente (Fase 40).
   *
   * Vienen de tablas aparte y no de columnas de `products`, y no es prolijidad:
   * un cliente externo puede leer los productos activos y PostgREST deja pedir
   * las columnas que uno quiera. RLS es por fila, no por columna, así que la
   * única forma de que esto no se lea desde afuera es que esté en otra tabla.
   *
   * `null` cuando quien mira no es interno: no es que no haya, es que no le
   * corresponde verlo.
   */
  notasPrivadas: string | null
  linksDeCompra: LinkDeCompra[] | null
}

export interface PaginaDeProductos {
  productos: ProductoListado[]
  total: number
}

/** Un atributo ya resuelto para mostrar: etiqueta legible, valor y unidad. */
export interface AtributoPresentable {
  key: string
  label: string
  valor: string
  unidad: string | null
}

// ── Facetas ────────────────────────────────────────────────────────────────

export interface OpcionFaceta {
  valor: string
  etiqueta: string
  cantidad: number
}

export interface FacetaAtributo {
  key: string
  label: string
  unidad: string | null
  /** 'enum' → seleccionable; 'range' → min/máx. Lo decide la cardinalidad. */
  clase: 'enum' | 'range'
  opciones: OpcionFaceta[]
  /** Sólo para 'range': extremos reales del conjunto actual. */
  min: number | null
  max: number | null
  /**
   * Cuando la faceta es el apareo de DOS atributos, sus dos claves (Fase 57).
   *
   * El filtro se sigue guardando en las claves REALES, no en una clave
   * inventada del par: así el plan de consulta no cambia y las URLs con
   * filtros que ya andan siguen andando.
   */
  par?: { claveMin: string; claveMax: string } | undefined
}

export interface Facetas {
  /** Los que quedan con TODOS los filtros puestos. Es lo que cuenta el listado. */
  total: number
  /**
   * A cuántos se vuelve soltando todos los filtros menos la búsqueda
   * (Fase 60).
   *
   * Es el número del chip «Todas». Ese botón sirve para QUITAR el filtro de
   * categoría, así que tiene que decir a dónde lleva, no dónde estoy parado:
   * con «Puntas y tubos» puesto mostraba 8.600 —lo ya filtrado— cuando lo
   * que hace al apretarlo es volver a 21.802.
   */
  totalCatalogo: number
  marcas: OpcionFaceta[]
  categorias: OpcionFaceta[]
  subtipos: OpcionFaceta[]
  /** Valores de `series`, para el filtro de la columna SERIE. */
  series: OpcionFaceta[]
  atributos: FacetaAtributo[]
}

// ── Fase 21 · E1: lo que el modal del producto necesita ────────────────────

/**
 * Un movimiento de stock del producto. **Sólo lectura**: el catálogo mira el
 * historial, nunca lo escribe.
 */
export interface MovimientoDeStock {
  id: string
  fecha: string
  /** `opening_balance`, `sale_delivery`, `adjustment`… tal como los guarda la base. */
  tipo: string
  /** Positiva entra, negativa sale. El signo es el dato, no el color. */
  cantidad: number
  origenTipo: string | null
  origenId: string | null
  notas: string | null
}

/**
 * La hoja del catálogo donde aparece el producto.
 *
 * `imagenUrl` es la página escaneada cuando existe; `catalogo` + `pagina`, el
 * dato que traía el sistema anterior. Puede haber una sin la otra.
 */
export interface HojaDeCatalogo {
  catalogo: string | null
  /** El nombre del catálogo impreso («Catálogo SPEEDRILL»), si se lo conoce. */
  etiqueta: string | null
  pagina: number | null
  familia: number | null
  imagenUrl: string | null
}
