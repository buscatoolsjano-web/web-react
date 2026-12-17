import { lazy, useState, Suspense, type ComponentType, type ReactNode } from 'react'
import { Navigate, type RouteObject } from 'react-router-dom'
import { AppLayout } from '@/layouts/AppLayout'
import { PublicoLayout } from '@/layouts/PublicoLayout'
import { AuthLayout } from '@/layouts/AuthLayout'
import { ProtectedRoute } from '@/features/auth/ProtectedRoute'
import { ErrorPage } from '@/app/ErrorPage'
import { CargandoRuta } from '@/app/CargandoRuta'
// Los importadores de las cinco pantallas de todos los días viven en
// `precarga.ts`, que también las precarga. Una sola definición de cada una.
import {
  importarCatalogo,
  importarClientes,
  importarCotizaciones,
  importarDashboard,
  importarEmails,
  perezoso,
  CLAVE_RECARGA,
  type ImportadorDePantalla,
} from '@/app/precarga'
import { enPrimerPlano } from '@/lib/segundoPlano'


/**
 * `lazy()` que sobrevive a un deploy.
 *
 * Vite le pone un hash al nombre de cada chunk. Si alguien tiene la app
 * abierta cuando se publica una versión nueva, los archivos del build
 * viejo dejan de existir: al navegar a una ruta que todavía no cargó, el
 * import dinámico falla con un 404 y React Router muestra un stack trace.
 *
 * Pasó de verdad probando en producción: con la app abierta se desplegó
 * una versión y el botón "Salir" tiró
 * "Failed to fetch dynamically imported module".
 *
 * La solución estándar es recargar UNA vez —así el navegador pide el
 * index.html nuevo con los hashes nuevos— y sólo una, para que un fallo
 * real de red no deje la página en un bucle de recargas.
 */
function lazyConRecarga(crudo: ImportadorDePantalla | (() => Promise<{ default: ComponentType }>)) {
  // Las cinco de todos los días llegan ya envueltas desde precarga.ts —y tienen
  // que llegar así, porque su `resuelto` lo puebla la precarga—. Las demás se
  // envuelven acá: no se precargan, pero después de la primera visita sus
  // remontajes tampoco suspenden.
  const importar: ImportadorDePantalla = 'recuerda' in crudo ? crudo : perezoso(crudo)
  const Perezoso = lazy(async () => {
    try {
      // La marca la limpia `recordando`, que es por donde pasan los dos
      // caminos —la precarga y esto—.
      //
      // `enPrimerPlano`: mientras baja el código de la pantalla que se está
      // mostrando, la cola de segundo plano no larga nada (ver segundoPlano.ts).
      // Sólo este camino —el de la pantalla montada—; la precarga de las otras
      // pantallas no frena a nadie.
      return await enPrimerPlano(importar())
    } catch (error) {
      let yaSeIntento = true
      try {
        yaSeIntento = sessionStorage.getItem(CLAVE_RECARGA) !== null
        if (!yaSeIntento) sessionStorage.setItem(CLAVE_RECARGA, '1')
      } catch {
        /* sin storage no se puede saber; se prefiere no recargar en bucle */
      }

      if (yaSeIntento) throw error

      window.location.reload()
      // La página se está recargando: esta promesa no tiene que resolver
      // nunca, o React pintaría un error a medio camino.
      return new Promise<never>(() => {})
    }
  })

  /**
   * Si el chunk ya está en memoria, se renderiza DERECHO, sin pasar por
   * `lazy()` y por lo tanto sin suspender.
   *
   * Medido: suspender acá cuesta ~263 ms de más —no por bajar nada, sino
   * porque React retrasa a propósito el reemplazo del fallback para que no
   * parpadee—. Ver la explicación larga en `recordando`, en precarga.ts.
   *
   * La elección se hace UNA vez por montaje, con `useState`, y eso no es un
   * detalle: si se decidiera en cada render, el tipo del elemento cambiaría de
   * `Perezoso` a la pantalla en cuanto el chunk llegara, y React desmontaría y
   * volvería a montar la pantalla entera —perdiendo su estado y repitiendo sus
   * consultas— justo después de terminar de cargarla.
   *
   * Ninguna ruta recibe props, así que no hay nada que reenviar.
   */
  return function Pantalla() {
    const [Elegida] = useState<ComponentType>(() => importar.resuelto ?? Perezoso)
    return <Elegida />
  }
}

/**
 * Code splitting por módulo.
 *
 * Cada módulo entra con su propio chunk: nadie descarga Compras para mirar
 * el Catálogo.
 */
const DashboardPage = lazyConRecarga(importarDashboard)
const CatalogoPage = lazyConRecarga(importarCatalogo)
const ProductoDetallePage = lazyConRecarga(() =>
  import('@/modules/catalogo/pages/ProductoDetallePage').then((m) => ({
    default: m.ProductoDetallePage,
  })),
)
const CotizacionesPage = lazyConRecarga(importarCotizaciones)
const ConsultasPage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/ConsultasPage').then((m) => ({ default: m.ConsultasPage })),
)
const WebMetricasPage = lazyConRecarga(() =>
  import('@/modules/web/pages/WebMetricasPage').then((m) => ({ default: m.WebMetricasPage })),
)
const VisibilidadWebPage = lazyConRecarga(() =>
  import('@/modules/web/pages/VisibilidadWebPage').then((m) => ({ default: m.VisibilidadWebPage })),
)
const CotizacionNuevaPage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/CotizacionNuevaPage').then((m) => ({
    default: m.CotizacionNuevaPage,
  })),
)
const CotizacionDetallePage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/CotizacionDetallePage').then((m) => ({
    default: m.CotizacionDetallePage,
  })),
)
const PedidosPage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/PedidosPage').then((m) => ({ default: m.PedidosPage })),
)
const PedidoNuevoPage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/PedidoNuevoPage').then((m) => ({ default: m.PedidoNuevoPage })),
)
const PedidoDetallePage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/PedidoDetallePage').then((m) => ({
    default: m.PedidoDetallePage,
  })),
)
// Fase 238: lo pendiente, por producto.
const PendienteEntregarPage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/PendienteEntregarPage').then((m) => ({ default: m.PendienteEntregarPage })),
)
const PendienteRecibirPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/PendienteRecibirPage').then((m) => ({ default: m.PendienteRecibirPage })),
)
const EntregasPage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/EntregasPage').then((m) => ({ default: m.EntregasPage })),
)
const EntregaDetallePage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/EntregaDetallePage').then((m) => ({
    default: m.EntregaDetallePage,
  })),
)
const FacturasVentaPage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/FacturasVentaPage').then((m) => ({ default: m.FacturasVentaPage })),
)
const FacturaVentaDetallePage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/FacturaVentaDetallePage').then((m) => ({
    default: m.FacturaVentaDetallePage,
  })),
)
const ClientesPage = lazyConRecarga(importarClientes)
const ClienteNuevoPage = lazyConRecarga(() =>
  import('@/modules/clientes/pages/ClienteNuevoPage').then((m) => ({ default: m.ClienteNuevoPage })),
)
const ClientesRevisarPage = lazyConRecarga(() =>
  import('@/modules/clientes/pages/ClientesRevisarPage').then((m) => ({
    default: m.ClientesRevisarPage,
  })),
)
const ClientesCondicionIvaPage = lazyConRecarga(() =>
  import('@/modules/clientes/pages/ClientesCondicionIvaPage').then((m) => ({
    default: m.ClientesCondicionIvaPage,
  })),
)
const ClienteDetallePage = lazyConRecarga(() =>
  import('@/modules/clientes/pages/ClienteDetallePage').then((m) => ({
    default: m.ClienteDetallePage,
  })),
)
const ListasDePreciosPage = lazyConRecarga(() =>
  import('@/modules/precios/pages/ListasDePreciosPage').then((m) => ({ default: m.ListasDePreciosPage })),
)
const ProveedoresPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/ProveedoresPage').then((m) => ({ default: m.ProveedoresPage })),
)
const ProveedorNuevoPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/ProveedorNuevoPage').then((m) => ({
    default: m.ProveedorNuevoPage,
  })),
)
const ProveedorDetallePage = lazyConRecarga(() =>
  import('@/modules/compras/pages/ProveedorDetallePage').then((m) => ({
    default: m.ProveedorDetallePage,
  })),
)
const PedidosCompraPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/PedidosPage').then((m) => ({ default: m.PedidosPage })),
)
const PedidoCompraNuevoPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/PedidoNuevoPage').then((m) => ({ default: m.PedidoNuevoPage })),
)
const PedidoCompraDetallePage = lazyConRecarga(() =>
  import('@/modules/compras/pages/PedidoDetallePage').then((m) => ({
    default: m.PedidoDetallePage,
  })),
)
const RecepcionesPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/RecepcionesPage').then((m) => ({ default: m.RecepcionesPage })),
)
const RecepcionNuevaPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/RecepcionNuevaPage').then((m) => ({
    default: m.RecepcionNuevaPage,
  })),
)
const RecepcionDetallePage = lazyConRecarga(() =>
  import('@/modules/compras/pages/RecepcionDetallePage').then((m) => ({
    default: m.RecepcionDetallePage,
  })),
)
const FacturasPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/FacturasPage').then((m) => ({ default: m.FacturasPage })),
)
const FacturaNuevaPage = lazyConRecarga(() =>
  import('@/modules/compras/pages/FacturaNuevaPage').then((m) => ({
    default: m.FacturaNuevaPage,
  })),
)
const FacturaDetallePage = lazyConRecarga(() =>
  import('@/modules/compras/pages/FacturaDetallePage').then((m) => ({
    default: m.FacturaDetallePage,
  })),
)
const ActivosPage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/ActivosPage').then((m) => ({ default: m.ActivosPage })),
)
const ActivoNuevoPage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/ActivoNuevoPage').then((m) => ({
    default: m.ActivoNuevoPage,
  })),
)
const ActivoDetallePage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/ActivoDetallePage').then((m) => ({
    default: m.ActivoDetallePage,
  })),
)
const OrdenesMantenimientoPage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/OrdenesPage').then((m) => ({ default: m.OrdenesPage })),
)
const HistoricoMantenimientoPage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/HistoricoPage').then((m) => ({ default: m.HistoricoPage })),
)
const OrdenNuevaPage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/OrdenNuevaPage').then((m) => ({
    default: m.OrdenNuevaPage,
  })),
)
const OrdenDetallePage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/OrdenDetallePage').then((m) => ({
    default: m.OrdenDetallePage,
  })),
)
const LotesMantenimientoPage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/LotesPage').then((m) => ({ default: m.LotesPage })),
)
const ModelosMantenimientoPage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/ModelosPage').then((m) => ({ default: m.ModelosPage })),
)
const LoteDetallePage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/LoteDetallePage').then((m) => ({ default: m.LoteDetallePage })),
)
const PuntosPage = lazyConRecarga(() =>
  import('@/modules/mantenimiento/pages/PuntosPage').then((m) => ({ default: m.PuntosPage })),
)
const EmailsPage = lazyConRecarga(importarEmails)
const EmailRedactarPage = lazyConRecarga(() =>
  import('@/modules/emails/pages/EmailRedactarPage').then((m) => ({ default: m.EmailRedactarPage })),
)
const EmailBorradoresPage = lazyConRecarga(() =>
  import('@/modules/emails/pages/EmailBorradoresPage').then((m) => ({ default: m.EmailBorradoresPage })),
)
const EmailHiloPage = lazyConRecarga(() =>
  import('@/modules/emails/pages/EmailHiloPage').then((m) => ({ default: m.EmailHiloPage })),
)
const WhatsappPage = lazyConRecarga(() =>
  import('@/modules/whatsapp/pages/WhatsappPage').then((m) => ({ default: m.WhatsappPage })),
)
const InformeWhatsappPage = lazyConRecarga(() =>
  import('@/modules/whatsapp/pages/InformeWhatsappPage').then((m) => ({ default: m.InformeWhatsappPage })),
)
const ChatPage = lazyConRecarga(() =>
  import('@/modules/chat/pages/ChatPage').then((m) => ({ default: m.ChatPage })),
)
const ActividadPage = lazyConRecarga(() =>
  import('@/modules/actividad/pages/ActividadPage').then((m) => ({ default: m.ActividadPage })),
)
const InformesPage = lazyConRecarga(() =>
  import('@/modules/informes/pages/InformesPage').then((m) => ({ default: m.InformesPage })),
)
const ConfiguracionShell = lazyConRecarga(() =>
  import('@/modules/configuracion/components/ConfiguracionShell').then((m) => ({ default: m.ConfiguracionShell })),
)
const EmpresaPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/EmpresaPage').then((m) => ({ default: m.EmpresaPage })),
)
const FormasDePagoPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/FormasDePagoPage').then((m) => ({ default: m.FormasDePagoPage })),
)
const NumeracionPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/NumeracionPage').then((m) => ({ default: m.NumeracionPage })),
)
const UsuariosPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/UsuariosPage').then((m) => ({ default: m.UsuariosPage })),
)
const ListasPreciosPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/ListasPreciosPage').then((m) => ({ default: m.ListasPreciosPage })),
)
const ListaPreciosDetallePage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/ListaPreciosDetallePage').then((m) => ({ default: m.ListaPreciosDetallePage })),
)
const MarcasPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/MarcasPage').then((m) => ({ default: m.MarcasPage })),
)
const CategoriasPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/CategoriasPage').then((m) => ({ default: m.CategoriasPage })),
)
const AtributosPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/AtributosPage').then((m) => ({ default: m.AtributosPage })),
)
const ConfigIAWhatsappPage = lazyConRecarga(() =>
  import('@/modules/whatsapp/pages/ConfigIAWhatsappPage').then((m) => ({ default: m.ConfigIAWhatsappPage })),
)
const AuditoriaPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/AuditoriaPage').then((m) => ({ default: m.AuditoriaPage })),
)
const AgentesPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/AgentesPage').then((m) => ({ default: m.AgentesPage })),
)
const BorradosPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/BorradosPage').then((m) => ({ default: m.BorradosPage })),
)
const DistribuidoresPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/DistribuidoresPage').then((m) => ({ default: m.DistribuidoresPage })),
)
const ModulosPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/ModulosPage').then((m) => ({ default: m.ModulosPage })),
)
const PlantillasPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/PlantillasPage').then((m) => ({ default: m.PlantillasPage })),
)
const PlantillasImpresionPage = lazyConRecarga(() =>
  import('@/modules/ventas/pages/PlantillasImpresionPage').then((m) => ({ default: m.PlantillasImpresionPage })),
)
const ReglasCorreoPage = lazyConRecarga(() =>
  import('@/modules/configuracion/pages/ReglasCorreoPage').then((m) => ({ default: m.ReglasCorreoPage })),
)
const RecuperarPage = lazyConRecarga(() =>
  import('@/features/auth/pages/RecuperarPage').then((m) => ({ default: m.RecuperarPage })),
)
const DefinirContrasenaPage = lazyConRecarga(() =>
  import('@/features/auth/pages/DefinirContrasenaPage').then((m) => ({ default: m.DefinirContrasenaPage })),
)
const LoginPage = lazyConRecarga(() =>
  import('@/features/auth/pages/LoginPage').then((m) => ({ default: m.LoginPage })),
)
const ConsentimientoOAuthPage = lazyConRecarga(() =>
  import('@/features/auth/pages/ConsentimientoOAuthPage').then((m) => ({
    default: m.ConsentimientoOAuthPage,
  })),
)
const NotFoundPage = lazyConRecarga(() =>
  import('@/app/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
)

// El sitio público. `lazy` como todo lo demás, aunque sea lo primero que ve
// un visitante: la portada y el catálogo son dos chunks chicos y el ERP
// entero no tiene por qué viajar con ellos.
const CatalogoPublicoPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/CatalogoPublicoPage').then((m) => ({
    default: m.CatalogoPublicoPage,
  })),
)
const MarcasPublicasPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/MarcasPage').then((m) => ({ default: m.MarcasPage })),
)
const MarcaPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/MarcasPage').then((m) => ({ default: m.MarcaPage })),
)
const NosotrosPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/InstitucionalesPage').then((m) => ({ default: m.NosotrosPage })),
)
const ServiciosPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/InstitucionalesPage').then((m) => ({ default: m.ServiciosPage })),
)
const ContactoPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/InstitucionalesPage').then((m) => ({ default: m.ContactoPage })),
)
const InicioPublicoPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/InicioPublicoPage').then((m) => ({
    default: m.InicioPublicoPage,
  })),
)
const ProductoPublicoPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/ProductoPublicoPage').then((m) => ({
    default: m.ProductoPublicoPage,
  })),
)
const CotizarPage = lazyConRecarga(() =>
  import('@/modules/publico/pages/CotizarPage').then((m) => ({ default: m.CotizarPage })),
)

// Fase 13: pantalla de primitivas SÓLO en desarrollo. `import.meta.env.DEV` es
// `false` literal en el build de producción, así que ni la ruta ni su chunk llegan a dist/.
const rutasDesarrollo: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: '/dev/ui',
        element: conSuspense(
          (() => {
            const UiKitPage = lazyConRecarga(() => import('@/app/dev/UiKitPage').then((m) => ({ default: m.UiKitPage })))
            return <UiKitPage />
          })(),
        ),
      },
    ]
  : []

function conSuspense(nodo: ReactNode): ReactNode {
  return <Suspense fallback={<CargandoRuta />}>{nodo}</Suspense>
}

/**
 * Ruta privada.
 *
 * ProtectedRoute es una comodidad de navegación, no el control de acceso:
 * lo que protege los datos es RLS. Alguien que saltee el guard llega a una
 * pantalla donde no puede leer ninguna fila.
 */
function privada(nodo: ReactNode): ReactNode {
  return <ProtectedRoute>{conSuspense(nodo)}</ProtectedRoute>
}

/*
 * ── EL SITIO PÚBLICO (Fase 87 · E2) ─────────────────────────────────────────
 *
 * Va PRIMERO y con su propia cáscara, no adentro de `AppLayout`: son dos
 * productos distintos. El ERP tiene barra lateral, veinte secciones y
 * densidad alta para quien pasa ocho horas adentro; esto es para alguien que
 * llegó de un buscador y se va en treinta segundos si no encuentra lo que
 * vino a buscar.
 *
 * Y NO lleva `privada()`: es el punto entero. Lo que protege los datos es que
 * del otro lado hay tres funciones que devuelven columnas elegidas a mano
 * —ver `scripts/fase87-catalogo-publico.sql`—, no que la pantalla pida
 * sesión.
 *
 * LA RAÍZ ES LA LANDING. El tablero del ERP se mudó a `/inicio`: no se puede
 * decidir la cáscara según haya sesión o no, porque esa decisión es
 * asincrónica y la portada —que es la página que tiene que rendir en el
 * buscador— quedaría en blanco mientras se resuelve. Quien trabaja acá entra
 * por el botón de arriba a la derecha, y su marcador de `/` le muestra la
 * portada con ese botón puesto.
 */
const rutasPublicas: RouteObject[] = [
  {
    element: <PublicoLayout />,
    errorElement: <ErrorPage />,
    children: [
      // La raíz es la PORTADA (hero, categorías, cómo trabajamos, marcas,
      // preguntas) y el catálogo vive en /productos, a un clic. En la Fase
      // 87 · E2b la raíz había pasado a ser el catálogo («entrás y ya tenés
      // el catálogo»); se volvió a una portada para posicionar la web y que
      // se vea más profesional, con el catálogo en el primer botón.
      { path: '/', element: conSuspense(<InicioPublicoPage />) },
      { path: '/productos', element: conSuspense(<CatalogoPublicoPage />) },
      { path: '/productos/:categoria', element: conSuspense(<CatalogoPublicoPage />) },
      {
        path: '/productos/:categoria/:producto',
        element: conSuspense(<ProductoPublicoPage />),
      },
      // Donde termina el recorrido: la lista armada y el formulario.
      { path: '/cotizar', element: conSuspense(<CotizarPage />) },
      // Marcas e institucionales: páginas propias, con su URL, para el
      // buscador y para quien quiere saber con quién está hablando.
      { path: '/marcas', element: conSuspense(<MarcasPublicasPage />) },
      { path: '/marcas/:marca', element: conSuspense(<MarcaPage />) },
      { path: '/nosotros', element: conSuspense(<NosotrosPage />) },
      { path: '/servicios', element: conSuspense(<ServiciosPage />) },
      { path: '/contacto', element: conSuspense(<ContactoPage />) },
    ],
  },
]

export const routes: RouteObject[] = [
  ...rutasPublicas,
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <ErrorPage />,
    children: [
      // El tablero, que vivía en la raíz hasta que la raíz pasó a ser la
      // portada pública. El menú, la marca del encabezado y el destino por
      // omisión del login apuntan acá.
      { path: 'inicio', element: privada(<DashboardPage />) },
      { path: 'catalogo', element: privada(<CatalogoPage />) },
      { path: 'precios', element: privada(<ListasDePreciosPage />) },
      // El identificador es el SKU y no el uuid: es legible, compartible y
      // mantiene la compatibilidad con las URLs del legacy
      // (#/producto/<sku>). Es único por empresa, así que la empresa activa
      // resuelve la ambigüedad.
      { path: 'catalogo/:sku', element: privada(<ProductoDetallePage />) },

      // Ventas. `#/ventas` no tiene pantalla propia: un tablero de Ventas
      // sería una idea nueva y esto es una migración, así que redirige a la
      // primera subsección, igual que el legacy al entrar a la sección.
      { path: 'ventas', element: <Navigate to="/ventas/cotizaciones" replace /> },
      // Las consultas del catálogo público (Fase 87 · E4) se mudaron a Web
      // (Fase 115). El viejo enlace redirige, para que nada que lo guardara
      // quede roto.
      { path: 'ventas/consultas', element: <Navigate to="/web/consultas" replace /> },
      // ── Web: el sitio público (Fase 115) ──
      { path: 'web', element: privada(<WebMetricasPage />) },
      { path: 'web/consultas', element: privada(<ConsultasPage />) },
      { path: 'web/visibilidad', element: privada(<VisibilidadWebPage />) },
      { path: 'ventas/cotizaciones', element: privada(<CotizacionesPage />) },
      // `nueva` antes que `:id`: si no, React Router la tomaría como un id.
      { path: 'ventas/cotizaciones/nueva', element: privada(<CotizacionNuevaPage />) },
      { path: 'ventas/cotizaciones/:id', element: privada(<CotizacionDetallePage />) },
      { path: 'ventas/pedidos', element: privada(<PedidosPage />) },
      { path: 'ventas/pedidos/nuevo', element: privada(<PedidoNuevoPage />) },
      { path: 'ventas/pedidos/:id', element: privada(<PedidoDetallePage />) },
      { path: 'ventas/entregas', element: privada(<EntregasPage />) },
      { path: 'ventas/pendiente-entregar', element: privada(<PendienteEntregarPage />) },
      { path: 'ventas/entregas/:id', element: privada(<EntregaDetallePage />) },
      { path: 'ventas/facturas', element: privada(<FacturasVentaPage />) },
      { path: 'ventas/facturas/:id', element: privada(<FacturaVentaDetallePage />) },

      // Clientes. El identificador es el uuid y no la referencia `CLI00001`:
      // la referencia es un dato del cliente —heredado, editable y que 19 de
      // los 1.010 no tienen—, no su identidad.
      { path: 'clientes', element: privada(<ClientesPage />) },
      // `nuevo` antes que `:id`: si no, React Router lo tomaría como un id.
      { path: 'clientes/nuevo', element: privada(<ClienteNuevoPage />) },
      { path: 'clientes/revisar', element: privada(<ClientesRevisarPage />) },
      { path: 'clientes/condicion-iva', element: privada(<ClientesCondicionIvaPage />) },
      { path: 'clientes/:id', element: privada(<ClienteDetallePage />) },

      // Compras. Igual que Ventas, la sección sola no tiene pantalla propia:
      // hoy la única subsección es el maestro de proveedores, y el circuito
      // —pedidos, recepciones, facturas— todavía no tiene UI.
      { path: 'compras', element: <Navigate to="/compras/proveedores" replace /> },
      { path: 'compras/proveedores', element: privada(<ProveedoresPage />) },
      // `nuevo` antes que `:id`: si no, React Router lo tomaría como un id.
      { path: 'compras/proveedores/nuevo', element: privada(<ProveedorNuevoPage />) },
      { path: 'compras/proveedores/:id', element: privada(<ProveedorDetallePage />) },
      { path: 'compras/pedidos', element: privada(<PedidosCompraPage />) },
      // `nuevo` antes que `:id`: si no, React Router lo tomaría como un id.
      { path: 'compras/pedidos/nuevo', element: privada(<PedidoCompraNuevoPage />) },
      { path: 'compras/pedidos/:id', element: privada(<PedidoCompraDetallePage />) },
      { path: 'compras/recepciones', element: privada(<RecepcionesPage />) },
      { path: 'compras/pendiente-recibir', element: privada(<PendienteRecibirPage />) },
      // `nueva` antes que `:id`: si no, React Router la tomaría como un id.
      { path: 'compras/recepciones/nueva', element: privada(<RecepcionNuevaPage />) },
      { path: 'compras/recepciones/:id', element: privada(<RecepcionDetallePage />) },
      { path: 'compras/facturas', element: privada(<FacturasPage />) },
      // La ruta literal va antes que el parametro o React Router la toma por id.
      { path: 'compras/facturas/nueva', element: privada(<FacturaNuevaPage />) },
      { path: 'compras/facturas/:id', element: privada(<FacturaDetallePage />) },

      // Mantenimiento. Igual que Ventas y Compras, la sección sola no tiene
      // pantalla propia: redirige a los equipos, que es el maestro del que
      // cuelga todo lo demás.
      { path: 'mantenimiento', element: <Navigate to="/mantenimiento/activos" replace /> },
      { path: 'mantenimiento/activos', element: privada(<ActivosPage />) },
      // `nuevo` antes que `:id`: si no, React Router lo tomaría como un id.
      { path: 'mantenimiento/activos/nuevo', element: privada(<ActivoNuevoPage />) },
      { path: 'mantenimiento/activos/:id', element: privada(<ActivoDetallePage />) },
      { path: 'mantenimiento/ordenes', element: privada(<OrdenesMantenimientoPage />) },
      // `nueva` antes que `:id`: si no, React Router la tomaría como un id.
      { path: 'mantenimiento/ordenes/nueva', element: privada(<OrdenNuevaPage />) },
      { path: 'mantenimiento/ordenes/:id', element: privada(<OrdenDetallePage />) },
      { path: 'mantenimiento/historico', element: privada(<HistoricoMantenimientoPage />) },
      { path: 'mantenimiento/lotes', element: privada(<LotesMantenimientoPage />) },
      { path: 'mantenimiento/lotes/:id', element: privada(<LoteDetallePage />) },
      { path: 'mantenimiento/modelos', element: privada(<ModelosMantenimientoPage />) },
      { path: 'mantenimiento/puntos', element: privada(<PuntosPage />) },

      // Emails. El id de la ruta es el uuid de `email_threads`, no el id de
      // Gmail: un gmail_thread_id sólo es único dentro de su cuenta, y la
      // bandeja no asume que haya una sola.
      { path: 'emails', element: privada(<EmailsPage />) },
      // Las rutas literales antes que `:threadId`, o React Router las toma por un id.
      { path: 'emails/redactar', element: privada(<EmailRedactarPage />) },
      { path: 'emails/borradores', element: privada(<EmailBorradoresPage />) },
      // Fase 167: lo de correo vive en Emails, no en Configuración. Las páginas
      // siguen en el módulo configuracion (comparten Dialogo y estilos), pero se
      // llegan desde acá, al lado de las etiquetas. Las RPC vuelven a validar.
      { path: 'emails/reglas', element: privada(<ReglasCorreoPage />) },
      { path: 'emails/plantillas', element: privada(<PlantillasPage />) },
      { path: 'emails/:threadId', element: privada(<EmailHiloPage />) },

      // WhatsApp (Fase 16). Admin, employee y vendedor: el vendedor sólo ve
      // las conversaciones que tiene asignadas, y eso lo decide la RLS.
      { path: 'whatsapp', element: privada(<WhatsappPage />) },
      // Fase 16 · E2: informes diario y semanal, con la visibilidad de WhatsApp
      // (el vendedor ve el de sus conversaciones). No es el módulo Informes:
      // ése es de admin y employee, y éste respeta la asignación.
      { path: 'whatsapp/informes', element: privada(<InformeWhatsappPage />) },

      // Chat interno (Fase 28 · E15). Es de los de adentro: la página lo
      // comprueba y la RLS lo impide. Un cliente que escriba la URL ve el
      // cartel de «tu rol no usa el chat», no una pantalla vacía.
      { path: 'chat', element: privada(<ChatPage />) },

      // Actividad del equipo (2026-12-17): quién está y qué hizo cada uno.
      // De la gente de adentro; la RLS de team_activity lo vuelve a decidir.
      { path: 'actividad', element: privada(<ActividadPage />) },

      // Informes v1: actividad comercial agregada en el servidor. Admin y
      // employee; la página y la RPC lo validan, el menú sólo no lo ofrece.
      { path: 'informes', element: privada(<InformesPage />) },

      // Configuración (Fase 12). Admin y employee entran; cada sección filtra
      // por rol (lib/permisos) y las RPC y Edge Functions lo vuelven a validar.
      // Usuarios es sólo admin; Empresa la edita sólo admin; Numeración es de
      // sólo lectura para los dos.
      {
        path: 'configuracion',
        element: privada(<ConfiguracionShell />),
        children: [
          { index: true, element: <Navigate to="/configuracion/empresa" replace /> },
          { path: 'empresa', element: conSuspense(<EmpresaPage />) },
          { path: 'numeracion', element: conSuspense(<NumeracionPage />) },
          { path: 'usuarios', element: conSuspense(<UsuariosPage />) },
          // Entrega 3: listas y atributos sólo lectura; marcas y categorías las administra el admin.
          { path: 'listas-precios', element: conSuspense(<ListasPreciosPage />) },
          { path: 'listas-precios/:id', element: conSuspense(<ListaPreciosDetallePage />) },
          // Fase 68: el catálogo que llena el desplegable de forma de pago de
          // cotizaciones y pedidos.
          { path: 'formas-de-pago', element: conSuspense(<FormasDePagoPage />) },
          { path: 'marcas', element: conSuspense(<MarcasPage />) },
          { path: 'categorias', element: conSuspense(<CategoriasPage />) },
          { path: 'atributos', element: conSuspense(<AtributosPage />) },
          // Entrega 4: auditoría de Configuración, sólo admin y sólo lectura.
          { path: 'auditoria', element: conSuspense(<AuditoriaPage />) },
          // Fase 40: qué se borró, quién y por qué. Admin y employee, sólo lectura.
          { path: 'borrados', element: conSuspense(<BorradosPage />) },
          // 2026-12-16: lo que pidieron e hicieron los agentes. Sólo admin.
          { path: 'agentes', element: conSuspense(<AgentesPage />) },
          // Módulos por empresa (2026-11-27): sólo administradores generales.
          { path: 'modulos', element: conSuspense(<ModulosPage />) },
          // Catálogo compartido con distribuidores (2026-11-27): sólo administradores generales.
          { path: 'distribuidores', element: conSuspense(<DistribuidoresPage />) },
          // Fase 167: plantillas y reglas de correo se mudaron a Emails. Las
          // URLs viejas redirigen, por si quedaron guardadas.
          { path: 'plantillas', element: <Navigate to="/emails/plantillas" replace /> },
          // Fase 154: plantillas de impresión de documentos (admin y employee).
          { path: 'plantillas-impresion', element: conSuspense(<PlantillasImpresionPage />) },
          { path: 'reglas-correo', element: <Navigate to="/emails/reglas" replace /> },
          // Fase 16 · E3: IA de WhatsApp (modo, límites, informes, uso). Sólo admin; la RPC lo vuelve a validar.
          { path: 'whatsapp-ia', element: conSuspense(<ConfigIAWhatsappPage />) },
        ],
      },

      // Fase 13 · E2: el 404 vive dentro del shell (header y navegación a mano).
      // Es privado como el resto: sin sesión, primero el login y después el 404.
      { path: '*', element: privada(<NotFoundPage />) },
    ],
  },
  {
    path: '/auth',
    element: <AuthLayout />,
    errorElement: <ErrorPage />,
    children: [
      { path: 'login', element: conSuspense(<LoginPage />) },
      { path: 'recuperar', element: conSuspense(<RecuperarPage />) },
      // Destino de los enlaces de invitación y recuperación (sin tokens en la
      // URL: capturarCallback los saca antes de montar el router).
      { path: 'definir-contrasena', element: conSuspense(<DefinirContrasenaPage />) },
    ],
  },

  /*
   * Consentimiento de OAuth (Fase 67 · E0).
   *
   * Supabase Auth es el servidor de autorización, pero manda a la persona ACÁ
   * para que apruebe, con un `authorization_id` en la URL. Es una rama propia
   * y no una pantalla del ERP a propósito: no se entra por el menú, se llega
   * desde afuera y se vuelve a salir.
   *
   * Reusa `AuthLayout` —la tarjeta centrada con el logo— porque es la misma
   * situación: una decisión sola, sin navegación alrededor.
   *
   * Va PRIVADA: no se puede consentir sin estar logueado, y `ProtectedRoute`
   * ya manda al login con `?next=` y vuelve con el id intacto.
   */
  {
    path: '/oauth',
    element: <AuthLayout />,
    errorElement: <ErrorPage />,
    children: [{ path: 'consent', element: privada(<ConsentimientoOAuthPage />) }],
  },
  ...rutasDesarrollo,
]
