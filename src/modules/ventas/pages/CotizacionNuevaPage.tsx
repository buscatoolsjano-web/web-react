import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ActionBar } from '@/components/document/ActionBar'
import { DocSection } from '@/components/document/DocSection'
import { DocumentTabs } from '@/components/document/DocumentTabs'
import docUi from '@/components/document/Document.module.css'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { Button } from '@/components/ui/Button'
import { LinkButton } from '@/components/ui/LinkButton'
import { Icon } from '@/components/icons/Icon'
import { DialogoCambiosSinGuardar } from '@/components/modals/DialogoCambiosSinGuardar'
import { useSalidaConCambios } from '@/hooks/useSalidaConCambios'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { AvisoAutoridadStel } from '../components/AvisoAutoridadStel'
import { BuscadorCliente } from '../components/BuscadorCliente'
import { EditorCabecera } from '../components/EditorCabecera'
import { EditorMasInformacion } from '../components/EditorMasInformacion'
import { useUltimoPrecio } from '../hooks/useUltimoPrecio'
import { useCopiaEnBorrador } from '../hooks/useCopiaEnBorrador'
import { BuscadorNombreHoja } from '../components/BuscadorNombreHoja'
import { EditorLineas, type CampoLinea } from '../components/EditorLineas'
import { ModalCatalogoProductos } from '../components/ModalCatalogoProductos'
import { usePrecargarCatalogoDeDocumento } from '../hooks/useCatalogoParaDocumento'
import { ModalContactos } from '../components/ModalContactos'
import { TotalesDocumento } from '../components/TotalesDocumento'
import { ControlesDeHoja } from '../components/ControlesDeHoja'
import { useOpcionesDeHoja } from '../hooks/useOpcionesDeHoja'
import { VistaPreviaBorrador } from '../components/VistaPreviaBorrador'
import {
  useContactos,
  useNombreDeCliente,
  useSeries,
  useTarifas,
  useVendedores,
  useFormasDePago,
  useAgregarFormaDePago,
  useDisponibilidadLineas,
} from '../hooks/useDocumentos'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { defaultsDeCliente } from '../services/clientes'
import { useAutoridadNumeracion } from '../hooks/useAutoridadNumeracion'
import { DOC_TYPE_DE, mensajeErrorVentas, motivoBloqueo, motivoSerieStel } from '../lib/autoridad'
import {
  alternarAlternativa,
  aPayloadCreacion,
  agregarLinea,
  asignarProductoALinea,
  borradorNuevo,
  cambiarCampo,
  cambiarCliente,
  cambiarLinea as cambiarLineaBorrador,
  cambiarMoneda,
  comoLineasDocumento,
  faltaParaCrear,
  sinLineasVacias,
  hayCambios,
  moverLinea,
  reordenarLinea,
  quitarLinea,
  type Borrador,
  type CampoCabecera,
} from '../lib/borrador'
import { tituloSugerido } from '../lib/tituloSugerido'
import { aplicarDefaults, type DefaultsComerciales } from '../lib/defaults'
import { cadenaVacia } from '../lib/cadena'
import { borrarBorradorGuardado, guardarBorrador, leerBorradorGuardado } from '../lib/borradorGuardado'
import { CadenaDocumento } from '../components/CadenaDocumento'
import { escribeVentas } from '../lib/permisos'
import { tasaDe } from '../lib/tratamientos'
import { crearCotizacion } from '../services/cotizaciones'
import { vincularConsulta } from '../services/consultas'
import { useConsultaEnBorrador } from '../hooks/useConsultaEnBorrador'
import { usePedidoMailEnBorrador } from '../hooks/usePedidoMailEnBorrador'
import { decidirPedido } from '@/modules/emails/services/pedidos'
import { DIAS_DE_VALIDEZ, sumarDias } from '../lib/seguimiento'
import { guardarContactosDocumento } from '../services/contactosDocumento'
import { guardarVendedoresDocumento } from '../services/vendedoresDocumento'
import { productosPorId } from '../services/productosParaLinea'
import { carritoActual, vaciarCarrito } from '@/modules/catalogo/hooks/useCarrito'
import type { DocumentoDetalle } from '../types'
import editor from './EditorCotizacion.module.css'

/** El día de hoy en Argentina: a las 22 h acá, en UTC ya es mañana. */
const hoyLocal = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(
    new Date(),
  )

/** Los campos de `EditorLineas` mapeados al borrador. */
const CAMPO_BORRADOR: Record<CampoLinea, Parameters<typeof cambiarLineaBorrador>[2]> = {
  sku_snapshot: 'sku',
  name_snapshot: 'nombre',
  description_snapshot: 'descripcion',
  quantity: 'cantidad',
  unit_price: 'precioUnitario',
  discount_pct: 'descuentoPct',
  tax_treatment: 'tratamientoImpuesto',
  tax_rate_snapshot: 'tasaImpuesto',
  delivery_time: 'plazo',
}

/**
 * Nueva cotización (Fase 15 · E3).
 *
 * El mismo modelo mental que la edición de E2: **todo vive en un borrador en
 * memoria y no se escribe nada hasta «Crear cotización»**. Antes el alta hacía
 * cuatro viajes al servidor —número, cabecera, líneas, auditoría—; ahora es una
 * sola llamada a `crear_cotizacion`, que valida, numera, inserta, calcula los
 * totales y audita en una transacción. Si algo falla no queda nada, ni siquiera
 * un número consumido de la serie.
 *
 * Tres cosas que el alta no tenía y la edición sí: contacto, vendedor y tarifa.
 * La tarifa además alimenta el precio sugerido de cada línea nueva.
 *
 * Lo único que exige es el cliente (2026-12-18): la moneda sale del cliente o
 * de la lista base de la empresa, y el título se propone con lo que se cotiza.
 * Las dos cosas se ven y se cambian. Sin número hasta el final: lo da el
 * servidor. Y si la numeración la administra STEL, no se puede crear y se dice
 * por qué.
 */
export function CotizacionNuevaPage() {
  const { activa } = useEmpresa()
  const navegar = useNavigate()
  const queryClient = useQueryClient()
  // Las pestañas del alta: «Líneas» (la de trabajo) y «Más información».
  const idPestanas = useId()
  const [pestana, setPestana] = useState<'lineas' | 'masinfo'>('lineas')

  /**
   * El cliente puede venir puesto en la URL (Fase 17 · E4).
   *
   * Es como se llega desde «Nueva cotización» o «Nuevo pedido» en la ficha del
   * cliente. Entra en el borrador **inicial**, no por un efecto: así el
   * documento nace con el cliente puesto en vez de empezar vacío y cambiar, y
   * llegar con el cliente ya elegido no cuenta como «cambios sin guardar».
   */
  const [parametros] = useSearchParams()
  const clienteDeLaUrl = parametros.get('cliente')
  // Desde un mail (2026-12): el asunto llega como título, porque ahí suele
  // venir el número de OC.
  const tituloDeLaUrl = parametros.get('titulo')?.trim().slice(0, 200) ?? ''
  // …y quien escribió el mail, como contacto. Sólo junto con el cliente: un
  // contacto es de UN cliente, y la base rechaza uno de otro.
  const contactoDeLaUrl = parametros.get('contacto') ?? ''
  const inicial = useMemo(() => {
    // Nace con validez (2026-11): sin fecha no hay forma de saber qué
    // cotización venció, y un precio viejo se puede reclamar para siempre.
    const vacio = cambiarCampo(
      borradorNuevo(hoyLocal()),
      'validaHasta',
      sumarDias(hoyLocal(), DIAS_DE_VALIDEZ),
    )
    const conTitulo = tituloDeLaUrl ? cambiarCampo(vacio, 'titulo', tituloDeLaUrl) : vacio
    if (!clienteDeLaUrl) return conTitulo
    const conCliente = cambiarCliente(conTitulo, clienteDeLaUrl).borrador
    return contactoDeLaUrl ? cambiarCampo(conCliente, 'contactoId', contactoDeLaUrl) : conCliente
    // Sólo al montar: cambiar de cliente después no vuelve a mirar la URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  /*
   * La cotización que se estaba armando y se cortó (recarga, otra pestaña, se
   * cerró el navegador): se retoma donde quedó. No si se llegó con algo puesto
   * en la URL —un cliente, el carrito o una copia—, que es un pedido explícito
   * de empezar otra cosa.
   */
  const [recuperada, setRecuperada] = useState(() =>
    clienteDeLaUrl || parametros.get('desde') || parametros.get('copiar') || parametros.get('consulta') || parametros.get('pedido_mail')
      ? null
      : leerBorradorGuardado(activa?.companyId ?? null, 'cotizacion'),
  )
  const [b, setB] = useState<Borrador>(() => recuperada?.borrador ?? inicial)
  // «Duplicar como…» (Fase 233): las líneas de otro documento, si la URL las pide.
  const avisoCopia = useCopiaEnBorrador(activa?.companyId ?? null, 'cotizacion', b.cabecera.listaPrecioId, setB)
  // Una consulta del sitio convertida en cotización (2026-11).
  const desdeConsulta = useConsultaEnBorrador(activa?.companyId ?? null, b.cabecera.listaPrecioId, setB)
  // Un pedido que Claude leyó en un mail (2026-12-28).
  const desdeMail = usePedidoMailEnBorrador(activa?.companyId ?? null, setB)
  // Fase 28 · E1: el catálogo completo, para elegir desde la hoja.
  const [catalogoAbierto, setCatalogoAbierto] = useState(false)
  // Fase 28 · E14: la agenda del cliente, sin abandonar el documento.
  const [contactosAbiertos, setContactosAbiertos] = useState(false)
  // Fase 28 · E12: el formato de la hoja lo maneja la pantalla, para poder
  // ponerlo adentro de la barra de acciones en vez de arriba de la hoja.
  const { opciones: opcionesDeHoja, controles } = useOpcionesDeHoja()

  /**
   * Las líneas que vienen del carrito del catálogo (Fase 22 · paridad, #50).
   *
   * El legacy arma la cotización en su propio modal, con su propia copia del
   * cálculo de totales (`app.js:17635`). Acá el carrito **no crea nada**:
   * trae la selección a esta pantalla, que es la única que crea documentos de
   * venta. Misma autoridad de numeración, mismo borrador, misma validación.
   *
   * El precio se resuelve acá con la tarifa del documento, igual que cuando
   * se elige un producto en el buscador de arriba — el carrito no lo guarda.
   *
   * Se vacía el carrito apenas se cargan las líneas: si se vaciara al
   * guardar, salir sin guardar dejaría la cotización sin hacer Y el carrito
   * vacío. Así, lo peor que pasa es que las líneas quedan en un borrador que
   * se descarta, y volver al catálogo a elegir de nuevo es una acción, no una
   * pérdida silenciosa.
   */
  const [avisoCarrito, setAvisoCarrito] = useState<string | null>(null)
  const desdeCatalogo = parametros.get('desde') === 'catalogo'
  const empresaId = activa?.companyId ?? null
  const carritoConsumido = useRef(false)
  useEffect(() => {
    if (!desdeCatalogo || carritoConsumido.current || !empresaId) return
    const items = carritoActual()
    if (items.length === 0) return
    carritoConsumido.current = true
    const ids = items.map((i) => i.productId)
    void productosPorId(empresaId, ids, { listaPrecioId: b.cabecera.listaPrecioId || null })
      .then((resueltos) => {
        const porId = new Map(resueltos.map((p) => [p.id, p]))
        setB((x) =>
          items.reduce((acc, i) => {
            const p = porId.get(i.productId)
            return agregarLinea(acc, {
              tipoLinea: 'item',
              productId: i.productId,
              sku: p?.sku ?? i.sku,
              nombre: p?.nombre ?? i.nombre,
              descripcion: null,
              cantidad: i.cantidad,
              precioUnitario: p?.precio ?? 0,
              descuentoPct: 0,
              tratamientoImpuesto: 'vat_21',
              tasaImpuesto: 21,
            })
          }, x),
        )
        const sinPrecio = items.filter(
          (i) => typeof porId.get(i.productId)?.precio !== 'number',
        ).length
        if (sinPrecio > 0) {
          setAvisoCarrito(
            sinPrecio === 1
              ? 'Un producto del carrito no tiene precio en esta tarifa: quedó en 0 y hay que ponerlo a mano.'
              : `${sinPrecio} productos del carrito no tienen precio en esta tarifa: quedaron en 0 y hay que ponerlos a mano.`,
          )
        }
        vaciarCarrito()
      })
      .catch((e: unknown) => {
        carritoConsumido.current = false
        setAvisoCarrito(e instanceof Error ? e.message : String(e))
      })
  }, [desdeCatalogo, empresaId, b.cabecera.listaPrecioId])
  /**
   * La vista previa (Fase 19 · E3).
   *
   * Desde 1440 px entra al lado del editor y se muestra sola: es ahí donde
   * hay lugar para una hoja A4 sin achicar el formulario. Abajo de eso es un
   * panel que se abre, porque partir la pantalla en dos columnas angostas no
   * ayuda a nadie.
   */
  // Fase 22: desde 1280 entran el panel y la hoja. Antes eran 1440 y la
  // hoja quedaba chica igual.
  const pantallaAncha = useMediaQuery('(min-width: 1280px)')
  /*
   * `null` = nadie lo eligió todavía, y entonces manda la pantalla: con
   * 1280 px o más la hoja entra al lado del editor y se muestra sola. Una vez
   * que se toca el botón, gana lo que pidió la persona (Fase 84).
   *
   * Antes era un `boolean` y la pantalla ancha le ganaba siempre: la hoja no
   * se podía cerrar, y para completar los datos quedaba un tercio del ancho.
   * Es la misma forma que ya usaba el detalle del documento.
   */
  const [previaPedida, setPreviaPedida] = useState<boolean | null>(null)
  const verPrevia = previaPedida ?? pantallaAncha
  const [avisoContacto, setAvisoContacto] = useState(false)
  const [avisoTarifa, setAvisoTarifa] = useState(false)
  // Fase 17 · E2. `tocados` es la memoria de lo que eligió la persona: el
  // default de un cliente nunca pisa un campo que ya tocó. `defaults` se
  // guarda para volver a evaluarlo cuando aparece la moneda.
  const [tocados, setTocados] = useState<ReadonlySet<CampoCabecera>>(new Set())
  const [defaults, setDefaults] = useState<DefaultsComerciales | null>(null)
  const [avisosCliente, setAvisosCliente] = useState<string[]>([])
  /** En qué moneda se cargaron los precios, si después se cambió la del documento. */
  const [monedaDePrecios, setMonedaDePrecios] = useState<string | null>(null)
  // Si se cambia de cliente dos veces seguidas, la respuesta que llega tarde
  // no tiene que pisar a la del cliente que quedó elegido.
  const pedidoDeDefaults = useRef(0)

  /**
   * Los defaults que llegaron y todavía no se aplicaron.
   *
   * Hasta la Fase 19 · E1 la respuesta se aplicaba dentro del `.then()`, sobre
   * un borrador guardado en una referencia que un efecto sincronizaba. El
   * problema no era que la respuesta llegara **tarde**: era que llegaba
   * **temprano**. Un efecto pasivo React lo agenda, no lo corre en el acto, así
   * que una promesa ya resuelta gana la carrera, la referencia todavía apunta
   * al borrador ANTERIOR al click, y el `setB` que venía después pisaba el
   * cliente recién elegido con uno vacío.
   *
   * Acá se aplican en un efecto. Un efecto corre **después del commit**, así
   * que ve el borrador de verdad; no hay referencia que pueda quedar vieja
   * porque no hay referencia.
   */
  const porAplicar = useRef<DefaultsComerciales | null | undefined>(undefined)

  const escribe = escribeVentas(activa?.rol)
  const autoridad = useAutoridadNumeracion()

  /**
   * La serie del documento (Fase 19 · E3).
   *
   * El borrador nace con la serie vacía, que significa «la que la empresa
   * tenga por defecto»: así el payload de quien no elige nada es idéntico al
   * de antes. El desplegable igual muestra la de siempre seleccionada, para
   * que se vea cuál es.
   *
   * Lo que bloquea la emisión pasa a ser la autoridad de ESTA serie y no la
   * general: es lo que permite que COT-ERP se pueda emitir mientras COTI
   * sigue bloqueada.
   */
  const series = useSeries('cotizacion', escribe)
  const porDefecto = (series.data ?? []).find((x) => x.esPorDefecto) ?? null
  const serieVisible = b.cabecera.serie || porDefecto?.codigo || ''
  const serieElegida = (series.data ?? []).find((x) => x.codigo === serieVisible) ?? null
  // Mientras las series no llegaron se usa la autoridad general, que es lo
  // que se hacía siempre: no se desbloquea nada por no saber.
  const stel = serieElegida
    ? serieElegida.autoridad === 'STEL'
    : autoridad.stel(DOC_TYPE_DE['cotizacion'])
  // Si hay de dónde elegir, el motivo habla de LA SERIE y dice qué hacer; si
  // no, del tipo, que es todo lo que hay para decir.
  const motivo =
    serieElegida && (series.data ?? []).length > 1
      ? motivoSerieStel(serieElegida.codigo)
      : motivoBloqueo(DOC_TYPE_DE['cotizacion'])

  const tarifas = useTarifas(escribe)
  const formasDePago = useFormasDePago(escribe)
  const agregarFormaDePago = useAgregarFormaDePago()
  const vendedores = useVendedores(escribe)
  /**
   * La moneda que rige mientras nadie eligió otra: la de la lista por defecto,
   * que es la primera. Se CALCULA y no se escribe en el borrador: si se
   * escribiera, entrar y salir sin tocar nada contaría como «cambios sin
   * guardar».
   */
  const monedaBase = tarifas.data?.[0]?.moneda ?? ''
  const moneda = b.cabecera.moneda || monedaBase
  const contactos = useContactos(b.cabecera.customerId || null)
  // Misma clave que usa el buscador de cliente: sale de la caché.
  const clienteElegido = useNombreDeCliente(b.cabecera.customerId || null)

  /**
   * El alta recibe el payload COMO VARIABLE, no lo saca del estado.
   *
   * Cerrando sobre `b`, lo que se manda es el borrador del render en el que
   * React Query fijó las opciones del observer —y v5 las fija en un EFECTO—.
   * Apretar «Crear» en el mismo tick en que entran los defaults del cliente
   * mandaba el borrador anterior: la pantalla mostraba la tarifa y la moneda,
   * y el documento se creaba sin ninguna de las dos. Armar el payload en el
   * `onClick` lo toma del render que la persona está viendo.
   */
  const crear = useMutation({
    mutationFn: async (payload: ReturnType<typeof aPayloadCreacion>) => {
      const r = await crearCotizacion(activa!.companyId, payload.cabecera, payload.lineas)
      /*
       * Los secundarios, recién después de que el documento exista (Fase 40).
       *
       * No es atómico y no puede serlo desde el navegador: el alta es una RPC
       * que devuelve el id, y hasta tenerlo no hay a qué colgarlos. Si esta
       * segunda llamada fallara, el documento queda creado con su contacto
       * principal —que sí viaja en el alta— y sin los acompañantes, que se
       * agregan editándolo. Es el peor caso posible y es recuperable.
       */
      if (b.cabecera.contactosExtra.length > 0) {
        await guardarContactosDocumento(
          'cotizacion',
          r.id,
          b.cabecera.contactoId === '' ? null : b.cabecera.contactoId,
          b.cabecera.contactosExtra,
        )
      }
      if (b.cabecera.vendedoresExtra.length > 0) {
        await guardarVendedoresDocumento(
          'cotizacion',
          r.id,
          b.cabecera.vendedorId === '' ? null : b.cabecera.vendedorId,
          b.cabecera.vendedoresExtra,
        )
      }
      // La consulta del sitio queda vinculada a la cotización. Si falla, la
      // cotización ya existe: no se pierde nada, la consulta queda sin enlace.
      if (desdeConsulta.consulta) {
        await vincularConsulta(desdeConsulta.consulta.id, r.id, desdeConsulta.consulta.estado).catch(() => undefined)
      }
      if (desdeMail.pedido) await decidirPedido(desdeMail.pedido.id, 'cotizado', r.id).catch(() => undefined)
      return r
    },
    onSuccess: (r) => {
      borrarBorradorGuardado(activa?.companyId ?? null, 'cotizacion')
      if (desdeMail.pedido) void queryClient.invalidateQueries({ queryKey: ['emails', activa?.companyId, 'pedidos'] })
      if (desdeConsulta.consulta) {
        void queryClient.invalidateQueries({ queryKey: ['consultas', activa?.companyId] })
        void queryClient.invalidateQueries({ queryKey: ['notificaciones', activa?.companyId] })
        void queryClient.invalidateQueries({ queryKey: ['nav', activa?.companyId, 'sin-leer', 'consultas'] })
      }
      void queryClient.invalidateQueries({ queryKey: ['ventas', activa?.companyId] })
      // `replace`: volver atrás no tiene que traer de nuevo el formulario vacío.
      void navegar(`/ventas/cotizaciones/${r.id}`, { replace: true })
    },
  })

  // Con el alta ya enviada no se pregunta nada: el borrador se convirtió en
  // documento y la navegación es parte del guardado.
  // El catálogo, pedido antes de que lo abran (Fase 29 · E18).
  // En el alta se agregan líneas sí o sí: se precarga siempre.
  usePrecargarCatalogoDeDocumento(b.cabecera.listaPrecioId || null, true)

  const sucio = hayCambios(b, inicial) && !crear.isSuccess && !crear.isPending
  const salida = useSalidaConCambios(sucio)

  // Lo escrito se guarda en el navegador a cada cambio (es una escritura a un
  // sistema externo, no un estado de React: va en un efecto).
  const companyIdAlta = activa?.companyId ?? null
  useEffect(() => {
    if (crear.isSuccess || crear.isPending) return
    if (hayCambios(b, inicial)) guardarBorrador(companyIdAlta, 'cotizacion', b)
    else borrarBorradorGuardado(companyIdAlta, 'cotizacion')
  }, [b, inicial, companyIdAlta, crear.isSuccess, crear.isPending])

  const empezarDeCero = () => {
    borrarBorradorGuardado(companyIdAlta, 'cotizacion')
    setRecuperada(null)
    setB(inicial)
  }

  const lineasVisibles = comoLineasDocumento(b)
  // Stock y lo que viene en camino de cada producto, para el plazo (2026-11).
  const disponibilidadLineas = useDisponibilidadLineas(
    lineasVisibles.flatMap((l) => (l.productId ? [l.productId] : [])),
  ).data

  /*
   * El último precio de este cliente, una sola consulta para toda la pantalla
   * (Fase 40). La comparten el editor de líneas —que avisa en naranja cuando
   * el precio no es el de la última vez— y el modal del catálogo, que entra
   * la línea con ese precio en vez del de la tarifa.
   */
  const { historicos } = useUltimoPrecio(b.cabecera.customerId || null, moneda)
  // Para la vista previa: el documento se imprime con NOMBRES, no con ids.
  const nombreDelCliente = clienteElegido.data?.nombre ?? '(cliente sin elegir)'
  const nombreDelContacto =
    (contactos.data ?? []).find((c) => c.id === b.cabecera.contactoId)?.nombre ?? null
  const sugerido = tituloSugerido(b.lineas, clienteElegido.data?.nombre ?? null)
  // Lo que se ve es lo que se crea: con la moneda y el título propuestos.
  const titulo = b.cabecera.titulo.trim() === '' ? sugerido : b.cabecera.titulo
  const completo: Borrador = { ...b, cabecera: { ...b.cabecera, moneda, titulo } }
  // Con el cliente elegido siempre hay un título que proponer, salvo el
  // instante en que su nombre todavía viaja: eso no es algo que falte.
  const falta = faltaParaCrear(titulo === '' ? cambiarCampo(completo, 'titulo', '—') : completo)

  const SUGERIBLES: CampoCabecera[] = ['vendedorId', 'listaPrecioId', 'formaPago', 'moneda']

  const cambiarCampoCabecera = (campo: CampoCabecera, valor: string) => {
    // Lo que se cambia a mano queda marcado y deja de sugerirse.
    if (SUGERIBLES.includes(campo)) {
      setTocados((t) => new Set([...t, campo]))
    }
    setB((x) => cambiarCampo(x, campo, valor))
  }

  /**
   * El equipo de contactos: principal y secundarios cambian JUNTOS (Fase 40).
   *
   * Hacer principal a alguien que ya estaba en la lista mueve dos cosas a la
   * vez; mandarlas por separado dejaría al documento, entre una y otra, con
   * dos principales o con ninguno.
   */
  const cambiarContactos = (principal: string, secundarios: string[]) => {
    // El contacto se sugiere solo al elegir el cliente; tocarlo a mano apaga
    // esa sugerencia, igual que cualquier otro campo sugerible.
    setTocados((t) => new Set([...t, 'contactoId']))
    setB((x) => ({
      ...x,
      cabecera: { ...x.cabecera, contactoId: principal, contactosExtra: secundarios },
    }))
  }

  /** Lo mismo para los vendedores (Fase 40): principal y acompañantes, juntos. */
  const cambiarVendedores = (principal: string, acompanan: string[]) => {
    setTocados((t) => new Set([...t, 'vendedorId']))
    setB((x) => ({
      ...x,
      cabecera: { ...x.cabecera, vendedorId: principal, vendedoresExtra: acompanan },
    }))
  }

  const opcionesValidas = () => ({
    tarifas: tarifas.data ?? [],
    vendedores: vendedores.data ?? [],
    monedaBase,
  })

  /**
   * Pide los defaults del cliente y los aplica cuando llegan.
   *
   * Está separado de `elegirCliente` porque hay dos caminos hasta acá: elegir
   * un cliente a mano, y llegar con uno puesto en la URL. Los dos tienen que
   * terminar en la MISMA regla —la de E2 y E3—, no en dos copias.
   */
  const pedirDefaults = (customerId: string) => {
    if (customerId === '' || !activa) {
      setDefaults(null)
      setAvisosCliente([])
      return
    }

    // Una sola consulta, de cuatro columnas: el cliente sugiere vendedor,
    // tarifa, forma de pago y moneda. Nada de traer la ficha entera.
    const turno = ++pedidoDeDefaults.current
    void defaultsDeCliente(activa.companyId, customerId)
      .then((d) => {
        if (turno !== pedidoDeDefaults.current) return
        // Sólo se anota lo que llegó. Aplicarlo es del efecto de abajo.
        porAplicar.current = d
        setDefaults(d)
      })
      .catch(() => {
        // Que no se puedan leer los defaults no impide cargar el documento.
        if (turno === pedidoDeDefaults.current) setAvisosCliente([])
      })
  }

  const elegirCliente = (customerId: string) => {
    // Directo y no funcional: desde que los defaults se aplican en un efecto
    // —y un efecto corre después del commit— nadie más escribe el borrador
    // entre este click y el commit. Con la forma funcional habría que llamar
    // a `setAvisoContacto` DENTRO del updater, que es un efecto dentro de una
    // función que tiene que ser pura: React puede volver a ejecutarla y el
    // aviso se dispararía de nuevo o se perdería lo aplicado en el medio.
    const r = cambiarCliente(b, customerId)
    setAvisoContacto(r.contactoLimpiado)
    setB(r.borrador)
    pedirDefaults(customerId)
  }

  /**
   * Aplica los defaults que hayan llegado, sobre el borrador ya confirmado.
   *
   * También corre cuando llegan las tarifas o los vendedores: si los defaults
   * del cliente ganan la carrera a esas listas —el caso del cliente que viene
   * en la URL, donde las tres consultas salen juntas—, la tarifa sugerida se
   * descartaba por «no existe en la empresa» y encima se avisaba. Reintentar
   * cuando la lista aparece es barato: `aplicarDefaults` es pura y sólo llena
   * lo que está vacío y nadie tocó.
   */
  useEffect(() => {
    const d = porAplicar.current
    if (d === undefined) return
    const ap = aplicarDefaults(b, d, tocados, opcionesValidas())
    // Se deja anotado mientras las listas no estén: recién cuando llegan se
    // da por aplicado y se deja de reintentar.
    if (tarifas.data && vendedores.data) porAplicar.current = undefined
    setAvisosCliente(ap.avisos)
    setB(ap.borrador)
    // `b` y `tocados` NO van en las dependencias: el efecto no tiene que
    // volver a correr porque la persona escribió, sólo cuando llega algo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaults, tarifas.data, vendedores.data])

  // El cliente reconocido en una consulta del sitio trae sus condiciones igual
  // que uno elegido a mano.
  const yaPedidosDeConsulta = useRef(false)
  useEffect(() => {
    if (yaPedidosDeConsulta.current || !desdeConsulta.consulta || b.cabecera.customerId === '') return
    yaPedidosDeConsulta.current = true
    pedirDefaults(b.cabecera.customerId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desdeConsulta.consulta])

  // Los defaults del cliente que vino en la URL: una sola vez, al montar. El
  // `setState` ocurre dentro del `.then()`, no en el cuerpo del efecto.
  const yaPedidos = useRef(false)
  useEffect(() => {
    if (yaPedidos.current || !clienteDeLaUrl || !activa) return
    yaPedidos.current = true
    pedirDefaults(clienteDeLaUrl)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteDeLaUrl, activa])

  const elegirMoneda = (elegida: string) => {
    // Los números no se convierten: hay que decirlo, o 1,89 USD salen como 1,89 pesos.
    if (b.lineas.some((l) => l.precioUnitario > 0)) setMonedaDePrecios((m) => m ?? moneda)
    else setMonedaDePrecios(null)
    const actual = tarifas.data?.find((t) => t.id === b.cabecera.listaPrecioId)
    const r = cambiarMoneda(b, elegida, actual?.moneda ?? null)
    setAvisoTarifa(r.tarifaLimpiada)

    // Con la moneda ya elegida, la tarifa del cliente puede entrar —o quedar
    // descartada por incompatible, que también se dice.
    const conMoneda = new Set<CampoCabecera>([...tocados, 'moneda'])
    setTocados(conMoneda)
    const ap = aplicarDefaults(r.borrador, defaults, conMoneda, opcionesValidas())
    setAvisosCliente(ap.avisos)
    setB(ap.borrador)
  }

  const cambiarLinea = (clave: string, campo: CampoLinea, valor: string | number | null) =>
    setB((x) => {
      let siguiente = cambiarLineaBorrador(x, clave, CAMPO_BORRADOR[campo], valor)
      if (campo === 'tax_treatment') {
        const tasa = tasaDe(String(valor))
        if (tasa !== null) siguiente = cambiarLineaBorrador(siguiente, clave, 'tasaImpuesto', tasa)
      }
      return siguiente
    })

  /** «Nueva línea»: vacía y con el cursor puesto. Las que traen producto no lo mueven. */
  const [enfocarUltima, setEnfocarUltima] = useState(false)
  const nuevaVacia = () => {
    setEnfocarUltima(true)
    nueva()
  }

  const nueva = (over: Partial<Parameters<typeof agregarLinea>[1]> = {}) =>
    setB((x) =>
      agregarLinea(x, {
        tipoLinea: 'item',
        productId: null,
        sku: null,
        nombre: null,
        descripcion: null,
        cantidad: 1,
        precioUnitario: 0,
        descuentoPct: 0,
        tratamientoImpuesto: 'vat_21',
        tasaImpuesto: 21,
        ...over,
      }),
    )

  if (!escribe) {
    return (
      <EmptyState
        headingLevel={1}
        icon="alert-circle"
        title="Tu rol no crea documentos de venta"
        description="Crear cotizaciones es de administradores y empleados. Podés consultarlas en el listado."
        action={
          <LinkButton to="/ventas/cotizaciones" icon={<Icon name="arrow-left" size={16} />}>
            Volver a Cotizaciones
          </LinkButton>
        }
      />
    )
  }

  // Previsualización con la misma fórmula del servidor para el subtotal. El
  // impuesto y el total quedan en null: dependen del descuento global y de la
  // percepción, y mostrar una cifra propia sería inventar el total.
  const numero = (v: string): number | null => {
    if (v.trim() === '') return null
    const n = Number(v.replace(',', '.'))
    return Number.isFinite(n) ? n : null
  }
  const previo = {
    moneda,
    subtotal: lineasVisibles.reduce(
      (s, l) =>
        s +
        (l.tipoLinea === 'chapter'
          ? 0
          : l.cantidad * (l.precioUnitario ?? 0) * (1 - (l.descuentoPct ?? 0) / 100)),
      0,
    ),
    descuentoPct: numero(b.cabecera.descuentoPct),
    percepcionPct: numero(b.cabecera.percepcionPct),
    impuesto: null,
    total: null,
  } as DocumentoDetalle

  return (
    <div className={`${docUi.pagina} ${docUi.paginaAncha} ${docUi.arrancaEnLaBarra}`}>
      {/* Fase 28 · E12: el encabezado entero se fue. El título ya no se
          dibujaba (E5) y el «volver» se mudó a la barra de acciones, que es
          donde está el resto de lo que se puede hacer acá. El h1 vive en la
          barra, invisible, para que la página siga teniendo encabezado. */}

      {stel ? <AvisoAutoridadStel detalle={motivo} /> : null}

      {crear.error ? (
        <Alert tone="danger" role="alert" title="No se pudo crear la cotización">
          <p>{mensajeErrorVentas(crear.error)}</p>
        </Alert>
      ) : null}

      <ActionBar
        pegajosa
        volver={{ to: '/ventas/cotizaciones', label: 'Cotizaciones' }}
        titulo="Nueva cotización"
        label="Crear cotización"
        /* El circuito también mientras se arma la cotización (Fase 29 · E17).
           Acá no hay documento —ni id que consultar—, así que la cadena va
           vacía y sólo se marca dónde estás parado. Sirve igual: es la primera
           vez que alguien ve el recorrido completo, y es justo cuando no sabe
           qué viene después. */
        pasos={<CadenaDocumento cadena={cadenaVacia()} actual="cotizacion" />}
        primary={
          <Button
            icon={<Icon name="check" size={16} />}
            onClick={() => crear.mutate(aPayloadCreacion(sinLineasVacias(completo)))}
            loading={crear.isPending}
            disabled={falta.length > 0 || stel || autoridad.cargando}
            aria-describedby={stel || falta.length > 0 ? 'motivo-crear' : undefined}
          >
            {crear.isPending ? 'Creando…' : 'Crear cotización'}
          </Button>
        }
        secondary={
          <>
            {/* Fase 28 · E12: el formato de la hoja vive acá y no arriba de la
                hoja: son 40 px que le sacaba al documento. */}
            <ControlesDeHoja {...controles} />
            {/* También con pantalla ancha (Fase 84): «que se pueda cerrar si
                el usuario lo desea, así para completar los datos ocupa todo
                el ancho». Cerrada, el formulario deja de ser una columna de
                un tercio y se estira. */}
            <Button
              variant="secondary"
              icon={<Icon name={verPrevia ? 'eye-off' : 'eye'} size={16} />}
              onClick={() => setPreviaPedida(!verPrevia)}
              aria-expanded={verPrevia}
              aria-label={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
              title={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
            />
            <LinkButton to="/ventas/cotizaciones" variant="ghost">
              Cancelar
            </LinkButton>
          </>
        }
        note={
          stel ? (
            <p id="motivo-crear">{motivo}</p>
          ) : falta.length > 0 ? (
            <p id="motivo-crear">{falta.join(' ')}</p>
          ) : null
        }
      />

      {/* Fase 22 · paridad #50: si un producto del carrito no tiene precio en
          esta tarifa, la línea queda en 0 y se avisa. Dejarla en 0 sin decir
          nada sería cotizar gratis sin que nadie se entere. */}
      {recuperada ? (
        <Alert tone="info" role="status" title="Retomamos la cotización que estabas armando">
          <p>
            Quedó guardada en este navegador ({new Date(recuperada.guardadoEn).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}).
          </p>
          <Button variant="ghost" size="sm" onClick={empezarDeCero}>
            Empezar de cero
          </Button>
        </Alert>
      ) : null}

      {avisoCarrito ? (
        <Alert tone="warning" role="status" title="Productos que vinieron del catálogo">
          <p>{avisoCarrito}</p>
        </Alert>
      ) : null}

      {desdeConsulta.aviso ? (
        <Alert
          tone={desdeConsulta.aviso.tono}
          role={desdeConsulta.aviso.tono === 'danger' ? 'alert' : 'status'}
          title="Cotización desde una consulta del sitio"
        >
          <p>{desdeConsulta.aviso.texto}</p>
        </Alert>
      ) : null}

      {desdeMail.aviso ? (
        <Alert
          tone={desdeMail.aviso.tono}
          role={desdeMail.aviso.tono === 'danger' ? 'alert' : 'status'}
          title="Cotización desde un mail"
        >
          <p>{desdeMail.aviso.texto}</p>
        </Alert>
      ) : null}

      {avisoCopia ? (
        <Alert tone={avisoCopia.tono} role={avisoCopia.tono === 'danger' ? 'alert' : 'status'} title="Duplicado de otro documento">
          <p>{avisoCopia.texto}</p>
        </Alert>
      ) : null}

      {/* Fase 17 · E2: cuando un default del cliente no se puede aplicar, se
          dice por qué. Nunca se aplica un reemplazo en silencio. */}
      {avisosCliente.length > 0 ? (
        <Alert tone="info" role="status" title="Sobre los datos del cliente">
          <ul>
            {avisosCliente.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {monedaDePrecios && monedaDePrecios !== moneda ? (
        <Alert tone="warning" role="status" title={`Revisá los precios: estaban en ${monedaDePrecios}`}>
          <p>
            Cambiar la moneda no convierte los importes ya cargados. Corregilos a {moneda} antes de crear la cotización.
          </p>
        </Alert>
      ) : null}

      <div className={verPrevia && pantallaAncha ? editor.conPrevia : undefined}>
        <div className={editor.columnaEditor}>
          {/* Fase 27 · E1: la serie vive dentro de «1. Datos generales», al lado
          del número. Era una tarjeta aparte con su propio texto de ayuda:
          tres renglones de alto para un desplegable que casi nunca se toca. */}
          <DocSection title="Datos del documento">
            <EditorCabecera
              conValidez
              series={series.data ?? []}
              serie={serieVisible}
              onCambiarSerie={(codigo) => setB((x) => cambiarCampo(x, 'serie', codigo))}
              valores={{ ...b.cabecera, moneda }}
              tituloSugerido={sugerido}
              onCambiarMoneda={elegirMoneda}
              formasDePago={formasDePago.data ?? []}
              cargandoFormasDePago={formasDePago.isPending}
              onAgregarFormaDePago={agregarFormaDePago}
              vendedores={vendedores.data ?? []}
              contactos={contactos.data ?? []}
              cargandoContactos={contactos.isPending && b.cabecera.customerId !== ''}
              avisoContacto={avisoContacto}
              onAbrirContactos={() => setContactosAbiertos(true)}
              onCambiar={cambiarCampoCabecera}
              onCambiarVendedores={cambiarVendedores}
              onCambiarContactos={cambiarContactos}
              onCambiarCliente={elegirCliente}
            />
          </DocSection>

          {/* «Líneas» y «Más información» en pestañas, como en el detalle y
          como en STEL: apiladas ocupaban media pantalla antes de llegar a
          las líneas. */}
          <DocumentTabs
            id={idPestanas}
            items={[
              { key: 'lineas' as const, label: 'Líneas', count: lineasVisibles.length },
              { key: 'masinfo' as const, label: 'Más información' },
            ]}
            value={pestana}
            onChange={setPestana}
            label="Secciones de la cotización"
          >
          <div className={editor.pestanaAlta} hidden={pestana !== 'masinfo'}>
          <DocSection title="Más información">
            <EditorMasInformacion
              sinMoneda
              valores={{ ...b.cabecera, moneda }}
              tarifas={tarifas.data ?? []}
              avisoTarifa={avisoTarifa}
              onCambiar={cambiarCampoCabecera}
              onCambiarMoneda={elegirMoneda}
            />
          </DocSection>
          </div>
          <div className={editor.pestanaAlta} hidden={pestana !== 'lineas'}>
          <DocSection
            title="Líneas"
            actions={
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Icon name="search" size={16} />}
                  onClick={() => setCatalogoAbierto(true)}
                >
                  Añadir producto
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Icon name="plus" size={16} />}
                  onClick={nuevaVacia}
                >
                  Nueva línea
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => nueva({ tipoLinea: 'chapter', tasaImpuesto: 0 })}
                >
                  Nuevo capítulo
                </Button>
              </>
            }
          >
            <EditorLineas
              lineas={lineasVisibles}
              moneda={moneda}
              editable
              onNueva={nuevaVacia}
              enfocarUltima={enfocarUltima}
              disponibilidad={disponibilidadLineas}
              onAlternar={(clave) => setB((x) => alternarAlternativa(x, clave))}
              historicos={historicos}
              onCambiar={cambiarLinea}
              onEliminar={(clave) => setB((x) => quitarLinea(x, clave))}
              onMover={(clave, d) => setB((x) => moverLinea(x, clave, d))}
              onReordenar={(clave, destino) => setB((x) => reordenarLinea(x, clave, destino))}
              listaPrecioId={b.cabecera.listaPrecioId || null}
              onElegirProducto={(clave, p, precio) =>
                setB((x) =>
                  asignarProductoALinea(x, clave, {
                    productId: p.id,
                    sku: p.sku,
                    nombre: p.nombre,
                    precioUnitario: precio.precio,
                  }),
                )
              }
            />

            {/* Al armar, sólo el Total: el pie queda chico (Fase 165). */}
            <TotalesDocumento doc={previo} lineas={lineasVisibles} soloTotal />
          </DocSection>
          </div>
          </DocumentTabs>
        </div>

        {verPrevia ? (
          <div className={editor.columnaPrevia}>
            <VistaPreviaBorrador
              tipo="cotizacion"
              fecha={b.cabecera.fecha}
              titulo={titulo}
              cliente={nombreDelCliente}
              contacto={nombreDelContacto}
              moneda={moneda || null}
              formaPago={b.cabecera.formaPago || null}
              notas={b.cabecera.notas || null}
              lineas={lineasVisibles}
              ajustarAlAncho={pantallaAncha}
              opcionesDeHoja={opcionesDeHoja}
              // Fase 22 · A6: la hoja edita EL MISMO borrador que el panel de
              // la izquierda. No hay dos documentos que sincronizar: hay uno, y
              // las dos superficies escriben en él.
              edicion={{
                onFecha: (valor) => setB((x) => cambiarCampo(x, 'fecha', valor)),
                // El título también desde la hoja: es donde se ve el hueco.
                onTitulo: (valor) => setB((x) => cambiarCampo(x, 'titulo', valor)),
                onFormaPago: (valor) => setB((x) => cambiarCampo(x, 'formaPago', valor)),
                selectorCliente: (
                  <BuscadorCliente
                    valor={b.cabecera.customerId || null}
                    editable
                    apariencia="hoja"
                    onElegir={(elegido) => elegirCliente(elegido ?? '')}
                  />
                ),
                onNuevoCapitulo: () =>
                  nueva({
                    tipoLinea: 'chapter',
                    cantidad: 0,
                    precioUnitario: 0,
                    tasaImpuesto: 0,
                    tratamientoImpuesto: 'exempt',
                  }),
                onTextoCapitulo: (id, texto) => cambiarLinea(id, 'name_snapshot', texto),
                onCantidad: (id, valor) => cambiarLinea(id, 'quantity', valor),
                onPrecio: (id, valor) => cambiarLinea(id, 'unit_price', valor),
                onDescuento: (id, valor) => cambiarLinea(id, 'discount_pct', valor),
                onNombre: (id, valor) => cambiarLinea(id, 'name_snapshot', valor),
                // En una línea libre, el nombre busca en el catálogo (Fase 232).
                buscadorNombre: (id, nombre) =>
                  b.lineas.find((x) => x.clave === id)?.productId === null ? (
                    <BuscadorNombreHoja
                      valor={nombre}
                      listaPrecioId={b.cabecera.listaPrecioId || null}
                      moneda={moneda || null}
                      historicos={historicos}
                      onTexto={(t) => cambiarLinea(id, 'name_snapshot', t)}
                      onElegir={(p, precio) =>
                        setB((x) =>
                          asignarProductoALinea(x, id, {
                            productId: p.id,
                            sku: p.sku,
                            nombre: p.nombre,
                            precioUnitario: precio.precio,
                          }),
                        )
                      }
                    />
                  ) : null,
                onDescripcion: (id, valor) => cambiarLinea(id, 'description_snapshot', valor),
                onReferencia: (id, valor) => cambiarLinea(id, 'sku_snapshot', valor),
                onEliminar: (id) => setB((x) => quitarLinea(x, id)),
                onAgregar: () => setCatalogoAbierto(true),
              }}
            />
          </div>
        ) : null}
      </div>

      {/* Fase 28 · E1: el catálogo entero, con sus categorías, para elegir
          sin salir del documento. Agrega con el MISMO `nueva()` que el
          buscador de la izquierda: una sola forma de sumar una línea. */}
      {contactosAbiertos && b.cabecera.customerId !== '' ? (
        <ModalContactos
          clienteId={b.cabecera.customerId}
          clienteNombre={nombreDelCliente || 'el cliente'}
          onCerrar={() => setContactosAbiertos(false)}
        />
      ) : null}

      {catalogoAbierto ? (
        <ModalCatalogoProductos
          listaPrecioId={b.cabecera.listaPrecioId || null}
          moneda={moneda || null}
          esInterno={activa?.esInterno ?? false}
          historicos={historicos}
          onCerrar={() => setCatalogoAbierto(false)}
          onAgregar={(p, cantidad, precio) =>
            nueva({
              productId: p.id,
              sku: p.sku,
              nombre: p.nombre,
              cantidad,
              // El precio lo decide el modal: si este cliente ya compró este
              // producto, el que se le cobró; si no, la tarifa del documento.
              // Sin ninguno de los dos, la línea entra en cero y se ve.
              precioUnitario: precio.precio,
            })
          }
        />
      ) : null}

      <DialogoCambiosSinGuardar
        open={salida.preguntando}
        onSalir={salida.salir}
        onQuedarse={salida.quedarse}
      />
    </div>
  )
}
