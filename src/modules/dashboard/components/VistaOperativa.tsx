import type { ReactNode } from 'react'
import { Alert } from '@/components/feedback/Alert'
import { LinkButton } from '@/components/ui/LinkButton'
import { useAuth } from '@/features/auth/useAuth'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { useMisMenciones } from '@/features/notas/useNotas'
import { useBandeja, useCuentas } from '@/modules/emails/hooks/useEmails'
import { puedeUsarEmails } from '@/modules/emails/lib/permisos'
import { FILTROS_INICIALES as FILTROS_EMAILS } from '@/modules/emails/types'
import { fechaBandeja } from '@/modules/emails/lib/formato'
import { useActividad } from '@/modules/informes/hooks/useActividad'
import { puedeVerConfiguracion } from '@/modules/configuracion/lib/permisos'
import { useAutoridadNumeracion } from '@/modules/ventas/hooks/useAutoridadNumeracion'
import { useDocumentos } from '@/modules/ventas/hooks/useDocumentos'
import { FILTROS_INICIALES as FILTROS_VENTAS, type DocumentoListado } from '@/modules/ventas/types'
import type { DocTypeVentas } from '@/modules/ventas/lib/autoridad'
import { formatearFecha, formatearImporte } from '@/modules/ventas/lib/formato'
import { rutaDelDocumento } from '../lib/documentos'
import {
  FILAS_POR_PENDIENTE,
  VENTANA_PENDIENTES,
  haceDias,
  mailsRecientes,
  textoAutoridadStel,
} from '../lib/inicio'
import { etiquetaDeTramo } from '../lib/panel'
import { useAtencion, usePendientePorPersona, useUltimosDocumentos } from '../hooks/useDashboard'
import { useFaseDos } from '../hooks/useFaseDos'
import { actividadDelInicio } from '../services/actividadDelInicio'
import { documentosSinAutor, separarMiFila } from '../services/pendientePorPersona'
import { AtencionHoy, type FilaPendiente, type TarjetaAtencion } from './AtencionHoy'
import { MiTrabajo } from './MiTrabajo'
import { PendientePorPersona } from './PendientePorPersona'
import { EvolucionComercial } from './EvolucionComercial'
import { KpiComercial } from './KpiComercial'
import { UltimosDocumentos } from './UltimosDocumentos'
import { RejillaInicio } from './RejillaInicio'
import type { ClaveWidget, Widget } from '../lib/widgets'
import styles from './Panel.module.css'

/**
 * Los correos que esperan una respuesta nuestra (Fase 40).
 *
 * ANTES ESTA TARJETA MENTÍA, y mentía fuerte: decía 1515 sobre 1516 hilos que
 * existían. Pedía `estado: 'pendiente'` sobre la carpeta «Todos», y
 * `workflow_status` sólo existe si alguien lo tocó —lo tocó 6 veces en la
 * vida—, así que el `coalesce(..., 'pendiente')` de la RPC marcaba como
 * pendiente absolutamente todo: lo que mandamos nosotros, los 311 borradores
 * y el correo archivado de hace dos años.
 *
 * Ahora son tres condiciones, y las tres hacen falta: está en RECIBIDOS, el
 * último que habló fue el otro, y nadie lo dio por resuelto. Da 718, y cada
 * uno de esos 718 es un correo que alguien nos mandó y nadie contestó.
 *
 * Los mismos filtros que `destino`: el número de acá y la lista a la que
 * lleva el link son la misma consulta, no dos definiciones parecidas.
 */
const EMAILS_SIN_RESPONDER = {
  ...FILTROS_EMAILS,
  carpeta: 'recibidos' as const,
  soloSinResponder: true,
  // Sólo los de clientes (2026-12): desde que cada mail se vincula solo a su
  // cliente, «sin responder» deja afuera los avisos y las publicidades, que
  // eran la mayoría de los 3.836. Se traen 25 y se corta por fecha en el
  // cliente: ver `mailsRecientes`.
  cliente: 'con' as const,
  porPagina: 25,
}

/**
 * Los pedidos por entregar salen del MISMO listado al que lleva la tarjeta.
 *
 * No del pipeline, y el motivo se midió: el pipeline los clasifica por lo
 * entregado de cada LÍNEA y da 18, mientras el estado de cumplimiento del
 * servidor dice 28. Las líneas migradas tienen huecos, así que el número
 * bueno es el del encabezado. Y como se pide con los mismos filtros que el
 * destino, la tarjeta y la lista no pueden discrepar: es la misma consulta y
 * la misma caché.
 */
const PEDIDOS_PENDIENTES = { ...FILTROS_VENTAS, pendienteDeEntrega: true, porPagina: FILAS_POR_PENDIENTE }

/** Lo mismo con las cotizaciones: el filtro «Para reclamar» del listado. */
const COTIZACIONES_PARA_RECLAMAR = { ...FILTROS_VENTAS, paraReclamar: true, porPagina: FILAS_POR_PENDIENTE }

/** Las que esperan hace más, primero: son las que más urge reclamar. */
const MAS_VIEJAS_PRIMERO = { orden: 'fecha' as const, direccion: 'asc' as const }

function filasDe(docs: readonly DocumentoListado[] | undefined): FilaPendiente[] {
  return (docs ?? []).map((d) => ({
    clave: d.id,
    to: rutaDelDocumento(d),
    principal: `${d.numero} · ${d.clienteNombre}`,
    secundario: d.total === null ? d.titulo : `${formatearImporte(d.total, d.moneda)}${d.titulo ? ` · ${d.titulo}` : ''}`,
    fecha: formatearFecha(d.fecha),
  }))
}
const TIPOS_STEL: readonly DocTypeVentas[] = ['quote', 'sales_order', 'delivery']

/**
 * El Dashboard de admin y employee (Fase 21 · E2).
 *
 * Seis bloques en este orden, y nada más: período · situación del mes ·
 * atención hoy · evolución · últimos documentos · accesos. El orden ES el
 * diseño: en un segundo se lee el cotizado, en tres lo que hay que resolver.
 *
 * Lo comercial sale de `informe_actividad_comercial` y
 * `informe_pipeline_comercial` —las mismas dos RPC y las mismas claves de
 * caché que Informes—, así que la comparación de períodos equivalentes y la
 * serie de doce meses **no costaron ni una consulta nueva**: ya venían ahí.
 *
 * Cada bloque carga, falla y se vacía por su cuenta: que el gráfico no lea no
 * puede dejar en blanco los pendientes del día.
 */
export interface VistaOperativaProps {
  /** Los accesos rápidos, que ahora son un widget más del inicio. */
  accesos: ReactNode
  /** Cómo está acomodado el inicio de esta persona, y los controles. */
  inicio: {
    widgets: readonly Widget[]
    acomodando: boolean
    subir: (c: ClaveWidget) => void
    bajar: (c: ClaveWidget) => void
    agrandar: (c: ClaveWidget) => void
    achicar: (c: ClaveWidget) => void
  }
}

export function VistaOperativa({ accesos, inicio }: VistaOperativaProps) {
  const { activa } = useEmpresa()
  const rol = activa?.rol ?? null

  const actividad = useActividad(null, actividadDelInicio)
  const atencion = useAtencion()
  const menciones = useMisMenciones(useAuth().user?.id).data ?? []
  const autoridad = useAutoridadNumeracion()

  /*
   * PENDIENTES (2026-12): una ventana reciente en vez del histórico entero.
   *
   * Las fechas cambian una vez por día, así que la clave de caché también: no
   * se piden de nuevo en cada render. Van en la primera tanda porque el bloque
   * está arriba de todo.
   */
  const desdeCotizaciones = haceDias(VENTANA_PENDIENTES.cotizaciones)
  const desdePedidos = haceDias(VENTANA_PENDIENTES.pedidos)
  const paraReclamar = useDocumentos('cotizacion', {
    ...COTIZACIONES_PARA_RECLAMAR,
    ...MAS_VIEJAS_PRIMERO,
    desde: desdeCotizaciones,
  })
  const porEntregar = useDocumentos('pedido', { ...PEDIDOS_PENDIENTES, ...MAS_VIEJAS_PRIMERO, desde: desdePedidos })

  // Lo de abajo, en una segunda tanda: ver `useFaseDos`.
  const faseDos = useFaseDos(!actividad.isPending && !atencion.isPending && !paraReclamar.isPending)
  const cuentas = useCuentas(faseDos)
  const bandeja = useBandeja(EMAILS_SIN_RESPONDER, faseDos)
  const porPersona = usePendientePorPersona(faseDos)
  const ultimos = useUltimosDocumentos(8, faseDos)

  const verEmails = puedeUsarEmails(rol) && (cuentas.data?.length ?? 0) > 0
  const tiposStel = autoridad.cargando ? [] : TIPOS_STEL.filter((t) => autoridad.stel(t))
  const mails = bandeja.data ? mailsRecientes(bandeja.data.filas, VENTANA_PENDIENTES.mails) : null

  // El link lleva a la MISMA consulta que da el número: mismo filtro, misma
  // fecha y mismo orden. Si no, la tarjeta dice 18 y la lista muestra otra cosa.
  const ordenEnUrl = 'orden=fecha&dir=asc'

  const tarjetas: TarjetaAtencion[] = [
    // Sólo si hay: alguien del equipo espera una respuesta mía.
    ...(menciones[0]
      ? [
          {
            clave: 'menciones',
            icono: 'edit' as const,
            titulo: menciones.length === 1 ? 'Nota que te menciona' : 'Notas que te mencionan',
            valor: menciones.length,
            detalle: 'Del equipo, en cotizaciones y pedidos. Se van al abrirlas.',
            destino: menciones[0].destino,
            etiquetaDestino: menciones.length === 1 ? 'Abrir la nota' : 'Abrir la más reciente',
            cargando: false,
            error: false,
            onReintentar: () => {},
            filas: menciones.slice(0, FILAS_POR_PENDIENTE).map((m) => ({
              clave: m.notaId,
              to: m.destino,
              principal: `${m.numero} · ${m.autor}`,
              secundario: m.texto,
              fecha: fechaBandeja(m.creada),
            })),
          },
        ]
      : []),
    {
      clave: 'cotizaciones',
      icono: 'cart',
      titulo: 'Cotizaciones para reclamar',
      valor: paraReclamar.data?.total ?? null,
      detalle: `De los últimos ${VENTANA_PENDIENTES.cotizaciones} días, sin respuesta del cliente. Primero las que esperan hace más.`,
      destino: `/ventas/cotizaciones?reclamar=1&desde=${desdeCotizaciones}&${ordenEnUrl}`,
      etiquetaDestino: paraReclamar.data ? `Ver las ${paraReclamar.data.total}` : 'Ver todas',
      cargando: paraReclamar.isPending,
      error: !!paraReclamar.error,
      onReintentar: () => void paraReclamar.refetch(),
      filas: filasDe(paraReclamar.data?.filas),
    },
    {
      clave: 'pedidos',
      icono: 'truck',
      titulo: 'Pedidos por entregar',
      valor: porEntregar.data?.total ?? null,
      detalle: `De los últimos ${VENTANA_PENDIENTES.pedidos} días, todavía sin entregar del todo.`,
      destino: `/ventas/pedidos?pendiente=1&desde=${desdePedidos}&${ordenEnUrl}`,
      etiquetaDestino: porEntregar.data ? `Ver los ${porEntregar.data.total}` : 'Ver todos',
      cargando: porEntregar.isPending,
      error: !!porEntregar.error,
      onReintentar: () => void porEntregar.refetch(),
      filas: filasDe(porEntregar.data?.filas),
    },
    ...(verEmails
      ? [
          {
            clave: 'emails',
            icono: 'mail' as const,
            titulo: 'Mails de clientes sin responder',
            valor: mails?.filas.length ?? null,
            detalle: mails?.hayMas
              ? `Hay ${mails.filas.length} o más de los últimos ${VENTANA_PENDIENTES.mails} días.`
              : `De los últimos ${VENTANA_PENDIENTES.mails} días, de clientes vinculados.`,
            destino: '/emails?sinresponder=1&cliente=con',
            etiquetaDestino: 'Ver la bandeja',
            cargando: bandeja.isPending,
            error: !!bandeja.error,
            onReintentar: () => void bandeja.refetch(),
            filas: (mails?.filas ?? []).slice(0, FILAS_POR_PENDIENTE).map((m) => ({
              clave: m.id,
              to: `/emails/${m.id}`,
              principal: m.clienteNombre ?? m.ultimoRemitente ?? 'Sin remitente',
              secundario: m.asunto,
              fecha: fechaBandeja(m.ultimoMensajeEn),
            })),
          },
        ]
      : []),
    {
      clave: 'revision',
      icono: 'alert-triangle',
      titulo: 'Documentos que requieren atención',
      valor: atencion.data?.total ?? null,
      detalle: atencion.data
        ? atencion.data.conNoVerificable > 0
          ? `${atencion.data.conNoVerificable} tienen algún motivo que no se puede verificar desde el documento.`
          : 'Motivos que todavía se comprueban en el documento de hoy.'
        : null,
      destino: '/informes',
      etiquetaDestino: 'Ver el informe',
      cargando: atencion.isPending,
      error: !!atencion.error,
      onReintentar: () => void atencion.refetch(),
    },
  ]

  /* El mes en curso: lo usa «Lo tuyo» para titular «Hiciste en octubre».
     El renglón del período que lo mostraba arriba de todo se fue en la Fase
     77: cada tarjeta de números ya dice su ventana —«1–16 de octubre»— abajo
     del porcentaje, que es donde se la necesita. */
  const tramo = actividad.data?.actual

  // Mi fila sale del mismo tablero que las demás: la marca el servidor.
  const { mio, resto } = separarMiFila(porPersona.data ?? [])

  return (
    <>
      {tiposStel.length > 0 ? (
        <Alert
          tone="warning"
          title={`STEL numera ${textoAutoridadStel(tiposStel)}`}
          action={
            puedeVerConfiguracion(rol) ? (
              <LinkButton to="/configuracion/numeracion" variant="secondary" size="sm">
                Ver numeración
              </LinkButton>
            ) : undefined
          }
        >
          <p>La emisión desde el ERP está bloqueada para esos documentos hasta completar la migración. Se pueden consultar y editar borradores.</p>
        </Alert>
      ) : null}


      {/*
        B en adelante · LOS BLOQUES, EN EL ORDEN QUE ELIGIÓ QUIEN MIRA
        (Fase 76).

        Hasta acá esto era una pila fija: gráfico, números, atención, lo mío,
        el resto, últimos. El orden estaba discutido bloque por bloque —y los
        comentarios de cada fase lo cuentan— pero era UNO SOLO para todos.

        Ahora la vista arma QUÉ dibuja cada widget y la rejilla decide DÓNDE y
        DE QUÉ TAMAÑO, con lo que esta persona guardó. Las consultas no
        cambian: son las mismas de siempre y se piden igual, acomodar el
        inicio no pide un dato más.

        El período se queda afuera, arriba y fijo: es el marco —de qué mes se
        habla y contra qué se compara— y un marco que se puede mandar al fondo
        deja de ser un marco.
      */}
      <RejillaInicio
        widgets={inicio.widgets}
        acomodando={inicio.acomodando}
        onSubir={inicio.subir}
        onBajar={inicio.bajar}
        onAgrandar={inicio.agrandar}
        onAchicar={inicio.achicar}
        contenido={{
          accesos,
          evolucion: (
            <EvolucionComercial
              actividad={actividad.data}
              cargando={actividad.isPending}
              error={!!actividad.error}
              onReintentar={() => void actividad.refetch()}
            />
          ),
          kpis: (
            /*
              Los tres del mismo tamaño (Fase 77).

              Cotizado era más ancho y con el número más grande. Se pidió
              emparejarlos, y la raya de acento alcanza para decir cuál es el
              primero sin cobrarle espacio a los otros dos.

              Y acá abajo entra el renglón de contra qué se compara, que
              estaba arriba de todo: es la letra chica de ESTOS números —cada
              tarjeta dice «bajó 71,2 % vs 1–16 de septiembre»— así que arriba
              era un renglón suelto a dos pantallas de lo que explicaba.
            */
            <div className={styles.kpis}>
              {actividad.data ? (
                <p className={styles.comparacion}>
                  Se compara {etiquetaDeTramo(actividad.data.actual)} contra{' '}
                  {etiquetaDeTramo(actividad.data.anterior)}
                </p>
              ) : null}
              <div className={styles.situacion}>
                <KpiComercial
                  actividad={actividad.data}
                  tipo="cotizaciones"
                  protagonista
                  destino="/ventas/cotizaciones"
                  cargando={actividad.isPending}
                  error={!!actividad.error}
                  onReintentar={() => void actividad.refetch()}
                />
                <KpiComercial
                  actividad={actividad.data}
                  tipo="pedidos"
                  destino="/ventas/pedidos"
                  cargando={actividad.isPending}
                  error={!!actividad.error}
                  onReintentar={() => void actividad.refetch()}
                />
                <KpiComercial
                  actividad={actividad.data}
                  tipo="entregas"
                  destino="/ventas/entregas"
                  cargando={actividad.isPending}
                  error={!!actividad.error}
                  onReintentar={() => void actividad.refetch()}
                  />
              </div>
            </div>
          ),
          atencion: <AtencionHoy tarjetas={tarjetas} atencion={atencion.data} />,
          /*
            LO MÍO Y LO DEL RESTO SON DOS WIDGETS Y UNA SOLA CONSULTA: la RPC
            marca con `auth.uid()` cuál de sus filas es la del que mira y el
            cliente la separa acá (Fase 64).
          */
          miTrabajo: (
            <MiTrabajo
              mio={mio}
              sinAutor={documentosSinAutor(porPersona.data ?? [])}
              mes={tramo?.desde ?? null}
              cargando={porPersona.isPending}
            />
          ),
          /*
            El de los demás, SÓLO PARA ADMIN (Fase 74). «Lo tuyo» lo ve
            cualquiera: es su propio trabajo. Cómo está repartido el equipo es
            información de quien reparte. La consulta no cambia —el servidor
            la deja para admin y employee—: esto es la pantalla eligiendo qué
            mostrar, no una puerta.

            Sin este widget la clave `equipo` tampoco está en la lista que se
            puede acomodar: ver `disponibles` en DashboardPage.
          */
          ...(rol === 'admin'
            ? {
                equipo: (
                  <PendientePorPersona
                    filas={resto}
                    cargando={porPersona.isPending}
                    error={!!porPersona.error}
                    onReintentar={() => void porPersona.refetch()}
                  />
                ),
              }
            : {}),
          ultimos: (
            <UltimosDocumentos
              documentos={ultimos.documentos}
              cargando={ultimos.cargando}
              error={!!ultimos.error}
              parcial={ultimos.parcial}
              onReintentar={ultimos.reintentar}
            />
          ),
        }}
      />
    </>
  )
}
