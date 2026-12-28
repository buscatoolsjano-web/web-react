import {
  Suspense,
  lazy,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { Icon } from '@/components/icons/Icon'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { ActionBar } from '@/components/document/ActionBar'
import { MoreMenu } from '@/components/document/MoreMenu'
import { DocSection } from '@/components/document/DocSection'
import { DocumentTabs } from '@/components/document/DocumentTabs'
import { useTabDeUrl } from '@/components/document/useTabDeUrl'
import docUi from '@/components/document/Document.module.css'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { DialogoCambiosSinGuardar } from '@/components/modals/DialogoCambiosSinGuardar'
import { useSalidaConCambios } from '@/hooks/useSalidaConCambios'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { PanelNotas } from '@/features/notas/PanelNotas'
import { useNotas } from '@/features/notas/useNotas'
import { useAccionesDocumento } from '../components/AccionesDocumento'
import { AvisoAutoridadStel } from '../components/AvisoAutoridadStel'
import { AvisosHistoricos } from '../components/AvisosHistoricos'
import { CadenaDocumento } from '../components/CadenaDocumento'
import { NotaPasoSiguienteVenta } from '../components/NotaPasoSiguiente'
import { pasoSiguienteVenta } from '../lib/pasoSiguiente'
import { CaminoCompras, ConCaminoDeCompras } from '../components/CaminoCompras'
import { InformacionDocumento } from '../components/InformacionDocumento'
import { EditorCabecera } from '../components/EditorCabecera'
import { EditorMasInformacion } from '../components/EditorMasInformacion'
import { useUltimoPrecio } from '../hooks/useUltimoPrecio'
import { BuscadorNombreHoja } from '../components/BuscadorNombreHoja'
import { EditorLineas, type CampoLinea } from '../components/EditorLineas'
import { ModalEntregaParcial } from '../components/ModalEntregaParcial'
import { useCrearFacturaDesdePedido } from '../hooks/useFacturasVenta'
import { ModalFacturar } from '../components/ModalFacturar'
import { PanelAdjuntos } from '../components/PanelAdjuntos'
import { PanelPendientes } from '../components/PanelPendientes'
import { PanelLateralCliente } from '@/modules/clientes/components/PanelLateralCliente'
import { PanelRelacionados } from '../components/PanelRelacionados'
import { PanelAbastecimiento } from '../components/PanelAbastecimiento'
import { PanelStock } from '../components/PanelStock'
import { PanelTrazabilidad } from '../components/PanelTrazabilidad'
import { ModalCatalogoProductos } from '../components/ModalCatalogoProductos'
import { usePrecargarCatalogoDeDocumento } from '../hooks/useCatalogoParaDocumento'
import { ModalContactos } from '../components/ModalContactos'
import { TablaLineas } from '../components/TablaLineas'
import { TotalesDocumento } from '../components/TotalesDocumento'
import { VistaPreviaDocumento } from '../components/VistaPreviaDocumento'
import { puedeUsarEmails } from '@/modules/emails/lib/permisos'
import { ControlesDeHoja } from '../components/ControlesDeHoja'
/*
 * El modal de enviar por mail, perezoso (Fase 84).
 *
 * Adentro va el composer entero y las librerías que arman el PDF, que es
 * mucho código para una pantalla donde la mayoría de las veces nadie lo abre.
 * Y de paso el test de esta página no levanta el cliente de Supabase al
 * cargar el módulo, que es lo que rompe la suite aislada.
 */
const ModalEnviarPorMail = lazy(() =>
  import('../components/ModalEnviarPorMail').then((m) => ({ default: m.ModalEnviarPorMail })),
)
import { useOpcionesDeHoja } from '../hooks/useOpcionesDeHoja'
import {
  useContactos,
  useDireccionesEntrega,
  useDisponibilidad,
  useDocumento,
  usePendientes,
  useCadenaDocumento,
  useRelacionados,
  useRevision,
  useSeries,
  useTarifas,
  useFormasDePago,
  useAgregarFormaDePago,
  useVendedores,
} from '../hooks/useDocumentos'
import { useAutoridadNumeracion } from '../hooks/useAutoridadNumeracion'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useVolverAlListado } from '../hooks/useVolverAlListado'
import {
  mensajeErrorVentas,
  motivoBloqueo,
  TITULO_BANNER_STEL_DERIVADOS,
  type DocTypeVentas,
} from '../lib/autoridad'
import {
  agregarLinea,
  aPayloadPedido,
  asignarProductoALinea,
  cambiarCampo,
  cambiarCliente,
  cambiarLinea as cambiarLineaBorrador,
  cambiarMoneda,
  comoLineasDocumento,
  crearBorrador,
  hayCambios,
  moverLinea,
  reordenarLinea,
  quitarLinea,
  type Borrador,
  type CampoCabecera,
  faltaParaGuardar,
} from '../lib/borrador'
import { escribeVentas } from '../lib/permisos'
import { tasaDe } from '../lib/tratamientos'
import { FalloDeGuardado, ordenarLineas } from '../services/cotizaciones'
import { crearEntregaDesdePedido, lineasParaEntregar } from '../services/entregas'
import { obtenerDocumento } from '../services/documentos'
import { cambiarEstadoPedido, editabilidadPedido, guardarPedido } from '../services/pedidos'
import { guardarContactosDocumento } from '../services/contactosDocumento'
import { guardarVendedoresDocumento } from '../services/vendedoresDocumento'
import type { DocumentoDetalle } from '../types'
import editor from './EditorCotizacion.module.css'

type Pestana = 'lineas' | 'masinfo' | 'entregas' | 'notas' | 'adjuntos' | 'relacionados' | 'trazabilidad'
/*
 * Fase 27 · E5: «Información» dejó de ser pestaña. El panel de cuatro
 * secciones está siempre a la vista, arriba de las líneas, igual que en el
 * alta.
 */
const PESTANAS: Pestana[] = [
  'lineas',
  'masinfo',
  'entregas',
  'notas',
  'adjuntos',
  'relacionados',
  'trazabilidad',
]

/** Campo del editor de líneas → campo del borrador. */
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

export function PedidoDetallePage() {
  const { id } = useParams<{ id: string }>()
  // Al ir de un pedido a otro, el componente se remonta: el borrador de uno
  // nunca puede aparecer en el otro.
  return <Detalle key={id ?? ''} />
}

/**
 * Detalle y edición de un pedido (Fase 15 · E4).
 *
 * Es la misma pantalla que la cotización —shell documental, pestañas, borrador
 * en memoria y un solo «Guardar cambios»— con lo propio del pedido: las
 * entregas (con las reglas del histórico de Stage 2.5) y el stock, que es
 * **sólo informativo**: crear o editar un pedido no reserva ni descuenta nada;
 * el stock se mueve al confirmar una entrega.
 *
 * Hasta E3 cada campo se escribía al perder el foco: no había «Descartar»
 * honesto, ni control de concurrencia, ni aviso al salir. Ahora el único
 * camino de escritura del editor es `guardar_pedido`, en una transacción.
 */
function Detalle() {
  const { id } = useParams<{ id: string }>()
  const navegar = useNavigate()
  const { activa } = useEmpresa()
  const queryClient = useQueryClient()
  const { data: doc, isPending, error } = useDocumento('pedido', id)
  const relacionados = useRelacionados('pedido', id)
  const cadena = useCadenaDocumento('pedido', id)
  const facturar = useCrearFacturaDesdePedido()
  // Los motivos de revisión, clasificados por el servidor (Fase 19 · E4).
  const revision = useRevision('pedido', id)
  const pendientes = usePendientes(doc)

  const [original, setOriginal] = useState<Borrador | null>(null)
  const [borrador, setBorrador] = useState<Borrador | null>(null)
  // Fase 28 · E1: el catálogo completo, para elegir desde la hoja.
  const [catalogoAbierto, setCatalogoAbierto] = useState(false)
  const [enviandoPorMail, setEnviandoPorMail] = useState(false)
  // Fase 28 · E14: la agenda del cliente, sin abandonar el documento.
  const [contactosAbiertos, setContactosAbiertos] = useState(false)

  /**
   * Si se ve la hoja al lado (Fase 26 · E2).
   *
   * `null` = nadie lo eligió todavía, y entonces manda la pantalla: con
   * 1280 px o más la hoja entra al lado del editor y se muestra, como en el
   * alta. Una vez que se toca el botón, gana lo que pidió la persona.
   */
  const pantallaAncha = useMediaQuery('(min-width: 1280px)')
  const [previaPedida, setPreviaPedida] = useState<boolean | null>(null)
  const verPrevia = previaPedida ?? pantallaAncha
  const [ultimoError, setUltimoError] = useState<string | null>(null)
  const [conflicto, setConflicto] = useState(false)
  const [avisoContacto, setAvisoContacto] = useState(false)
  const [avisoTarifa, setAvisoTarifa] = useState(false)
  const [confirmarSalida, setConfirmarSalida] = useState(false)
  /** La ficha rápida del cliente, sin salir del documento (Fase 19 · E4). */
  const [viendoCliente, setViendoCliente] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [generando, setGenerando] = useState(false)
  // «Generar factura» abre una confirmación con los datos fiscales del cliente.
  const [facturando, setFacturando] = useState(false)
  const [errorRemito, setErrorRemito] = useState<string | null>(null)
  const [pestana, setPestana] = useTabDeUrl<Pestana>(PESTANAS, 'lineas')
  /*
   * «Más información» es pestaña sólo con la hoja cerrada (Fase 84).
   *
   * Con la hoja al lado la columna mide unos 500 px, y mandar seis campos a
   * una pestaña ahí es un viaje de ida y vuelta para ver dos datos: va
   * adentro de «Líneas», debajo de la tarjeta. Con la hoja cerrada hay ancho
   * de sobra y se gana su pestaña, como en el sistema anterior.
   *
   * Si alguien la tenía abierta y muestra la hoja, la pestaña deja de
   * existir: se vuelve a «Líneas» en vez de quedar mirando una pestaña que ya
   * no está.
   */
  const hayPestanaMasInfo = !verPrevia
  const pestanaPedida = pestana === 'masinfo' && !hayPestanaMasInfo ? 'lineas' : pestana
  const idPestanas = useId()

  const esInterno = activa?.esInterno ?? false
  // Las notas son del equipo: un cliente no tiene ni la pestaña.
  const pestanaVisible = pestanaPedida === 'notas' && !esInterno ? 'lineas' : pestanaPedida
  const notas = useNotas('pedido', id, esInterno, pestanaVisible === 'notas')
  const escribe = escribeVentas(activa?.rol)
  const autoridad = useAutoridadNumeracion()
  // El listado como estaba, si se llegó desde él (Fase 19 · E2).
  const volver = useVolverAlListado('pedido', 'Pedidos')
  /**
   * Fase 19 · E4: la autoridad que importa es la de LA SERIE DE ESTE pedido,
   * no la general del tipo. `PDV-ERP` numera en el ERP aunque `PDV` —la serie
   * por defecto— la siga numerando STEL, y el piloto se abría diciendo que
   * STEL numeraba «este documento». Es el mismo arreglo que se hizo en la
   * cotización; si la serie no está configurada, se cae a la general, que es
   * lo conservador.
   */
  const seriesPedido = useSeries('pedido', esInterno)
  // Las series de REMITO, para elegir en cuál sale el que se genere acá
  // (Fase 19 · E5). Abrir el diálogo no emite nada; lo que emite es confirmar.
  const seriesRemito = useSeries('entrega', esInterno && escribe)
  const autoridadDeLaSerie =
    (seriesPedido.data ?? []).find((x) => x.codigo === doc?.serie)?.autoridad ?? null
  const stelPedido =
    autoridadDeLaSerie !== null ? autoridadDeLaSerie === 'STEL' : autoridad.stel('sales_order')
  /**
   * Generar el remito (Fase 19 · E5).
   *
   * Abrir el diálogo no emite nada: lo que cierra el botón ya no es la
   * autoridad general sino que NINGUNA serie de remito se emita desde el ERP.
   * Adentro decide la serie elegida, y con la de por defecto —RT, que numera
   * STEL— el «Generar remito» queda bloqueado con su motivo.
   *
   * Ojo: esto habilita CREAR el borrador. Despachar sigue bloqueado por la
   * autoridad general, que es donde está el stock.
   */
  const stelEntrega =
    (seriesRemito.data ?? []).length > 1
      ? !(seriesRemito.data ?? []).some((x) => x.autoridad === 'ERP')
      : autoridad.stel('delivery')

  const lineas = useMemo(() => (doc ? ordenarLineas(doc.lineas) : []), [doc])
  const productIds = useMemo(
    () => lineas.flatMap((l) => (l.productId ? [l.productId] : [])),
    [lineas],
  )
  const stock = useDisponibilidad(productIds)

  const tieneEntregas = (relacionados.data?.entregas.length ?? 0) > 0
  const permiso = editabilidadPedido(doc?.estado ?? '', escribe, tieneEntregas)
  const editando = borrador !== null
  const sucio = borrador !== null && original !== null && hayCambios(borrador, original)
  /**
   * Lo que falta para poder guardar (Fase 29 · E17).
   *
   * El título es obligatorio también al editar, no sólo al crear: es el
   * renglón que sale impreso debajo del tipo de documento, y hasta ahora se
   * podía abrir un documento existente, borrárselo y guardarlo.
   */
  // El catálogo, pedido antes de que lo abran (Fase 29 · E18).
  // Sólo en edición: mirando un documento cerrado no se agrega nada.
  usePrecargarCatalogoDeDocumento(borrador?.cabecera.listaPrecioId ?? null, editando)

  const faltaGuardar = borrador ? faltaParaGuardar(borrador) : []

  const tarifas = useTarifas(editando)
  const formasDePago = useFormasDePago(editando)
  const agregarFormaDePago = useAgregarFormaDePago()
  const vendedores = useVendedores(editando)
  const contactos = useContactos(editando ? borrador.cabecera.customerId || null : null)
  // Fase 17 · E3. Igual que los contactos: sólo se piden en modo edición, que
  // es cuando hay un desplegable que llenar.
  const direcciones = useDireccionesEntrega(editando ? borrador.cabecera.customerId || null : null)

  // Salir con cambios pregunta: otro pedido, el menú, atrás del navegador o
  // cerrar la pestaña. Cambiar de pestaña interna no navega y no pregunta.
  const salida = useSalidaConCambios(sucio)

  const refrescar = () => queryClient.invalidateQueries({ queryKey: ['ventas', activa?.companyId] })

  /** El ÚNICO camino de escritura del editor. */
  const guardar = useMutation({
    // `seguir`: al terminar, ¿se vuelve a la vista o se sigue editando?
    mutationFn: async (seguir: boolean) => {
      const payload = aPayloadPedido(borrador!, original!)
      await guardarPedido(doc!.id, borrador!.esperado, payload.cabecera, payload.lineas)
      /*
       * Los contactos van DESPUÉS y por su propia RPC (Fase 40).
       *
       * El principal es una columna del documento y viaja en la cabecera como
       * siempre; los secundarios viven en su tabla. Se mandan los dos juntos
       * para que la base mantenga la invariante —el principal nunca figura
       * además como secundario— sin que la pantalla tenga que acordarse.
       *
       * Va después del guardado y no antes: si el documento no se pudo
       * guardar, no tiene sentido haberle cambiado el equipo.
       */
      await guardarContactosDocumento(
        'pedido',
        doc!.id,
        borrador!.cabecera.contactoId === '' ? null : borrador!.cabecera.contactoId,
        borrador!.cabecera.contactosExtra,
      )
      await guardarVendedoresDocumento(
        'pedido',
        doc!.id,
        borrador!.cabecera.vendedorId === '' ? null : borrador!.cabecera.vendedorId,
        borrador!.cabecera.vendedoresExtra,
      )
      // Si se sigue editando, se relee el documento acá mismo: el borrador que
      // queda tiene que ser el recién guardado, con los ids reales de las líneas
      // nuevas y el testigo de concurrencia al día. En el handler y no en un
      // efecto, para no disparar re-renders en cascada (y el lint que los veda).
      const docFresco =
        seguir && activa ? await obtenerDocumento('pedido', activa.companyId, doc!.id) : null
      return { docFresco }
    },
    onSuccess: ({ docFresco }, seguir) => {
      setUltimoError(null)
      setConflicto(false)
      setGuardado(true)
      void refrescar()
      void queryClient.invalidateQueries({
        queryKey: ['ventas', activa?.companyId, 'pedido', 'trazabilidad', id],
      })
      if (seguir && docFresco) {
        // Se sigue editando: se re-arma el borrador desde el documento fresco.
        abrirEdicion(docFresco)
      } else {
        setBorrador(null)
        setOriginal(null)
      }
    },
    onError: (e: Error) => {
      // El borrador NO se toca: si el guardado falla, lo escrito sigue ahí.
      if (e instanceof FalloDeGuardado && e.esConflicto) setConflicto(true)
      setUltimoError(e.message)
    },
  })

  const transicion = useMutation({
    mutationFn: ({ hasta }: { hasta: string }) => cambiarEstadoPedido(doc!.id, doc!.estado, hasta),
    onSuccess: () => {
      setUltimoError(null)
      void refrescar()
    },
    onError: (e: Error) => setUltimoError(mensajeErrorVentas(e)),
  })

  // Los pendientes se piden sólo con el modal abierto: es una consulta de tres
  // pasos y no hace falta tenerla lista todo el tiempo.
  const paraEntregar = useQuery({
    queryKey: ['ventas', activa?.companyId, 'para-entregar', id],
    queryFn: () => lineasParaEntregar(activa!.companyId, id!),
    enabled: generando && !!activa && !!id,
    staleTime: 0,
  })

  const crearRemito = useMutation({
    mutationFn: ({
      cantidades,
      fecha,
      serie,
    }: {
      cantidades: Map<string, number>
      fecha: string
      serie: string
    }) => crearEntregaDesdePedido(id!, cantidades, fecha, null, serie),
    onSuccess: (remito) => {
      setGenerando(false)
      setErrorRemito(null)
      void refrescar()
      void navegar(`/ventas/entregas/${remito.id}`)
    },
    onError: (e: Error) => setErrorRemito(mensajeErrorVentas(e)),
  })

  // Mientras se edita, las acciones del documento no se ofrecen: duplicar o
  // cancelar con un borrador a medias es perderlo.
  /* El formato de la hoja. Vive en la barra de acciones, como en el alta:
     arriba de la hoja era un renglón que le sacaba alto al documento
     (Fase 81). Quedó solo: la foto del producto dejó de ser una opción y el
     renglón impreso la lleva siempre (Fase 83). */
  const { opciones: opcionesDeHoja, controles: controlesDeHoja } = useOpcionesDeHoja()

  const acciones = useAccionesDocumento(borrador !== null ? null : doc)

  // Entrar a editar NO mueve el scroll (Fase 165): se guarda dónde estaba la
  // página y se vuelve a esa posición apenas se dibuja el modo edición.
  const scrollAlEditar = useRef<number | null>(null)

  const abrirEdicion = useCallback((d: DocumentoDetalle) => {
    scrollAlEditar.current = window.scrollY
    const b = crearBorrador(d, ordenarLineas(d.lineas))
    setOriginal(b)
    setBorrador(b)
    setUltimoError(null)
    setConflicto(false)
    setAvisoContacto(false)
    setAvisoTarifa(false)
    setGuardado(false)
  }, [])

  useLayoutEffect(() => {
    if (editando && scrollAlEditar.current !== null) {
      window.scrollTo(0, scrollAlEditar.current)
      scrollAlEditar.current = null
    }
  }, [editando])

  const descartar = useCallback(() => {
    // Ni un pedido de escritura: se suelta el borrador y vuelve lo del servidor.
    setBorrador(null)
    setOriginal(null)
    setUltimoError(null)
    setConflicto(false)
    setConfirmarSalida(false)
  }, [])

  /*
   * El último precio de este cliente, una sola consulta para la pantalla
   * entera: la comparten el editor de líneas y el modal del catálogo.
   *
   * VA ACÁ ARRIBA, antes de los `return` de carga y error, porque es un hook:
   * abajo quedaba después de tres salidas tempranas y React cambiaba el orden
   * de los hooks entre renders. Por eso `doc?.` en vez de `doc.`: todavía
   * puede no haber documento, y el hook sabe no consultar sin cliente.
   */
  const { historicos } = useUltimoPrecio(
    borrador?.cabecera.customerId || doc?.clienteId || null,
    borrador?.cabecera.moneda || doc?.moneda || null,
  )

  if (isPending) {
    return (
      <p className={editor.cargando} role="status">
        <Spinner size={20} /> Cargando pedido…
      </p>
    )
  }
  if (error) return <ErrorState title="No se pudo leer el pedido." description={error.message} />
  if (!doc) {
    return (
      <EmptyState
        headingLevel={1}
        icon="search"
        title="No encontramos este pedido"
        description="Puede que lo hayan borrado, o que no tengas acceso."
      />
    )
  }

  const lineasVisibles = borrador ? comoLineasDocumento(borrador) : lineas
  const docVisible: DocumentoDetalle = borrador
    ? {
        ...doc,
        moneda: borrador.cabecera.moneda,
        // Previsualización con la fórmula del servidor para el subtotal. El
        // impuesto y el total quedan en null: dependen del descuento global y
        // de la percepción, y mostrar una cifra propia sería inventar el total.
        subtotal: lineasVisibles.reduce(
          (s, l) =>
            s +
            (l.tipoLinea === 'chapter'
              ? 0
              : l.cantidad * (l.precioUnitario ?? 0) * (1 - (l.descuentoPct ?? 0) / 100)),
          0,
        ),
        impuesto: null,
        total: null,
      }
    : doc

  const cambiarCampoCabecera = (campo: CampoCabecera, valor: string) =>
    setBorrador((b) => (b ? cambiarCampo(b, campo, valor) : b))

  /**
   * El equipo de contactos: principal y secundarios cambian JUNTOS (Fase 40).
   *
   * Hacer principal a alguien que ya estaba en la lista mueve dos cosas a la
   * vez; mandarlas por separado dejaría al documento, entre una y otra, con
   * dos principales o con ninguno.
   */
  const cambiarContactos = (principal: string, secundarios: string[]) =>
    setBorrador((b) =>
      b
        ? { ...b, cabecera: { ...b.cabecera, contactoId: principal, contactosExtra: secundarios } }
        : b,
    )

  /** Lo mismo para los vendedores (Fase 40): principal y acompañantes, juntos. */
  const cambiarVendedores = (principal: string, acompanan: string[]) =>
    setBorrador((b) =>
      b
        ? { ...b, cabecera: { ...b.cabecera, vendedorId: principal, vendedoresExtra: acompanan } }
        : b,
    )

  const elegirCliente = (customerId: string) =>
    setBorrador((b) => {
      if (!b) return b
      const r = cambiarCliente(b, customerId)
      setAvisoContacto(r.contactoLimpiado)
      return r.borrador
    })

  const elegirMoneda = (moneda: string) =>
    setBorrador((b) => {
      if (!b) return b
      const actual = tarifas.data?.find((t) => t.id === b.cabecera.listaPrecioId)
      const r = cambiarMoneda(b, moneda, actual?.moneda ?? null)
      setAvisoTarifa(r.tarifaLimpiada)
      return r.borrador
    })

  const cambiarLinea = (clave: string, campo: CampoLinea, valor: string | number | null) =>
    setBorrador((b) => {
      if (!b) return b
      let siguiente = cambiarLineaBorrador(b, clave, CAMPO_BORRADOR[campo], valor)
      if (campo === 'tax_treatment') {
        const tasa = tasaDe(String(valor))
        if (tasa !== null) siguiente = cambiarLineaBorrador(siguiente, clave, 'tasaImpuesto', tasa)
      }
      return siguiente
    })

  const nueva = (over: Partial<Parameters<typeof agregarLinea>[1]> = {}) =>
    setBorrador((b) =>
      b
        ? agregarLinea(b, {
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
          })
        : b,
    )

  const tiposBloqueados: DocTypeVentas[] = [
    ...(stelPedido ? (['sales_order'] as const) : []),
    ...(stelEntrega ? (['delivery'] as const) : []),
  ]
  const idMotivo = 'motivo-emision-pedido'
  const hayBanner = esInterno && tiposBloqueados.length > 0
  const describePorBloqueo = hayBanner ? idMotivo : undefined

  const pestanas = [
    { key: 'lineas' as const, label: 'Líneas', count: lineasVisibles.length },
    ...(hayPestanaMasInfo ? [{ key: 'masinfo' as const, label: 'Más información' }] : []),
    { key: 'entregas' as const, label: 'Entregas' },
    ...(esInterno
      ? [{ key: 'notas' as const, label: 'Notas', count: notas.data?.length || undefined }]
      : []),
    { key: 'adjuntos' as const, label: 'Adjuntos' },
    { key: 'relacionados' as const, label: 'Relacionados' },
    { key: 'trazabilidad' as const, label: 'Trazabilidad' },
  ]

  /**
   * «Enviar por mail», adentro de «Más» (Fase 84).
   *
   * Estaba suelto en la barra y la barra pasaba de ancho: con siete botones y
   * el circuito al costado se iba a un segundo renglón. «Más» es donde va lo
   * que no se hace todos los días, y mandar el documento es de ésas: se hace
   * una vez, cuando está listo.
   *
   * Sólo para quien tiene Emails —admin y empleados—: al resto el botón le
   * abriría un cartel de «sin cuenta de correo».
   */
  const enviarPorMail = puedeUsarEmails(activa?.rol) ? (
    <Button
      variant="secondary"
      icon={<Icon name="mail" size={16} />}
      onClick={() => setEnviandoPorMail(true)}
    >
      Enviar por mail
    </Button>
  ) : null

  /**
   * El circuito de la venta, en la barra de acciones (Fase 29 · E16).
   *
   * Se arma una vez y se pasa a las DOS barras —la de edición y la de
   * lectura—: es el mismo dato en los dos estados.
   *
   * «Generar» abre el MISMO modal de cantidades que el botón de la barra: un
   * remito nunca se crea a ciegas, hay que decir cuánto se entrega de cada
   * línea.
   */
  /* Qué sigue con la venta, dicho en palabras (2026-12-14). */
  const pasoVenta = cadena.data
    ? pasoSiguienteVenta('pedido', doc.estado, cadena.data, {
        estadoEntrega: doc.estadoSecundario,
      })
    : null

  const circuito = cadena.data ? (
    <ConCaminoDeCompras
      camino={
        <CaminoCompras
          tipo="pedido"
          documentoId={doc.id}
          numero={doc.numero}
          puedeComprar={escribe}
        />
      }
    >
      <CadenaDocumento
        cadena={cadena.data}
        actual="pedido"
        generar={{
          entrega: {
            onGenerar: () => {
              setErrorRemito(null)
              setGenerando(true)
            },
            ...(!escribe
              ? { motivo: 'Tu rol no genera notas de entrega' }
              : doc.estado !== 'confirmed'
                ? { motivo: 'El pedido tiene que estar confirmado' }
                : stelEntrega
                  ? { motivo: 'La numeración de notas de entrega la lleva el sistema anterior' }
                  : {}),
          },
          /* La factura nace del pedido (Fase 29 · E7). Sale en `draft` y con
           número interno: el fiscal lo da AFIP por Tango. Que el pedido
           esté confirmado es la misma condición que para el remito — un
           borrador todavía se edita, y facturar un borrador es facturar
           algo que puede cambiar. */
          factura: {
            onGenerar: () => setFacturando(true),
            cargando: facturar.isPending,
            ...(!escribe
              ? { motivo: 'Tu rol no factura' }
              : doc.estado !== 'confirmed'
                ? { motivo: 'El pedido tiene que estar confirmado' }
                : {}),
          },
        }}
      />
    </ConCaminoDeCompras>
  ) : null

  /**
   * «Más información»: pestaña con la hoja cerrada, sección con la hoja
   * abierta (Fase 84).
   *
   * «Cuando está la vista previa, lo de Más información tiene que ir en
   * líneas.» Y es lo correcto: con la hoja al lado la columna del editor mide
   * unos 500 px y una pestaña de seis campos ahí es un viaje de ida y vuelta
   * para ver dos datos. Con la hoja cerrada hay ancho de sobra y la pestaña
   * se gana el lugar, que es como está en el sistema anterior.
   *
   * Es el MISMO bloque en los dos casos: lo que cambia es dónde se monta.
   */
  const bloqueMasInfo = (
    <DocSection title="Más información">
      {editando ? (
        <EditorMasInformacion
          valores={borrador.cabecera}
          tarifas={tarifas.data ?? []}
          avisoTarifa={avisoTarifa}
          onCambiar={cambiarCampoCabecera}
          onCambiarMoneda={elegirMoneda}
          direcciones={direcciones.data ?? []}
          cargandoDirecciones={direcciones.isPending}
        />
      ) : (
        <InformacionDocumento parte="mas" doc={doc} onVerCliente={() => setViendoCliente(true)} />
      )}
    </DocSection>
  )

  return (
    <div className={`${docUi.pagina} ${docUi.paginaAncha} ${docUi.arrancaEnLaBarra}`}>
      {enviandoPorMail && doc ? (
        <Suspense fallback={null}>
          <ModalEnviarPorMail
            doc={docVisible}
            /* La MISMA hoja que se está mirando: las líneas visibles y las
               opciones de la barra. Si en pantalla está sin precios, el PDF
               que recibe el cliente también. */
            lineas={lineasVisibles}
            opciones={opcionesDeHoja}
            onCerrar={() => setEnviandoPorMail(false)}
          />
        </Suspense>
      ) : null}

      {/*
        Acá vivía el encabezado del documento: el «volver», el número, los
        chips de estado y de dónde vino. Se fue entero en la Fase 84.

        «Eso quiero que lo saques, así se sube todo mucho más. El número de
        cotización va a ir en la serie, y pendiente vas a agregar un campo
        más, como en el sistema anterior, que dice Estado.»

        Y es donde van: la referencia y el estado son ahora dos filas de la
        ficha, que es donde el sistema anterior los tiene. La vuelta al
        listado ya estaba repetida en la barra de acciones, que además es la
        que acompaña el scroll. El h1 pasa a la barra, invisible, igual que en
        el alta desde la Fase 28 · E12: la página no se queda sin encabezado
        para quien navega saltando por títulos.
      */}

      <AvisosHistoricos documento={doc} revision={revision.data} />

      {hayBanner ? (
        <AvisoAutoridadStel
          idDetalle={idMotivo}
          // Si la serie de ESTE pedido la numera el ERP, lo que sigue en STEL
          // es el remito que saldría de él, no él.
          {...(stelPedido ? {} : { titulo: TITULO_BANNER_STEL_DERIVADOS })}
          detalle={`${motivoBloqueo(...tiposBloqueados)} Podés consultar, editar y guardar, imprimir y exportar.`}
        />
      ) : null}

      {conflicto ? (
        <Alert
          tone="warning"
          role="alert"
          title="Este pedido cambió mientras lo estabas editando"
          action={
            <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
              Recargar
            </Button>
          }
        >
          <p>
            Alguien más lo guardó, así que para no pisar su trabajo no se guardó nada.{' '}
            <strong>Lo que escribiste sigue en pantalla</strong>: anotá lo que haga falta antes de
            recargar.
          </p>
        </Alert>
      ) : null}

      {ultimoError && !conflicto ? (
        <Alert tone="danger" role="alert" title="No se pudo completar la acción">
          <p>{ultimoError}</p>
        </Alert>
      ) : null}

      {guardado && !editando ? (
        <Alert tone="success" role="status" title="Cambios guardados">
          <p>El pedido y sus líneas se guardaron juntos.</p>
        </Alert>
      ) : null}

      {editando ? (
        // Editando: Guardar, Guardar y editar —graba y sigue acá—, Descartar, y
        // el interruptor de la vista previa (Fase 200, pedido del usuario:
        // ocultarla/mostrarla mientras se edita para ganar ancho en las líneas).
        <ActionBar
          pegajosa
          titulo={doc.numero}
          pasos={circuito}
          primary={
            <Button
              icon={<Icon name="check" size={16} />}
              loading={guardar.isPending && guardar.variables === false}
              disabled={!sucio || faltaGuardar.length > 0 || guardar.isPending}
              onClick={() => guardar.mutate(false)}
            >
              {guardar.isPending && guardar.variables === false ? 'Guardando…' : 'Guardar'}
            </Button>
          }
          secondary={
            <>
              <Button
                variant="secondary"
                loading={guardar.isPending && guardar.variables === true}
                disabled={!sucio || faltaGuardar.length > 0 || guardar.isPending}
                onClick={() => guardar.mutate(true)}
              >
                {guardar.isPending && guardar.variables === true
                  ? 'Guardando…'
                  : 'Guardar y editar'}
              </Button>
              <Button
                variant="secondary"
                disabled={guardar.isPending}
                onClick={() => (sucio ? setConfirmarSalida(true) : descartar())}
              >
                Descartar
              </Button>
              <Button
                variant="secondary"
                icon={<Icon name={verPrevia ? 'eye-off' : 'eye'} size={16} />}
                onClick={() => setPreviaPedida(!verPrevia)}
                aria-expanded={verPrevia}
                aria-label={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
                title={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
              />
            </>
          }
          note={
            <>
              {faltaGuardar.length > 0 ? <p>{faltaGuardar.join(' ')}</p> : null}
              <p>
                {sucio
                  ? 'Hay cambios sin guardar. No se escribe nada hasta que aprietes «Guardar cambios».'
                  : 'Sin cambios todavía. Lo que edites no se escribe hasta que lo guardes.'}
              </p>
            </>
          }
        />
      ) : (
        <ActionBar
          pegajosa
          volver={volver}
          titulo={doc.numero}
          pasos={circuito}
          primary={
            // Entregado del todo: lo que sigue es facturar (o nada, si ya tiene
            // factura). Antes seguía ofreciendo «Generar nota de entrega».
            escribe && doc.estado === 'confirmed' && doc.estadoSecundario === 'delivered' ? (
              cadena.data?.factura ? null : (
                <Button icon={<Icon name="check" size={16} />} onClick={() => setFacturando(true)}>
                  Generar factura
                </Button>
              )
            ) : escribe && doc.estado === 'confirmed' ? (
              <Button
                icon={<Icon name="truck" size={16} />}
                disabled={stelEntrega || autoridad.cargando}
                aria-describedby={stelEntrega ? describePorBloqueo : undefined}
                onClick={() => {
                  setErrorRemito(null)
                  setGenerando(true)
                }}
              >
                Generar nota de entrega
              </Button>
            ) : escribe && doc.estado === 'draft' ? (
              <Button
                icon={<Icon name="check" size={16} />}
                loading={transicion.isPending}
                disabled={stelPedido || autoridad.cargando}
                aria-describedby={stelPedido ? describePorBloqueo : undefined}
                onClick={() => transicion.mutate({ hasta: 'confirmed' })}
              >
                Confirmar pedido
              </Button>
            ) : null
          }
          secondary={
            <>
              {permiso.editable ? (
                <Button
                  variant="secondary"
                  icon={<Icon name="edit" size={16} />}
                  onClick={() => abrirEdicion(doc)}
                >
                  Editar
                </Button>
              ) : null}
              {/* El formato de la hoja, acá y no arriba de la hoja (Fase 81):
                  es la misma barra donde está todo lo que se puede hacer con
                  el documento, y el renglón que ocupaba arriba era alto que le
                  sacaba al documento. */}
              <ControlesDeHoja {...controlesDeHoja} />
              {/* El mismo interruptor de la hoja que en la otra barra. */}
              <Button
                variant="secondary"
                icon={<Icon name={verPrevia ? 'eye-off' : 'eye'} size={16} />}
                onClick={() => setPreviaPedida(!verPrevia)}
                aria-expanded={verPrevia}
                aria-label={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
                title={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
              />
              {acciones.secundarias}
            </>
          }
          more={
            acciones.hayMas || enviarPorMail ? (
              <MoreMenu>
                {enviarPorMail}
                {acciones.mas}
              </MoreMenu>
            ) : null
          }
          note={
            <>
              <NotaPasoSiguienteVenta paso={pasoVenta} />
              {!permiso.editable && permiso.motivo ? (
                <p className={editor.candado}>
                  <Icon name="alert-circle" size={16} /> {permiso.motivo}
                </p>
              ) : null}
              {permiso.editable && permiso.motivo ? <p>{permiso.motivo}</p> : null}
              {acciones.motivo}
              {acciones.error ? (
                <p className={editor.error} role="alert">
                  {acciones.error}
                </p>
              ) : null}
            </>
          }
        />
      )}

      <DocumentTabs
        id={idPestanas}
        items={pestanas}
        /* La pestaña VISIBLE, no la guardada: si la de «Más información» dejó
           de existir, la marcada tiene que ser la que se está mostrando. */
        value={pestanaVisible}
        onChange={setPestana}
        label="Secciones del pedido"
      >
        {pestanaVisible === 'lineas' ? (
          /* Fase 26 · E2: el editor a la izquierda y la HOJA a la derecha,
             igual que en el alta. Antes esta pantalla no tenía hoja y para ver
             cómo salía el documento había que abrir el modal de impresión —
             donde no se puede editar. */
          <div className={verPrevia && pantallaAncha ? editor.conPrevia : undefined}>
            <div className={editor.columnaEditor}>
              <DocSection title="Información del pedido">
                {editando ? (
                  <EditorCabecera
                    valores={borrador.cabecera}
                    formasDePago={formasDePago.data ?? []}
                    cargandoFormasDePago={formasDePago.isPending}
                    onAgregarFormaDePago={agregarFormaDePago}
                    vendedores={vendedores.data ?? []}
                    contactos={contactos.data ?? []}
                    cargandoContactos={contactos.isPending && borrador.cabecera.customerId !== ''}
                    avisoContacto={avisoContacto}
                    onAbrirContactos={() => setContactosAbiertos(true)}
                    onCambiar={cambiarCampoCabecera}
                    onCambiarVendedores={cambiarVendedores}
                    onCambiarContactos={cambiarContactos}
                    onCambiarCliente={elegirCliente}
                  />
                ) : (
                  <InformacionDocumento doc={doc} onVerCliente={() => setViendoCliente(true)} />
                )}
              </DocSection>

              {/* Con la hoja al lado, acá: es el mismo bloque que la pestaña. */}
              {hayPestanaMasInfo ? null : bloqueMasInfo}

              <DocSection
                title="Líneas"
                actions={
                  <>
                    {editando ? (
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
                          onClick={() => nueva()}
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
                    ) : null}
                  </>
                }
              >
                {editando ? (
                  <>
                    <EditorLineas
                      lineas={lineasVisibles}
                      moneda={borrador.cabecera.moneda}
                      editable
                      documento="del pedido"
                      historicos={historicos}
                      onCambiar={cambiarLinea}
                      onEliminar={(clave) => setBorrador((b) => (b ? quitarLinea(b, clave) : b))}
                      onMover={(clave, d) => setBorrador((b) => (b ? moverLinea(b, clave, d) : b))}
                      onReordenar={(clave, destino) =>
                        setBorrador((b) => (b ? reordenarLinea(b, clave, destino) : b))
                      }
                      listaPrecioId={borrador.cabecera.listaPrecioId || null}
                      onElegirProducto={(clave, p, precio) =>
                        setBorrador((b) =>
                          b
                            ? asignarProductoALinea(b, clave, {
                                productId: p.id,
                                sku: p.sku,
                                nombre: p.nombre,
                                precioUnitario: precio.precio,
                              })
                            : b,
                        )
                      }
                    />
                  </>
                ) : (
                  <TablaLineas lineas={lineasVisibles} moneda={doc.moneda} tipo="pedido" />
                )}

                {/* Editando, sólo el Total y sin nota: el pie queda chico
                    (Fase 165). En lectura, el desglose completo. */}
                <TotalesDocumento doc={docVisible} lineas={lineasVisibles} soloTotal={editando} />
              </DocSection>
            </div>

            {verPrevia ? (
              <div className={editor.columnaPrevia}>
                <VistaPreviaDocumento
                  opciones={opcionesDeHoja}
                  doc={docVisible}
                  lineas={lineasVisibles}
                  ajustarAlAncho={pantallaAncha}
                  aclaracion={
                    editando
                      ? 'Mientras editás, el total es una previsualización: el definitivo lo calcula el servidor al guardar.'
                      : null
                  }
                  /* La hoja edita EL MISMO borrador que el panel de la izquierda,
                   y sólo cuando el documento se puede editar: si no, es el
                   documento y no un editor. */
                  edicion={
                    editando
                      ? {
                          // El título también desde la hoja (Fase 29 · E17):
                          // es obligatorio y es donde se ve el hueco.
                          onTitulo: (valor) =>
                            setBorrador((b) => (b ? cambiarCampo(b, 'titulo', valor) : b)),
                          onTextoCapitulo: (id, texto) => cambiarLinea(id, 'name_snapshot', texto),
                          onCantidad: (id, valor) => cambiarLinea(id, 'quantity', valor),
                          onPrecio: (id, valor) => cambiarLinea(id, 'unit_price', valor),
                          onDescuento: (id, valor) => cambiarLinea(id, 'discount_pct', valor),
                          onNombre: (id, valor) => cambiarLinea(id, 'name_snapshot', valor),
                          // En una línea libre, el nombre busca en el catálogo (Fase 232).
                          buscadorNombre: (id, nombre) =>
                            borrador.lineas.find((x) => x.clave === id)?.productId === null ? (
                              <BuscadorNombreHoja
                                valor={nombre}
                                listaPrecioId={borrador.cabecera.listaPrecioId || null}
                                moneda={borrador.cabecera.moneda || null}
                                historicos={historicos}
                                onTexto={(t) => cambiarLinea(id, 'name_snapshot', t)}
                                onElegir={(p, precio) =>
                                  setBorrador((x) =>
                                    x
                                      ? asignarProductoALinea(x, id, {
                                          productId: p.id,
                                          sku: p.sku,
                                          nombre: p.nombre,
                                          precioUnitario: precio.precio,
                                        })
                                      : x,
                                  )
                                }
                              />
                            ) : null,
                          onDescripcion: (id, valor) =>
                            cambiarLinea(id, 'description_snapshot', valor),
                          onReferencia: (id, valor) => cambiarLinea(id, 'sku_snapshot', valor),
                          onEliminar: (id) => setBorrador((b) => (b ? quitarLinea(b, id) : b)),
                          onAgregar: () => setCatalogoAbierto(true),
                        }
                      : null
                  }
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {pestanaVisible === 'entregas' ? (
          <>
            <DocSection title="Entregas">
              <PanelPendientes
                lineas={lineasVisibles}
                resultado={pendientes.data}
                cargando={pendientes.isPending}
              />
            </DocSection>
            {esInterno ? (
              <DocSection title="Stock">
                <PanelStock
                  lineas={lineasVisibles}
                  disponibilidad={stock.data}
                  cargando={stock.isPending && productIds.length > 0}
                  esInterno={esInterno}
                />
              </DocSection>
            ) : null}
          </>
        ) : null}

        {/*
          «Más información», la otra mitad de la cabecera (Fase 84).

          La tarjeta de arriba muestra lo que identifica al documento y es
          igual mirándolo que editándolo; el resto —contactos, moneda, tipo de
          cambio, domicilio de entrega, observaciones— vive acá, y acá también
          se edita. Es la forma del sistema anterior, y resuelve lo que se
          pidió: que «Editar» no agregue un montón de filas nuevas arriba.

          Se edita con el MISMO borrador y se guarda con el mismo botón de la
          barra: esto no es un formulario aparte.
        */}

        {pestanaVisible === 'masinfo' ? (
          <div className={editor.columnaEditor}>{bloqueMasInfo}</div>
        ) : null}

        {pestanaVisible === 'notas' ? (
          <DocSection title="Notas internas">
            <PanelNotas key={doc.id} tipo="pedido" documentoId={doc.id} />
          </DocSection>
        ) : null}

        {pestanaVisible === 'adjuntos' ? (
          <DocSection title="Adjuntos">
            <PanelAdjuntos tipo="pedido" documentoId={doc.id} />
          </DocSection>
        ) : null}

        {pestanaVisible === 'relacionados' ? (
          <DocSection title="Compras">
            {/* Compras en la trazabilidad del circuito (Fase 237): qué se le
                pidió a proveedores para este pedido y cuándo llega. Incluye lo
                comprado desde la cotización de origen. */}
            <PanelAbastecimiento
              tipo="pedido"
              documentoId={doc.id}
              numero={doc.numero}
              puedeComprar={escribe}
            />
          </DocSection>
        ) : null}

        {pestanaVisible === 'relacionados' ? (
          <DocSection title="Relacionados">
            <PanelRelacionados
              relacionados={relacionados.data}
              cargando={relacionados.isPending}
              idActual={doc.id}
              tipoActual="pedido"
            />
          </DocSection>
        ) : null}

        {pestanaVisible === 'trazabilidad' ? (
          <DocSection title="Trazabilidad">
            <PanelTrazabilidad tipo="pedido" documentoId={doc.id} />
          </DocSection>
        ) : null}
      </DocumentTabs>

      {facturando ? (
        <ModalFacturar
          pedidoId={doc.id}
          pedidoNumero={doc.numero}
          clienteId={doc.clienteId}
          clienteNombre={doc.clienteNombre}
          total={doc.total}
          moneda={doc.moneda}
          formaPago={doc.formaPago}
          entregado={doc.estadoSecundario === 'delivered' || doc.estadoSecundario === 'partially_delivered'}
          onCerrar={() => setFacturando(false)}
        />
      ) : null}

      {generando ? (
        <ModalEntregaParcial
          lineas={paraEntregar.data ?? []}
          cargando={paraEntregar.isPending}
          guardando={crearRemito.isPending}
          error={errorRemito}
          onCerrar={() => setGenerando(false)}
          series={seriesRemito.data ?? []}
          onConfirmar={(cantidades, fecha, serie) =>
            crearRemito.mutate({ cantidades, fecha, serie })
          }
        />
      ) : null}

      {/* Fase 28 · E1: el catálogo entero, con sus categorías, para elegir
          sin salir del documento. Agrega con el MISMO `nueva()` que el
          buscador de la izquierda: una sola forma de sumar una línea. */}
      {contactosAbiertos && borrador?.cabecera.customerId ? (
        <ModalContactos
          clienteId={borrador.cabecera.customerId}
          clienteNombre={doc.clienteNombre || 'el cliente'}
          onCerrar={() => setContactosAbiertos(false)}
        />
      ) : null}

      {catalogoAbierto ? (
        <ModalCatalogoProductos
          listaPrecioId={borrador?.cabecera.listaPrecioId || doc.listaPrecioId}
          moneda={borrador?.cabecera.moneda || doc.moneda}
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

      <ConfirmDialog
        open={confirmarSalida}
        tone="danger"
        title="Hay cambios sin guardar"
        description="Si descartás, se pierde lo que editaste y el pedido vuelve a como estaba."
        confirmLabel="Descartar cambios"
        cancelLabel="Seguir editando"
        onCancel={() => setConfirmarSalida(false)}
        onConfirm={descartar}
      />

      {acciones.capas}

      {/* Fase 19 · E4: la MISMA ficha rápida que abre el listado de Clientes
          y la cotización. Mirar con quién se está tratando no puede costar
          perder el pedido de vista. */}
      {viendoCliente && doc.clienteId ? (
        <PanelLateralCliente clienteId={doc.clienteId} onCerrar={() => setViendoCliente(false)} />
      ) : null}
    </div>
  )
}
