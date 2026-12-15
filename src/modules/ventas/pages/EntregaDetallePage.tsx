import { Suspense, lazy, useCallback, useId, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { Spinner } from '@/components/ui/Spinner'
import { Icon } from '@/components/icons/Icon'
import { Alert } from '@/components/feedback/Alert'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { ActionBar } from '@/components/document/ActionBar'
import { MoreMenu } from '@/components/document/MoreMenu'
import { DocSection, Totals } from '@/components/document/DocSection'
import { DocumentTabs } from '@/components/document/DocumentTabs'
import { useTabDeUrl } from '@/components/document/useTabDeUrl'
import docUi from '@/components/document/Document.module.css'
import { Field } from '@/components/forms/Field'
import { Input, Select, Textarea } from '@/components/forms/controls'
import { ConfirmDialog } from '@/components/modals/ConfirmDialog'
import { DialogoCambiosSinGuardar } from '@/components/modals/DialogoCambiosSinGuardar'
import { useSalidaConCambios } from '@/hooks/useSalidaConCambios'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { useAccionesDocumento } from '../components/AccionesDocumento'
import { AvisoAutoridadStel } from '../components/AvisoAutoridadStel'
import { AvisosHistoricos } from '../components/AvisosHistoricos'
import { CadenaDocumento } from '../components/CadenaDocumento'
import { NotaPasoSiguienteVenta } from '../components/NotaPasoSiguiente'
import { pasoSiguienteVenta } from '../lib/pasoSiguiente'
import { InformacionDocumento } from '../components/InformacionDocumento'
import { PanelAdjuntos } from '../components/PanelAdjuntos'
import { PanelLateralCliente } from '@/modules/clientes/components/PanelLateralCliente'
import { PanelRelacionados } from '../components/PanelRelacionados'
import { PanelTrazabilidad } from '../components/PanelTrazabilidad'
import { PanelAvanceRemito } from '../components/PanelAvanceRemito'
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
import { TablaLineas } from '../components/TablaLineas'
import {
  useAvanceDeRemito,
  useContactos,
  useDocumento,
  useCadenaDocumento,
  useRelacionados,
  useRevision,
} from '../hooks/useDocumentos'
import { useAutoridadNumeracion } from '../hooks/useAutoridadNumeracion'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useVolverAlListado } from '../hooks/useVolverAlListado'
import { mensajeErrorVentas, motivoBloqueo } from '../lib/autoridad'
import {
  aPayloadRemito,
  agregarLineaRemito,
  cambiarCampoRemito,
  cambiarLineaRemito,
  crearBorradorRemito,
  faltaParaGuardarRemito,
  hayCambiosRemito,
  quitarLineaRemito,
  topeDeLinea,
  type BorradorRemito,
  type CampoRemito,
} from '../lib/borradorRemito'
import { formatearCantidad, formatearImporte } from '../lib/formato'
import { escribeVentas } from '../lib/permisos'
import { FalloDeGuardado } from '../services/cotizaciones'
import {
  confirmarEntrega,
  marcarEntregaRecibida,
  editabilidadEntrega,
  guardarRemito,
  lineasParaEntregar,
} from '../services/entregas'
import { obtenerDocumento } from '../services/documentos'
import { ModalFacturar } from '../components/ModalFacturar'
import { guardarContactosDocumento } from '../services/contactosDocumento'
import lineasUi from '../components/EditorLineas.module.css'
import editor from './EditorCotizacion.module.css'
import cabecera from '../components/CabeceraCotizacion.module.css'

/*
 * Fase 27 · E5: «Información» dejó de ser pestaña. Los datos del remito
 * están siempre a la vista, arriba de las líneas, igual que en el alta.
 */
type Pestana = 'lineas' | 'masinfo' | 'adjuntos' | 'relacionados' | 'trazabilidad'
const PESTANAS: Pestana[] = ['lineas', 'masinfo', 'adjuntos', 'relacionados', 'trazabilidad']

export function EntregaDetallePage() {
  const { id } = useParams<{ id: string }>()
  // Al ir de un remito a otro el componente se remonta: el borrador de uno no
  // puede aparecer en el otro.
  return <Detalle key={id ?? ''} />
}

/**
 * Detalle del remito (Fase 15 · E5).
 *
 * El mismo shell documental que la cotización y el pedido, con lo propio del
 * remito:
 *
 * · en **borrador** se edita —fecha, transporte, texto y cantidades— por
 *   borrador local y un solo «Guardar cambios», que es `guardar_remito`;
 * · **despachar** es lo único que mueve stock, y lo hace el servidor en una
 *   transacción idempotente: apretar dos veces no descuenta dos veces;
 * · despachado ya no se edita, no se cancela y no se borra. No es una regla de
 *   la pantalla: la impone la base, porque borrar el movimiento no devuelve
 *   las unidades.
 */
function Detalle() {
  const { id } = useParams<{ id: string }>()
  const { activa } = useEmpresa()
  const queryClient = useQueryClient()
  const { data: doc, isPending, error } = useDocumento('entrega', id)
  const relacionados = useRelacionados('entrega', id)
  const cadena = useCadenaDocumento('entrega', id)
  const [facturando, setFacturando] = useState(false)
  // Los motivos de revisión, clasificados por el servidor (Fase 19 · E4).
  const revision = useRevision('entrega', id)
  // El avance del pedido visto desde este remito (Fase 19 · E5).
  const avance = useAvanceDeRemito(id, doc?.origen?.tipo === 'pedido' ? doc.origen.id : null)

  const [borrador, setBorrador] = useState<BorradorRemito | null>(null)
  const [original, setOriginal] = useState<BorradorRemito | null>(null)
  const [ultimoError, setUltimoError] = useState<string | null>(null)
  const [conflicto, setConflicto] = useState(false)
  const [enviandoPorMail, setEnviandoPorMail] = useState(false)
  const [resultado, setResultado] = useState<string | null>(null)
  const [confirmarSalida, setConfirmarSalida] = useState(false)
  /** La ficha rápida del cliente, sin salir del documento (Fase 19 · E4). */
  const [viendoCliente, setViendoCliente] = useState(false)
  const [aAgregar, setAAgregar] = useState('')

  /**
   * Si se ve la hoja al lado (Fase 26 · E2).
   *
   * `null` = nadie lo eligió todavía, y entonces manda la pantalla: con
   * 1280 px o más la hoja entra al lado del editor y se muestra, como en el
   * alta de una cotización. Una vez que se toca el botón, gana lo que pidió
   * la persona.
   *
   * Va acá arriba y no al lado de `lineasParaHoja`: abajo de los `return`
   * tempranos serían hooks condicionales.
   */
  const pantallaAncha = useMediaQuery('(min-width: 1280px)')
  const [previaPedida, setPreviaPedida] = useState<boolean | null>(null)
  const verPrevia = previaPedida ?? pantallaAncha
  const [pestana, setPestana] = useTabDeUrl<Pestana>(PESTANAS, 'lineas')
  /*
   * «Más información» es pestaña sólo con la hoja cerrada (Fase 84).
   *
   * Con la hoja al lado la columna mide unos 500 px, y mandar cuatro campos a
   * una pestaña ahí es un viaje de ida y vuelta para ver dos datos: va
   * adentro de «Líneas», debajo de la tarjeta. Con la hoja cerrada hay ancho
   * de sobra y se gana su pestaña, como en el sistema anterior.
   *
   * Si alguien la tenía abierta y muestra la hoja, la pestaña deja de
   * existir: se vuelve a «Líneas» en vez de quedar mirando una que ya no está.
   */
  const hayPestanaMasInfo = !verPrevia
  const pestanaVisible = pestana === 'masinfo' && !hayPestanaMasInfo ? 'lineas' : pestana
  const idPestanas = useId()

  const esInterno = activa?.esInterno ?? false
  const escribe = escribeVentas(activa?.rol)
  const autoridad = useAutoridadNumeracion()
  // El listado como estaba, si se llegó desde él (Fase 19 · E2).
  const volver = useVolverAlListado('entrega', 'Notas de entrega')
  const stelEntrega = autoridad.stel('delivery')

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

  /* Qué sigue con la venta, dicho en palabras (2026-12-14). */
  const pasoVenta =
    cadena.data && doc
      ? pasoSiguienteVenta('entrega', doc.estado, cadena.data)
      : null

  /**
   * El circuito de la venta, para la barra de acciones (Fase 29 · E16).
   *
   * Acá sin «Generar» en los circulitos: facturar está en la barra
   * («Facturar el pedido»), una vez despachado.
   */
  const circuito = cadena.data ? <CadenaDocumento cadena={cadena.data} actual="entrega" /> : null

  const editando = borrador !== null
  const sucio = borrador !== null && original !== null && hayCambiosRemito(borrador, original)
  const salida = useSalidaConCambios(sucio)
  const contactos = useContactos(editando ? (doc?.clienteId ?? null) : null)

  // Lo pendiente del pedido, para no ofrecer más de lo que queda. Es la misma
  // cuenta que hace la base al guardar; acá sólo evita el ida y vuelta.
  const pendientes = useQuery({
    queryKey: ['ventas', activa?.companyId, 'para-entregar', doc?.origen?.id],
    queryFn: () => lineasParaEntregar(activa!.companyId, doc!.origen!.id),
    enabled: !!activa && !!doc?.origen && esInterno,
    staleTime: 0,
  })

  /**
   * Por línea del pedido: lo pedido, lo entregado por OTROS remitos y lo que
   * toma éste. `lineasParaEntregar` suma todas las entregas no canceladas,
   * incluida ésta, así que hay que descontarla para no competir con uno mismo.
   */
  const porLineaDePedido = useMemo(() => {
    const enEste = new Map<string, number>()
    for (const l of doc?.lineas ?? []) {
      if (l.ordenLineaId) enEste.set(l.ordenLineaId, (enEste.get(l.ordenLineaId) ?? 0) + l.cantidad)
    }
    const m = new Map<
      string,
      { pedida: number; otros: number; pendiente: number; enEsteRemito: number }
    >()
    for (const p of pendientes.data ?? []) {
      const propio = enEste.get(p.orderLineId) ?? 0
      m.set(p.orderLineId, {
        pedida: p.pedida,
        otros: p.entregada - propio,
        pendiente: Math.max(0, p.pedida - (p.entregada - propio) - propio),
        enEsteRemito: propio,
      })
    }
    return m
  }, [pendientes.data, doc?.lineas])

  const topes = useMemo(() => {
    const m = new Map<string, { pendiente: number; enEsteRemito: number }>()
    for (const [k, v] of porLineaDePedido)
      m.set(k, { pendiente: v.pendiente, enEsteRemito: v.enEsteRemito })
    return m
  }, [porLineaDePedido])

  const refrescar = () => queryClient.invalidateQueries({ queryKey: ['ventas', activa?.companyId] })

  /** El ÚNICO camino de escritura del editor. */
  const guardar = useMutation({
    // `seguir`: al terminar, ¿se vuelve a la vista o se sigue editando?
    mutationFn: async (seguir: boolean) => {
      const payload = aPayloadRemito(borrador!, original!)
      const r = await guardarRemito(doc!.id, borrador!.esperado, payload.cabecera, payload.lineas)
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
        'entrega',
        doc!.id,
        borrador!.cabecera.contactoId === '' ? null : borrador!.cabecera.contactoId,
        borrador!.cabecera.contactosExtra,
      )
      // Si se sigue editando, se relee el remito acá mismo: el borrador que
      // queda tiene que ser el recién guardado, con los ids reales de las líneas
      // y el testigo de concurrencia al día. En el handler y no en un efecto,
      // para no disparar re-renders en cascada (y el lint que los veda).
      const docFresco = seguir && activa ? await obtenerDocumento('entrega', activa.companyId, doc!.id) : null
      return { r, docFresco }
    },
    onSuccess: ({ r, docFresco }, seguir) => {
      setUltimoError(null)
      setConflicto(false)
      setResultado(`Cambios guardados. ${r.lineasTocadas} línea(s) tocada(s).`)
      void refrescar()
      void queryClient.invalidateQueries({
        queryKey: ['ventas', activa?.companyId, 'entrega', 'trazabilidad', id],
      })
      if (seguir && docFresco) {
        // Se sigue editando: se re-arma el borrador desde el remito fresco. Va
        // inline y no por `abrirEdicion`, que se define más abajo (después de
        // los returns de carga).
        const b = crearBorradorRemito(docFresco, docFresco.lineas, {
          transporte: docFresco.transporte ?? null,
          seguimiento: docFresco.seguimiento ?? null,
        })
        setOriginal(b)
        setBorrador(b)
      } else {
        setBorrador(null)
        setOriginal(null)
      }
    },
    onError: (e: Error) => {
      // El borrador NO se toca: si el guardado falla, lo escrito sigue ahí.
      if (e instanceof FalloDeGuardado && e.esConflicto) setConflicto(true)
      setResultado(null)
      setUltimoError(mensajeErrorVentas(e))
    },
  })

  // El remito firmado: el cliente lo recibió.
  const [marcandoEntregado, setMarcandoEntregado] = useState(false)
  const [fechaEntrega, setFechaEntrega] = useState('')
  const [recibio, setRecibio] = useState('')
  const entregado = useMutation({
    mutationFn: () => marcarEntregaRecibida(id!, fechaEntrega || null, recibio),
    onSuccess: () => {
      setMarcandoEntregado(false)
      setUltimoError(null)
      setResultado('Marcado como entregado al cliente.')
      void refrescar()
    },
  })

  const confirmar = useMutation({
    mutationFn: () => confirmarEntrega(id!),
    onSuccess: (r) => {
      setUltimoError(null)
      setResultado(
        r.yaConfirmada
          ? 'La nota de entrega ya estaba despachada: no se repitió ningún movimiento de stock.'
          : `Despachado. ${r.movimientos} movimiento(s) de stock` +
              (r.reservasLiberadas > 0 ? `, ${r.reservasLiberadas} reserva(s) liberada(s)` : '') +
              '.',
      )
      void refrescar()
    },
    onError: (e: Error) => {
      setResultado(null)
      setUltimoError(mensajeErrorVentas(e))
    },
  })

  /* El formato de la hoja. Vive en la barra de acciones, como en el alta:
     arriba de la hoja era un renglón que le sacaba alto al documento
     (Fase 81). Quedó solo: la foto del producto dejó de ser una opción y el
     renglón impreso la lleva siempre (Fase 83). */
  const { opciones: opcionesDeHoja, controles: controlesDeHoja } = useOpcionesDeHoja()

  const acciones = useAccionesDocumento(editando ? null : doc)

  const descartar = useCallback(() => {
    // Ni un pedido de escritura: se suelta el borrador y vuelve lo del servidor.
    setBorrador(null)
    setOriginal(null)
    setUltimoError(null)
    setConflicto(false)
    setConfirmarSalida(false)
  }, [])

  if (isPending) {
    return (
      <p className={editor.cargando} role="status">
        <Spinner size={20} /> Cargando nota de entrega…
      </p>
    )
  }
  if (error)
    return <ErrorState title="No se pudo leer la nota de entrega." description={error.message} />
  if (!doc) {
    return (
      <EmptyState
        headingLevel={1}
        icon="search"
        title="No se encontró la nota de entrega"
        description="Puede que no exista o que no tengas acceso."
      />
    )
  }

  const permiso = editabilidadEntrega(doc.estado, escribe, doc.esHistorico)

  const abrirEdicion = () => {
    const b = crearBorradorRemito(doc, doc.lineas, {
      transporte: doc.transporte ?? null,
      seguimiento: doc.seguimiento ?? null,
    })
    setOriginal(b)
    setBorrador(b)
    setUltimoError(null)
    setConflicto(false)
    setResultado(null)
  }

  const cambiarCabecera = (campo: CampoRemito, valor: string) =>
    setBorrador((b) => (b ? cambiarCampoRemito(b, campo, valor) : b))

  const falta = borrador ? faltaParaGuardarRemito(borrador) : []

  // Las líneas del pedido que todavía se pueden sumar a este remito.
  const agregables = [...porLineaDePedido.entries()]
    .filter(([ol, v]) => v.pendiente > 0 && !borrador?.lineas.some((l) => l.orderLineId === ol))
    .map(([ol, v]) => {
      const dato = (pendientes.data ?? []).find((p) => p.orderLineId === ol)
      return {
        orderLineId: ol,
        sku: dato?.sku ?? null,
        nombre: dato?.nombre ?? null,
        pendiente: v.pendiente,
      }
    })

  const lineasVisibles = borrador
    ? borrador.lineas.map((l, i) => ({
        id: l.clave,
        numeroLinea: i + 1,
        tipoLinea: 'item' as const,
        productId: null,
        sku: l.sku,
        nombre: l.nombre,
        descripcion: l.descripcion || null,
        cantidad: Number(l.cantidad.replace(',', '.')) || 0,
        precioUnitario: null,
        descuentoPct: null,
        tratamientoImpuesto: null,
        tasaImpuesto: null,
        ordenLineaId: l.orderLineId,
      }))
    : doc.lineas

  /**
   * Las líneas como van en la hoja.
   *
   * El borrador del remito no lleva precio —el editor lo aclara: el precio
   * viene del pedido y no se edita acá—, así que pasárselo tal cual dejaría
   * la hoja sin importes mientras se edita. Se recupera el precio de la
   * línea guardada que corresponde a la misma línea de pedido. Una línea
   * recién agregada desde el pedido todavía no tiene guardada, y va sin
   * importe: la hoja muestra un guión, que es la verdad.
   */
  const lineasParaHoja = borrador
    ? lineasVisibles.map((l) => {
        const guardada =
          l.ordenLineaId === null
            ? undefined
            : doc.lineas.find((o) => o.ordenLineaId === l.ordenLineaId)
        return guardada
          ? {
              ...l,
              precioUnitario: guardada.precioUnitario,
              descuentoPct: guardada.descuentoPct,
              tratamientoImpuesto: guardada.tratamientoImpuesto,
              tasaImpuesto: guardada.tasaImpuesto,
            }
          : l
      })
    : lineasVisibles

  const pestanas = [
    { key: 'lineas' as const, label: 'Líneas', count: lineasVisibles.length },
    ...(hayPestanaMasInfo ? [{ key: 'masinfo' as const, label: 'Más información' }] : []),
    { key: 'adjuntos' as const, label: 'Adjuntos' },
    { key: 'relacionados' as const, label: 'Relacionados' },
    { key: 'trazabilidad' as const, label: 'Trazabilidad' },
  ]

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
        <div className={`${cabecera.bloques} ${cabecera.denso}`}>
          <fieldset className={cabecera.grupo}>
            <legend className="sr-only">Más información</legend>
            <div className={cabecera.grilla}>
              <Field label="Contacto" optional>
                <Select
                  value={borrador.cabecera.contactoId}
                  disabled={contactos.isPending}
                  onChange={(e) => cambiarCabecera('contactoId', e.target.value)}
                >
                  <option value="">Sin contacto</option>
                  {(contactos.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.rol ? `${c.nombre} · ${c.rol}` : c.nombre}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Transporte" optional>
                <Input
                  value={borrador.cabecera.transporte}
                  onChange={(e) => cambiarCabecera('transporte', e.target.value)}
                />
              </Field>
              <Field label="Seguimiento" optional>
                <Input
                  value={borrador.cabecera.seguimiento}
                  onChange={(e) => cambiarCabecera('seguimiento', e.target.value)}
                />
              </Field>
              <Field label="Observaciones" optional>
                <Textarea
                  rows={3}
                  value={borrador.cabecera.notas}
                  onChange={(e) => cambiarCabecera('notas', e.target.value)}
                />
              </Field>
            </div>
          </fieldset>
        </div>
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
            doc={doc}
            /* La MISMA hoja que se está mirando: las líneas visibles y las
               opciones de la barra. Si en pantalla está sin precios, el PDF
               que recibe el cliente también. */
            lineas={lineasParaHoja}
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

      {esInterno && stelEntrega ? (
        <AvisoAutoridadStel
          idDetalle="motivo-despachar"
          detalle="Podés consultar, editar el borrador, imprimir y exportar. Confirmar y despachar desde el ERP está bloqueado hasta completar la migración: no se mueve stock."
        />
      ) : null}

      {conflicto ? (
        <Alert
          tone="warning"
          role="alert"
          title="Esta nota de entrega cambió mientras la estabas editando"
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

      {resultado && !editando ? (
        <Alert tone="success" role="status">
          <p>{resultado}</p>
        </Alert>
      ) : null}

      {editando ? (
        // Editando, la barra tiene TRES botones y nada más (Fase 159): Guardar,
        // Guardar y editar —graba y sigue acá— y Descartar. Sin la flecha de
        // volver, sin el formato de la hoja y sin el interruptor de la vista
        // previa: «sólo esos tres».
        <ActionBar
          pegajosa
          titulo={doc.numero}
          pasos={circuito}
          primary={
            <Button
              icon={<Icon name="check" size={16} />}
              loading={guardar.isPending && guardar.variables === false}
              disabled={!sucio || falta.length > 0 || guardar.isPending}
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
                disabled={!sucio || falta.length > 0 || guardar.isPending}
                onClick={() => guardar.mutate(true)}
              >
                {guardar.isPending && guardar.variables === true ? 'Guardando…' : 'Guardar y editar'}
              </Button>
              <Button
                variant="secondary"
                disabled={guardar.isPending}
                onClick={() => (sucio ? setConfirmarSalida(true) : descartar())}
              >
                Descartar
              </Button>
            </>
          }
          note={
            <>
              {falta.length > 0 ? <p>{falta.join(' ')}</p> : null}
              <p>
                {sucio
                  ? 'Hay cambios sin guardar. No se escribe nada hasta que aprietes «Guardar cambios».'
                  : 'Sin cambios todavía. Editar una nota de entrega en borrador no mueve stock.'}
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
            // Despachado: lo que sigue es que el cliente lo reciba (remito firmado).
            !permiso.confirmable && escribe && doc.estado === 'shipped' ? (
              <Button
                icon={<Icon name="check" size={16} />}
                onClick={() => {
                  entregado.reset()
                  setFechaEntrega(new Date().toLocaleDateString('sv-SE'))
                  setRecibio('')
                  setMarcandoEntregado(true)
                }}
              >
                Marcar entregada
              </Button>
            ) : // Entregado: lo que sigue es facturar el pedido, desde acá mismo.
            !permiso.confirmable && escribe && doc.estado === 'delivered' && doc.origen?.tipo === 'pedido' && !cadena.data?.factura ? (
              <Button icon={<Icon name="check" size={16} />} onClick={() => setFacturando(true)}>
                Facturar el pedido
              </Button>
            ) : permiso.confirmable ? (
              <Button
                icon={<Icon name="truck" size={16} />}
                loading={confirmar.isPending}
                disabled={stelEntrega || autoridad.cargando}
                aria-describedby={stelEntrega ? 'motivo-despachar' : undefined}
                onClick={() => confirmar.mutate()}
              >
                {confirmar.isPending ? 'Despachando…' : 'Confirmar y despachar'}
              </Button>
            ) : null
          }
          secondary={
            <>
              {permiso.editable ? (
                <Button
                  variant="secondary"
                  icon={<Icon name="edit" size={16} />}
                  onClick={abrirEdicion}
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
              {/* Despachado y sin firmar todavía: se puede facturar igual. */}
              {!permiso.confirmable && escribe && doc.estado === 'shipped' && doc.origen?.tipo === 'pedido' && !cadena.data?.factura ? (
                <Button variant="secondary" onClick={() => setFacturando(true)}>
                  Facturar el pedido
                </Button>
              ) : null}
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
              {permiso.confirmable ? (
                stelEntrega ? (
                  // El motivo lo explica el banner de arriba, que ya lleva el
                  // id al que apunta el botón: repetirlo sería contarlo dos
                  // veces y duplicar el id.
                  esInterno ? null : (
                    <p id="motivo-despachar">{motivoBloqueo('delivery')}</p>
                  )
                ) : (
                  <p>
                    Descuenta el stock de cada línea y libera las reservas del pedido. Se puede
                    apretar una sola vez: el servidor no repite el movimiento.
                  </p>
                )
              ) : null}
              {permiso.motivo ? (
                <p className={editor.candado}>
                  <Icon name="alert-circle" size={16} /> {permiso.motivo}
                </p>
              ) : null}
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
        label="Secciones de la nota de entrega"
      >
        {pestanaVisible === 'lineas' ? (
          /* Fase 26 · E2: el editor a la izquierda y la HOJA a la derecha,
             igual que en el alta de una cotización. La hoja del remito es de
             sólo lectura: ver la nota de `lineasParaHoja`. */
          <div className={verPrevia && pantallaAncha ? editor.conPrevia : undefined}>
            <div className={editor.columnaEditor}>
              <DocSection title="Datos de la entrega">
                {editando ? (
                  /*
                La MISMA forma que la cabecera de la cotización y la del
                pedido (Fase 84): un grupo con su grilla adentro de
                `.bloques .denso`. Con la hoja cerrada eso le da el rótulo a
                la izquierda y las dos o tres columnas; con la hoja al lado,
                la grilla de siempre.

                Antes era un `div` con `editor.formulario`, una clase que NO
                existe en ese módulo: el `className` llegaba `undefined` y los
                seis campos quedaban apilados a lo ancho. Por eso el remito
                era el único que no se parecía a los otros dos.

                El `legend` va oculto a la vista: el título de la sección ya
                dice «Datos de la entrega» y repetirlo sería decirlo dos
                veces, pero un `fieldset` sin `legend` deja al grupo sin
                nombre para quien lo escucha.
              */
                  <div className={`${cabecera.bloques} ${cabecera.denso}`}>
                    <fieldset className={cabecera.grupo}>
                      <legend className="sr-only">Datos de la entrega</legend>
                      <div className={cabecera.grilla}>
                        <Field label="Fecha de la nota de entrega">
                          <Input
                            type="date"
                            value={borrador.cabecera.fecha}
                            onChange={(e) => cambiarCabecera('fecha', e.target.value)}
                          />
                        </Field>
                        <Field label="Título" optional>
                          <Input
                            value={borrador.cabecera.titulo}
                            onChange={(e) => cambiarCabecera('titulo', e.target.value)}
                          />
                        </Field>
                      </div>
                    </fieldset>
                  </div>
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
                    {editando && agregables.length > 0 ? (
                      <>
                        <Select
                          aria-label="Línea del pedido para agregar"
                          value={aAgregar}
                          onChange={(e) => setAAgregar(e.target.value)}
                        >
                          <option value="">Agregar una línea pendiente…</option>
                          {agregables.map((a) => (
                            <option key={a.orderLineId} value={a.orderLineId}>
                              {[a.sku, a.nombre].filter(Boolean).join(' · ')} — pendiente{' '}
                              {formatearCantidad(a.pendiente)}
                            </option>
                          ))}
                        </Select>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<Icon name="plus" size={16} />}
                          disabled={aAgregar === ''}
                          onClick={() => {
                            const a = agregables.find((x) => x.orderLineId === aAgregar)
                            if (!a) return
                            setBorrador((b) =>
                              b
                                ? agregarLineaRemito(b, {
                                    orderLineId: a.orderLineId,
                                    sku: a.sku,
                                    nombre: a.nombre,
                                    cantidad: a.pendiente,
                                  })
                                : b,
                            )
                            setAAgregar('')
                          }}
                        >
                          Agregar
                        </Button>
                      </>
                    ) : null}
                  </>
                }
              >
                {editando ? (
                  <div className={`${lineasUi.scroll} ${lineasUi.remScroll}`}>
                    <table className={`${lineasUi.tabla} ${lineasUi.remito}`}>
                      <caption className="sr-only">Líneas de la nota de entrega, en edición</caption>
                      <thead>
                        <tr>
                          <th scope="col" className={lineasUi.num}>
                            #
                          </th>
                          <th scope="col">Referencia</th>
                          <th scope="col">Producto</th>
                          <th scope="col">Descripción</th>
                          <th scope="col">Cantidad</th>
                          <th scope="col">Pedida</th>
                          <th scope="col">Pendiente después</th>
                          <th scope="col">
                            <span className="sr-only">Quitar</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {borrador.lineas.map((l, i) => {
                          const info = l.orderLineId
                            ? porLineaDePedido.get(l.orderLineId)
                            : undefined
                          const tope = topeDeLinea(l, topes)
                          const cantidad = Number(l.cantidad.replace(',', '.')) || 0
                          return (
                            <tr key={l.clave}>
                              <td className={lineasUi.num}>{i + 1}</td>
                              <td className={lineasUi.remRef} data-label="Ref.">{l.sku ?? '—'}</td>
                              <td className={lineasUi.remNombre}>{l.nombre ?? '—'}</td>
                              <td className={lineasUi.remDesc} data-label="Descripción">
                                <input
                                  className={lineasUi.texto}
                                  value={l.descripcion}
                                  aria-label={`Descripción de ${l.sku ?? 'la línea'}`}
                                  placeholder="Texto de la nota de entrega"
                                  onChange={(e) =>
                                    setBorrador((b) =>
                                      b
                                        ? cambiarLineaRemito(
                                            b,
                                            l.clave,
                                            'descripcion',
                                            e.target.value,
                                          )
                                        : b,
                                    )
                                  }
                                />
                              </td>
                              <td className={`${lineasUi.remCaja} ${lineasUi.remCantidad}`} data-label="Cantidad">
                                <input
                                  type="number"
                                  className={lineasUi.numero}
                                  min="0"
                                  step="any"
                                  {...(tope !== null ? { max: tope } : {})}
                                  value={l.cantidad}
                                  aria-label={`Cantidad de ${l.sku ?? 'la línea'}`}
                                  onChange={(e) =>
                                    setBorrador((b) =>
                                      b
                                        ? cambiarLineaRemito(b, l.clave, 'cantidad', e.target.value)
                                        : b,
                                    )
                                  }
                                />
                              </td>
                              <td className={lineasUi.remCaja} data-label="Pedida">{info ? formatearCantidad(info.pedida) : '—'}</td>
                              <td className={lineasUi.remCaja} data-label="Pendiente después">
                                {info
                                  ? formatearCantidad(
                                      Math.max(0, info.pedida - info.otros - cantidad),
                                    )
                                  : '—'}
                              </td>
                              <td className={lineasUi.remQuitar}>
                                <IconButton
                                  aria-label={`Quitar ${l.sku ?? 'la línea'}`}
                                  icon="trash"
                                  onClick={() =>
                                    setBorrador((b) => (b ? quitarLineaRemito(b, l.clave) : b))
                                  }
                                />
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <TablaLineas lineas={doc.lineas} moneda={doc.moneda} tipo="entrega" />
                )}

                {editando ? (
                  <p className={editor.nota}>
                    El precio, el descuento y el impuesto vienen del pedido y no se editan acá: una
                    nota de entrega dice qué se entrega, no a qué precio se vendió.
                  </p>
                ) : (
                  <Totals
                    rows={[
                      { label: 'Subtotal', value: formatearImporte(doc.subtotal, doc.moneda) },
                      { label: 'Impuestos', value: formatearImporte(doc.impuesto, doc.moneda) },
                      {
                        label: 'Total',
                        value: formatearImporte(doc.total, doc.moneda),
                        strong: true,
                      },
                    ]}
                  />
                )}
              </DocSection>

              {/* Fase 19 · E5: los cuatro números contra el pedido, sin salir del
            remito. Sólo con pedido de origen: uno suelto no tiene contra qué
            compararse. */}
              {!editando && doc.origen?.tipo === 'pedido' ? (
                <DocSection title="Avance del pedido">
                  <PanelAvanceRemito
                    avance={avance.data}
                    cargando={avance.isPending}
                    despachado={doc.estado === 'shipped' || doc.estado === 'delivered'}
                  />
                </DocSection>
              ) : null}
            </div>

            {verPrevia ? (
              <div className={editor.columnaPrevia}>
                <VistaPreviaDocumento
                  opciones={opcionesDeHoja}
                  doc={doc}
                  lineas={lineasParaHoja}
                  ajustarAlAncho={pantallaAncha}
                  aclaracion={
                    editando
                      ? 'La hoja muestra las cantidades que estás editando. El precio y el impuesto vienen del pedido y no se editan acá.'
                      : null
                  }
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {/*
          «Más información», la otra mitad de los datos (Fase 84).

          Lo mismo que en la cotización y el pedido: arriba queda lo que
          identifica al remito —y es igual mirándolo que editándolo— y el
          resto —contacto, transporte, seguimiento, observaciones— vive acá, y
          acá también se edita. Así «Editar» no agrega filas arriba.

          Se edita con el MISMO borrador y se guarda con el mismo botón.
        */}

        {pestanaVisible === 'masinfo' ? (
          <div className={editor.columnaEditor}>{bloqueMasInfo}</div>
        ) : null}

        {pestanaVisible === 'adjuntos' ? (
          <DocSection title="Adjuntos">
            <PanelAdjuntos tipo="entrega" documentoId={doc.id} />
          </DocSection>
        ) : null}

        {pestanaVisible === 'relacionados' ? (
          <DocSection title="Relacionados">
            <PanelRelacionados
              relacionados={relacionados.data}
              cargando={relacionados.isPending}
              idActual={doc.id}
              tipoActual="entrega"
            />
          </DocSection>
        ) : null}

        {pestanaVisible === 'trazabilidad' ? (
          <DocSection title="Trazabilidad">
            <PanelTrazabilidad tipo="entrega" documentoId={doc.id} />
          </DocSection>
        ) : null}
      </DocumentTabs>

      <DialogoCambiosSinGuardar
        open={salida.preguntando}
        onSalir={salida.salir}
        onQuedarse={salida.quedarse}
      />

      <ConfirmDialog
        open={confirmarSalida}
        tone="danger"
        title="Hay cambios sin guardar"
        description="Si descartás, se pierde lo que editaste y la nota de entrega vuelve a como estaba."
        confirmLabel="Descartar cambios"
        cancelLabel="Seguir editando"
        onCancel={() => setConfirmarSalida(false)}
        onConfirm={descartar}
      />

      {acciones.capas}

      <ConfirmDialog
        open={marcandoEntregado}
        title={`¿Marcar entregada la nota de entrega ${doc.numero}?`}
        description="El cliente recibió la mercadería (nota de entrega firmada). No mueve stock: ya salió al despachar."
        confirmLabel="Marcar entregada"
        busy={entregado.isPending}
        onCancel={() => setMarcandoEntregado(false)}
        onConfirm={() => entregado.mutate()}
      >
        <label>
          Fecha de entrega{' '}
          <input type="date" value={fechaEntrega} onChange={(e) => setFechaEntrega(e.target.value)} />
        </label>
        <label>
          Quién recibió (opcional){' '}
          <input value={recibio} onChange={(e) => setRecibio(e.target.value)} placeholder="Nombre y aclaración de la firma" />
        </label>
        {entregado.error ? (
          <Alert tone="danger" role="alert">
            <p>{entregado.error.message}</p>
          </Alert>
        ) : null}
      </ConfirmDialog>

      {facturando && doc.origen?.tipo === 'pedido' ? (
        <ModalFacturar
          pedidoId={doc.origen.id}
          pedidoNumero={doc.origen.numero}
          clienteId={doc.clienteId}
          clienteNombre={doc.clienteNombre}
          total={null}
          moneda={doc.moneda}
          formaPago={doc.formaPago}
          onCerrar={() => setFacturando(false)}
        />
      ) : null}

      {/* Fase 19 · E4: la MISMA ficha rápida que abre el listado de Clientes
          y la cotización. Mirar con quién se está tratando no puede costar
          perder el remito de vista. */}
      {viendoCliente && doc.clienteId ? (
        <PanelLateralCliente clienteId={doc.clienteId} onCerrar={() => setViendoCliente(false)} />
      ) : null}
    </div>
  )
}
