import type { DefinicionAtributo } from '@/modules/catalogo/types'
import { partesDeDescripcion, type DatosProductoImpreso, type ParteDescripcion } from './descripcionProducto'
import { formatearDomicilio } from './formato'
import { numeroConRevision } from './revisiones'
import type { DocumentoDetalle, LineaDocumento, TipoDocumento } from '../types'

/**
 * El modelo de lo que se imprime.
 *
 * Se arma **sólo con los snapshots del documento**. Nunca se consulta el
 * precio ni el nombre actual del producto, ni se recalcula un total: un
 * documento de 2026-01 tiene que imprimirse hoy exactamente como se imprimió
 * entonces, y 19 de los 288 históricos no cierran sus totales. Reconstruirlos
 * los "arreglaría" y perderíamos el dato.
 */

/**
 * Los seis formatos del legacy + los dos de Packing List (Fase 149).
 *
 * El Packing List es la hoja de empaque: lo que viaja, sin precios ni totales,
 * para que el que recibe tilde lo que llegó. «Packing List» muestra sólo la
 * referencia, el producto y la cantidad; «detalle» agrega la descripción del
 * producto. Las dos llevan al pie los bultos y las firmas de preparado/recibido.
 */
export type FormatoImpresion =
  | 'valorado'
  | 'sin-valorar'
  | 'sin-impuestos'
  | 'pro-forma'
  | 'sin-totales'
  | 'ticket'
  | 'packing'
  | 'packing-detalle'

export const FORMATOS: { valor: FormatoImpresion; etiqueta: string }[] = [
  { valor: 'valorado', etiqueta: 'Valorado' },
  { valor: 'sin-valorar', etiqueta: 'Sin valorar' },
  { valor: 'sin-impuestos', etiqueta: 'Sin impuestos' },
  { valor: 'pro-forma', etiqueta: 'Pro forma' },
  { valor: 'sin-totales', etiqueta: 'Sin totales' },
  { valor: 'ticket', etiqueta: 'Ticket' },
  { valor: 'packing', etiqueta: 'Packing List' },
  { valor: 'packing-detalle', etiqueta: 'Packing List detalle' },
]

export interface OpcionesImpresion {
  formato: FormatoImpresion
  /** Los precios de la línea ya incluyen el impuesto. */
  preciosConImpuestos: boolean
  papel: 'A4' | 'carta'
  /**
   * El documento lleva la foto del producto (Fase 19 · E6).
   *
   * Es una decisión del FORMATO, no de cada línea: cuando está en `true`, la
   * columna de la foto existe en TODAS las filas aunque el producto no tenga
   * imagen. Un producto con foto y uno sin foto no pueden mover las columnas.
   */
  conFotos: boolean
}

export const OPCIONES_INICIALES: OpcionesImpresion = {
  formato: 'valorado',
  preciosConImpuestos: false,
  papel: 'A4',
  /*
   * CON FOTO (Fase 82).
   *
   * Estuvo en `false` exactamente una fase: la 80 las apagó para que la hoja
   * del alta midiera como el papel, y lo que hacía falta era que las dos
   * midieran IGUAL, no que midieran poco. Dicho por quien lo usa: «puse tres
   * productos con imágenes y no se les ve; es importante que si tiene imagen
   * se le vea».
   *
   * El renglón mide lo mismo tenga foto o no: el cuadro existe siempre y
   * cuando no hay imagen queda vacío y transparente. Ver `.marcoVacio`.
   */
  conFotos: true,
}

/** Qué muestra cada formato. Es la misma tabla del legacy, explícita. */
export interface QueMostrar {
  precios: boolean
  impuestos: boolean
  totales: boolean
  ticket: boolean
  /** El encabezado dice PRO FORMA en vez del nombre del documento. */
  proForma: boolean
  /**
   * Packing List (Fase 149): `'simple'` sólo cantidades, `'detalle'` con la
   * descripción del producto, `'no'` cuando no es un packing.
   */
  packing: 'no' | 'simple' | 'detalle'
}

export function queMostrar(formato: FormatoImpresion): QueMostrar {
  const esPacking = formato === 'packing' || formato === 'packing-detalle'
  return {
    // Un packing nunca lleva precios, impuestos ni totales: es lo que viaja.
    precios: formato !== 'sin-valorar' && !esPacking,
    impuestos: formato !== 'sin-valorar' && formato !== 'sin-impuestos' && !esPacking,
    totales: formato !== 'sin-valorar' && formato !== 'sin-totales' && !esPacking,
    ticket: formato === 'ticket',
    proForma: formato === 'pro-forma',
    packing: formato === 'packing' ? 'simple' : formato === 'packing-detalle' ? 'detalle' : 'no',
  }
}

/** El título de la hoja según el formato (PACKING LIST / PRO FORMA / el del tipo). */
function tituloDeHoja(ver: QueMostrar, tipo: TipoDocumento, moneda: string | null): string {
  if (ver.packing !== 'no') return 'PACKING LIST'
  if (ver.proForma) return 'PRO FORMA'
  return tituloDocumento(tipo, moneda)
}

export const TITULO_DE: Record<TipoDocumento, string> = {
  cotizacion: 'COTIZACIÓN DE VENTA',
  pedido: 'PEDIDO DE VENTA',
  entrega: 'NOTA DE ENTREGA',
}

/**
 * El título del documento, localizado por la moneda.
 *
 * En España (Torquetools, EUR) la «nota de entrega» se llama «ALBARÁN»; la
 * cotización y el pedido no cambian de nombre. Se decide por la moneda del
 * documento porque es el dato de país que hay —`companies` no tiene columna de
 * país— y la única empresa en EUR es la de Granada.
 */
export function tituloDocumento(tipo: TipoDocumento, moneda: string | null): string {
  if (tipo === 'entrega' && moneda === 'EUR') return 'ALBARÁN DE VENTA'
  return TITULO_DE[tipo]
}

export interface EmpresaImpresion {
  nombre: string
  razonSocial: string | null
  cuit: string | null
  direccion: string | null
  telefono: string | null
  email: string | null
  web: string | null
  color: string
  /**
   * El logo de la empresa, embebido como `data:` URL (Fase 188).
   *
   * Es el logo cargado por ESA empresa, bajado del bucket y embebido para que
   * html2canvas lo dibuje (una imagen cross-origin del storage mancha el canvas
   * y sale en blanco). `null` cuando la empresa no tiene logo: ahí el documento
   * va SIN logo, nunca con el de otra empresa.
   */
  logoUrl?: string | null
}

export interface LineaImpresa {
  id: string
  esCapitulo: boolean
  numero: number | null
  sku: string | null
  nombre: string | null
  descripcion: string | null
  cantidad: number
  /** Ya con el impuesto adentro si la opción lo pide. */
  precio: number | null
  descuentoPct: number
  subtotal: number | null
  /** La alícuota de la línea, que el legacy muestra en la columna IMP. */
  impuestoPct: number | null
  /** La foto del producto, si el formato las lleva y el producto tiene una. */
  foto: string | null
  /**
   * Marca, modelo, origen, NCM y los atributos que distinguen al producto
   * (Fase 28 · E9). Es lo que el sistema anterior pone debajo del nombre, y
   * reemplaza a la descripción libre cuando el producto tiene datos.
   */
  partes: ParteDescripcion[]
  /** El plazo de entrega prometido (2026-11): sale debajo de la descripción. */
  plazo?: string | null
  /** Alternativa a la línea de arriba (2026-11): va en chico y no suma. */
  alternativa?: boolean
}

export interface DocumentoImprimible {
  /** El tipo real, para las etiquetas propias de cada documento. */
  tipo: TipoDocumento
  titulo: string
  /** El título comercial del documento, debajo del tipo. */
  subtitulo: string | null
  numero: string
  fecha: string
  cliente: string
  /** El CUIT del cliente, cuando está cargado. */
  clienteCuit: string | null
  contacto: string | null
  moneda: string | null
  formaPago: string | null
  /** Quién lo emitió, cuando el documento lo tiene cargado. */
  vendedor: string | null
  /** Sólo el remito: el domicilio congelado al emitirlo (Fase 15 · E6). */
  domicilioEntrega: string | null
  /** Sólo el remito, y sólo lo que se haya registrado al emitirlo. */
  transporte: string | null
  seguimiento: string | null
  notas: string | null
  lineas: LineaImpresa[]
  subtotal: number | null
  impuesto: number | null
  total: number | null
  /** El documento del que salió, si lo hay. */
  origen: string | null
  esHistorico: boolean
  /**
   * Para imprimir un documento de COMPRAS con esta misma hoja (Fase 237):
   * cómo se llaman los bloques y la contraparte, y los datos propios que la
   * venta no tiene (llegada estimada, referencia del proveedor…). Sin esto,
   * todo queda como en Ventas.
   */
  rotulos?:
    | {
        bloqueDatos: string
        bloqueContraparte: string
        contraparte: string
        /** El rótulo del identificador fiscal; `null` lo saca. */
        identificador: string | null
      }
    | undefined
  /**
   * Datos propios de un documento de Compras. Con `lado: 'contraparte'` van
   * en el bloque del proveedor y no en el del documento: así las dos columnas
   * quedan parejas en vez de una de nueve renglones al lado de una de uno.
   */
  datosExtra?: readonly { etiqueta: string; valor: string; lado?: 'contraparte' | undefined }[] | undefined
}

function subtotalDeLinea(l: LineaDocumento, factorImpuesto: number): number | null {
  if (l.precioUnitario === null) return null
  const precio = l.precioUnitario * factorImpuesto
  return precio * l.cantidad * (1 - (l.descuentoPct ?? 0) / 100)
}

/**
 * Arma el documento a imprimir.
 *
 * `subtotal`, `impuesto` y `total` salen TAL CUAL del documento guardado. La
 * única cuenta que se hace acá es el subtotal por línea, que es presentación:
 * si no coincide con el total del documento, el que manda es el del
 * documento — y eso es exactamente lo que pasa en 19 cotizaciones históricas.
 */
export function construirImprimible(
  doc: DocumentoDetalle,
  opciones: OpcionesImpresion,
  /** Datos por producto: la foto y con qué armar la descripción. */
  datos?: ReadonlyMap<string, DatosProductoImpreso>,
  /** Definiciones de atributos, para la etiqueta legible de cada uno. */
  definiciones: readonly DefinicionAtributo[] = [],
): DocumentoImprimible {
  const ver = queMostrar(opciones.formato)

  return {
    tipo: doc.tipo,
    titulo: tituloDeHoja(ver, doc.tipo, doc.moneda),
    subtitulo: doc.titulo,
    // «COTI-00012 · Rev. B» cuando hubo revisiones (2026-12-01).
    numero: numeroConRevision(doc.numero, doc.revision),
    fecha: doc.fecha,
    cliente: doc.clienteNombre,
    clienteCuit: doc.clienteCuit,
    /*
     * El contacto impreso: el principal y, si hay, los acompañantes (Fase 40).
     *
     * En una sola línea y no en una lista aparte: el documento ya tiene su
     * diseño y agregar una fila por persona lo empujaría todo. Lo que importa
     * es que el que recibe el papel vea a quién más se le mandó.
     */
    contacto:
      doc.contactosExtra.length > 0
        ? [doc.contactoNombre, ...doc.contactosExtra.map((c) => c.nombre)]
            .filter((x): x is string => !!x)
            .join(', ')
        : doc.contactoNombre,
    moneda: doc.moneda,
    formaPago: doc.formaPago,
    /* El vendedor impreso: el principal y, si hay, los que acompañan
       (Fase 40). En una línea, por el mismo motivo que los contactos: el
       documento ya tiene su diseño y una fila por persona lo empujaría todo. */
    vendedor:
      doc.vendedoresExtra.length > 0
        ? [doc.vendedor, ...doc.vendedoresExtra.map((v) => v.nombre)]
            .filter((x): x is string => !!x)
            .join(', ')
        : doc.vendedor,
    // El remito dice adónde fue. Si no se registró, no se pone la dirección
    // de hoy del cliente: no es la misma información.
    domicilioEntrega: doc.tipo === 'entrega' ? formatearDomicilio(doc.domicilioEntrega) : null,
    transporte: doc.tipo === 'entrega' ? doc.transporte : null,
    seguimiento: doc.tipo === 'entrega' ? doc.seguimiento : null,
    notas: doc.notas,
    lineas: doc.lineas.map((l, i) => {
      // El "precio con impuestos incluidos" usa la alícuota de LA LÍNEA, no
      // un 21 % fijo: el legacy multiplicaba por 1,21 siempre y eso miente
      // en cualquier línea con 10,5 % o exenta.
      const factor = opciones.preciosConImpuestos ? 1 + (l.tasaImpuesto ?? 0) / 100 : 1
      return {
        id: l.id,
        esCapitulo: l.tipoLinea === 'chapter',
        numero: l.numeroLinea ?? i + 1,
        sku: l.sku,
        nombre: l.nombre,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        precio: l.precioUnitario === null ? null : l.precioUnitario * factor,
        descuentoPct: l.descuentoPct ?? 0,
        subtotal: subtotalDeLinea(l, factor),
        impuestoPct: l.tasaImpuesto,
        foto: opciones.conFotos && l.productId ? (datos?.get(l.productId)?.foto ?? null) : null,
        partes: l.productId ? partesDeDescripcion(datos?.get(l.productId), definiciones) : [],
        plazo: l.plazo ?? null,
        alternativa: l.alternativa ?? false,
      }
    }),
    subtotal: doc.subtotal,
    impuesto: doc.impuesto,
    total: doc.total,
    origen: doc.origen?.numero ?? null,
    esHistorico: doc.esHistorico,
  }
}

/**
 * Nombre del archivo, con el mismo formato que el legacy:
 * `fecha - número - cliente - título`.
 */
export function nombreDeArchivo(doc: DocumentoImprimible, extension: string): string {
  const limpiar = (s: string) =>
    s.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim()
  return (
    [doc.fecha.slice(0, 10), doc.numero, doc.cliente].map(limpiar).filter(Boolean).join(' - ') +
    '.' +
    extension
  )
}

/**
 * El documento a imprimir armado desde un BORRADOR, sin guardarlo
 * (Fase 19 · E3).
 *
 * Es la misma estructura que `construirImprimible` y por lo tanto el mismo
 * `VistaImpresion`: **no hay dos formatos del documento**, que era el problema
 * del legacy —una plantilla para la pantalla y otra para el papel, que
 * divergían—.
 *
 * Dos diferencias, y las dos son honestas:
 *
 * - **no hay número**: lo asigna el servidor al crear, así que se dice eso en
 *   vez de inventar uno o dejar el lugar vacío;
 * - **los totales son del borrador**: se calculan acá como previsualización.
 *   `impuesto` y `total` van en `null` a propósito —los calcula el servidor con
 *   el descuento global y la percepción—, igual que en el bloque de totales de
 *   la pantalla de alta.
 */
export function imprimibleDelBorrador(
  tipo: TipoDocumento,
  datos: {
    fecha: string
    cliente: string
    clienteCuit?: string | null
    titulo?: string | null
    contacto: string | null
    moneda: string | null
    formaPago: string | null
    notas: string | null
    lineas: readonly LineaDocumento[]
  },
  opciones: OpcionesImpresion,
  /** Datos por producto: la foto y con qué armar la descripción. */
  productos?: ReadonlyMap<string, DatosProductoImpreso>,
  /** Definiciones de atributos, para la etiqueta legible de cada uno. */
  definiciones: readonly DefinicionAtributo[] = [],
): DocumentoImprimible {
  const ver = queMostrar(opciones.formato)
  let subtotal = 0

  const lineas: LineaImpresa[] = datos.lineas.map((l, i) => {
    const factor = opciones.preciosConImpuestos ? 1 + (l.tasaImpuesto ?? 0) / 100 : 1
    const sub = subtotalDeLinea(l, factor)
    if (l.tipoLinea !== 'chapter' && !l.alternativa && sub !== null) subtotal += sub
    return {
      id: l.id,
      esCapitulo: l.tipoLinea === 'chapter',
      numero: l.numeroLinea ?? i + 1,
      sku: l.sku,
      nombre: l.nombre,
      descripcion: l.descripcion,
      cantidad: l.cantidad,
      precio: l.precioUnitario === null ? null : l.precioUnitario * factor,
      descuentoPct: l.descuentoPct ?? 0,
      subtotal: sub,
      impuestoPct: l.tasaImpuesto,
      // Fase 28 · E9: el alta muestra lo MISMO que el documento guardado —foto
      // y descripción armada con los datos del producto—. Antes no: la hoja
      // del alta era la única que mentía sobre cómo iba a salir impreso.
      foto: opciones.conFotos && l.productId ? (productos?.get(l.productId)?.foto ?? null) : null,
      partes: l.productId ? partesDeDescripcion(productos?.get(l.productId), definiciones) : [],
      plazo: l.plazo ?? null,
      alternativa: l.alternativa ?? false,
    }
  })

  return {
    tipo,
    titulo: tituloDeHoja(ver, tipo, datos.moneda),
    subtitulo: datos.titulo ?? null,
    numero: 'a asignar al crear',
    fecha: datos.fecha,
    cliente: datos.cliente,
    clienteCuit: datos.clienteCuit ?? null,
    contacto: datos.contacto,
    moneda: datos.moneda,
    formaPago: datos.formaPago,
    // El borrador no tiene vendedor ni datos de envío todavía: los pone el
    // documento cuando se crea, no la pantalla que lo está armando.
    vendedor: null,
    domicilioEntrega: null,
    transporte: null,
    seguimiento: null,
    notas: datos.notas,
    lineas,
    subtotal: lineas.length === 0 ? null : subtotal,
    impuesto: null,
    total: null,
    origen: null,
    // Un borrador nunca es histórico: el histórico es lo que migró.
    esHistorico: false,
  }
}

/**
 * Las formas de pago que usa la empresa (Fase 27 · E7).
 *
 * Las mismas del sistema anterior y en su orden. Es una lista para elegir, no
 * una validación: el campo sigue siendo texto libre en la base, así que un
 * documento viejo con otra forma de pago la conserva y se sigue viendo.
 */
export const FORMAS_DE_PAGO = [
  '30 DIAS F/F con ECHEQ',
  '15 DIAS F/F',
  '60 DIAS F/F',
  'Contado',
  '50% adelanto + 50% entrega',
] as const
