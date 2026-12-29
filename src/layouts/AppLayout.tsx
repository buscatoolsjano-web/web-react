import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useIsMobile, useMediaQuery } from '@/hooks/useMediaQuery'
import { useNoIndexar } from '@/hooks/useNoIndexar'
import { urlLogo } from '@/modules/configuracion/services/empresa'
import { useAuth } from '@/features/auth/useAuth'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { EmpresaSelector } from '@/features/empresa/EmpresaSelector'
import { BotonApariencia } from '@/features/apariencia/BotonApariencia'
import { moduloDeRuta } from '@/features/apariencia/opciones'
import { precargarAlDescansar, precargarRuta } from '@/app/precarga'
import { usePrecalentarCatalogo } from '@/modules/catalogo/hooks/usePrecalentarCatalogo'
import { useRealtimeChat } from '@/modules/chat/hooks/useChat'
import { usePresencia } from '@/modules/chat/hooks/usePresencia'
import { useLectorDePedidos } from '@/modules/emails/hooks/usePedidosMail'
import { ROLES_CHAT } from '@/modules/chat/lib/permisos'
import { Icon } from '@/components/icons/Icon'
import { IconButton } from '@/components/ui/IconButton'
import { BarraProgreso } from '@/components/feedback/BarraProgreso'
import { acomodarMas, aplicarTerminologia, filtrarPorEmpresa, filtrarPorModulos, navegacionPara } from './navegacion'
import { rutaHabilitada } from '@/features/empresa/modulos'
import { EmptyState } from '@/components/feedback/EmptyState'
import { LinkButton } from '@/components/ui/LinkButton'
import { PanelNav } from './PanelNav'
import { BarraCompacta } from './BarraCompacta'
import { MenuUsuario } from './MenuUsuario'
import { EstadoEmpresa } from './EstadoEmpresa'
import { BotonesHeader } from './BotonesHeader'
import { AsistenteLateralContexto, type AsistenteLateral } from './asistenteLateral'
import { nombreVisible } from './sesion'
import { conectarPresencia, type ConexionPresencia } from '@/modules/actividad/services/presencia'
import styles from './Shell.module.css'

/** Mismo punto de corte que la escala de tokens: 768–1023 es tablet. */
const TABLET = '(min-width: 768px) and (max-width: 1023px)'

/* El Asistente al costado: perezoso, trae el chat entero y sólo lo usa quien
   lo abre. Ver `asistenteLateral.ts`. Se precarga en segundo plano después
   de que la pantalla pidió lo suyo: bajarlo recién al tocar el botón tardaba
   2,5–5 s la primera vez (2026-12-17). */
const importarPanelAsistente = () =>
  import('@/features/notificaciones/PanelAsistente').then((m) => ({ default: m.PanelAsistente }))
const PanelAsistente = lazy(importarPanelAsistente)

/**
 * Si el menú de escritorio quedó contraído (Fase 28 · E3).
 *
 * Se guarda por navegador y no en la base: es una preferencia de cómo se ve
 * ESTA pantalla, no un dato de la empresa. Leer `localStorage` puede tirar
 * excepción (ventana privada, cookies bloqueadas), así que va con red.
 */
const LLAVE_MENU = 'buscatools.menu-colapsado'

function leerColapsada(): boolean {
  try {
    return localStorage.getItem(LLAVE_MENU) === '1'
  } catch {
    return false
  }
}

/**
 * Shell de la app (Fase 13 · E2).
 *
 * - ≥ 1024px: sidebar clara de 240px con la navegación agrupada.
 * - 768–1023px: barra compacta de 64px; el panel completo se abre encima.
 * - < 768px: el panel completo es un cajón que abre la hamburguesa.
 *
 * La navegación sale de `navegacion.ts`, filtrada por el rol de la empresa
 * activa con las mismas reglas de Fase 1. Ocultar un enlace no es un control
 * de acceso: eso lo hace RLS.
 */
export function AppLayout() {
  // El ERP entero queda fuera de los buscadores (además del robots.txt).
  useNoIndexar()
  const isMobile = useIsMobile()
  const isTablet = useMediaQuery(TABLET)
  const { user, session, salir } = useAuth()
  const empresa = useEmpresa()
  const { pathname } = useLocation()
  const navegar = useNavigate()

  // El logo del header es el de la EMPRESA ACTIVA (Torquetools, Buscatools…).
  // Vive en el bucket privado `empresa-logos`, así que se pide una URL firmada
  // y se renueva antes de que expire (10 min). Si la empresa NO tiene logo, no
  // se muestra ninguno —ya no cae al de la casa (Fase 188)—. La placa clara de
  // atrás vale para cualquier logo.
  const logoPath = empresa.activa?.companyLogoPath ?? null
  const qLogoEmpresa = useQuery({
    queryKey: ['header-logo-empresa', logoPath],
    queryFn: () => urlLogo(logoPath as string),
    enabled: logoPath !== null,
    staleTime: 8 * 60_000,
    refetchInterval: 8 * 60_000,
  })
  const logoSrc = logoPath ? (qLogoEmpresa.data ?? null) : null

  /**
   * Salir deja a la persona en la portada, no en el login (Fase 87 · E2).
   *
   * «Recién cerré sesión y me llevó al login. Quiero que me lleve al inicio,
   * a lo que vería el usuario.» Tiene razón: el login es un trámite, no un
   * destino. Quien cierra sesión terminó de trabajar, y lo que corresponde
   * mostrarle es el sitio.
   *
   * EL ORDEN IMPORTA, y es lo único delicado de esto. Si primero se cerrara
   * la sesión, `ProtectedRoute` vería que ya no hay sesión mientras todavía
   * estamos parados en una ruta del ERP y mandaría al login; la navegación
   * posterior llegaría después y se vería el login un instante antes de la
   * portada. Yendo PRIMERO a `/` —que es pública y no tiene guardia— cuando
   * la sesión cae no hay nada que redirija.
   */
  const salirYVolverAlSitio = async () => {
    await navegar('/', { replace: true })
    await salir()
  }
  const [cajon, setCajon] = useState<{ abierto: boolean; modulo: string | null }>({ abierto: false, modulo: null })
  const [colapsada, setColapsada] = useState(leerColapsada)
  /*
   * El Asistente al costado (2026-12-17). Tres estados y no dos: 'nunca' no
   * monta nada —ni baja el código—; una vez abierto, cerrarlo lo ESCONDE y la
   * charla sigue ahí para cuando se vuelva a abrir.
   */
  const [asistente, setAsistente] = useState<'nunca' | 'abierto' | 'cerrado'>('nunca')
  const lateral = useMemo<AsistenteLateral>(
    () => ({
      abierto: asistente === 'abierto',
      abrir: () => setAsistente('abierto'),
      cerrar: () => setAsistente((a) => (a === 'nunca' ? a : 'cerrado')),
      alternar: () => setAsistente((a) => (a === 'abierto' ? 'cerrado' : 'abierto')),
    }),
    [asistente],
  )
  const idCajon = useId()
  const disparador = useRef<HTMLElement | null>(null)
  const panelCajon = useRef<HTMLDivElement>(null)

  const modulos = empresa.activa?.modulos
  const rolActivo = empresa.activa?.rol ?? ''
  const grupos = acomodarMas(
    filtrarPorModulos(
      filtrarPorEmpresa(
        aplicarTerminologia(navegacionPara(rolActivo), empresa.activa?.companySlug),
        empresa.activa?.catalogoPublico ?? false,
      ),
      modulos,
    ),
    rolActivo,
  )
  // Un módulo que la empresa no tiene no se abre ni con el link directo
  // (módulos por empresa, 2026-11-27). La base igual lo rechaza.
  const rutaPermitida = rutaHabilitada(pathname, modulos)

  // Un distribuidor trabaja con SU marca (2026-11-30): la pestaña del navegador
  // dice el nombre de su empresa, no «Buscatools ERP».
  const nombreEmpresa = empresa.activa?.companyName ?? null
  useEffect(() => {
    if (modulos != null && nombreEmpresa) document.title = nombreEmpresa
  }, [modulos, nombreEmpresa])
  const conCajon = isMobile || isTablet

  // Cerrar el cajón al cruzar de breakpoint o al cambiar de ruta. Se ajusta
  // DURANTE el render (patrón de React para estado derivado), no en un efecto.
  const [visto, setVisto] = useState({ conCajon, pathname })
  if (visto.conCajon !== conCajon || visto.pathname !== pathname) {
    setVisto({ conCajon, pathname })
    if (cajon.abierto) setCajon({ abierto: false, modulo: null })
  }

  const abrirCajon = (modulo: string | null) => {
    disparador.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setCajon({ abierto: true, modulo })
  }
  const cerrarCajon = () => setCajon({ abierto: false, modulo: null })

  // Qué abrir al expandir desde la barra de íconos: el módulo que se tocó.
  const [abrirAlExpandir, setAbrirAlExpandir] = useState<string | null>(null)
  const alternarMenu = (modulo: string | null = null) => {
    setAbrirAlExpandir(modulo)
    setColapsada((antes) => {
      try {
        localStorage.setItem(LLAVE_MENU, antes ? '0' : '1')
      } catch {
        // Sin `localStorage` el menú igual se contrae; lo que no sobrevive es
        // la próxima visita. No es motivo para no hacer nada.
      }
      return !antes
    })
  }

  // Cajón abierto: sin scroll de fondo, foco adentro, Escape cierra y el foco
  // vuelve a quien lo abrió. El resto del shell queda `inert` (ver JSX).
  const abierto = cajon.abierto && conCajon
  useEffect(() => {
    if (!abierto) return
    const previo = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelCajon.current?.querySelector<HTMLElement>('a[href], button:not([disabled])')?.focus()
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCajon({ abierto: false, modulo: null })
    }
    document.addEventListener('keydown', tecla)
    const quien = disparador.current
    return () => {
      document.body.style.overflow = previo
      document.removeEventListener('keydown', tecla)
      if (quien?.isConnected) quien.focus()
    }
  }, [abierto])

  // La pantalla PEDIDA se baja ya, sin esperar a que resuelva la sesión.
  //
  // `ProtectedRoute` devuelve un spinner mientras verifica, así que el
  // `<Suspense>` con la pantalla no se renderiza y su `import()` ni arranca.
  // Medido: con esto el chunk del Dashboard empieza a los ~300 ms, en paralelo
  // con el viaje de autenticación; sin esto, a los ~694 ms, o sea después. Son
  // ~200 ms de cadena que no tienen por qué ser cadena: bajar el código no
  // necesita saber quién sos.
  //
  // AppLayout monta ANTES del guard —es el `element` del layout, no un hijo
  // protegido—, y de ahí sale la ventaja. `pathname` se lee una sola vez, al
  // montar, que es cuando esto importa: después ya está en memoria.
  const rutaInicial = useRef(pathname)
  useEffect(() => {
    precargarRuta(rutaInicial.current)
  }, [])

  // Las OTRAS pantallas de todos los días (Fase 29 · E3), para que el primer
  // clic del menú no espere su chunk.
  //
  // Dos condiciones, y las dos salieron de medir:
  //
  // 1. CON SESIÓN. Antes salía al montar, y AppLayout monta antes del guard:
  //    quien entraba a una URL privada con la sesión vencida se bajaba el ERP
  //    entero —90 pedidos— antes de poder escribir la contraseña, y el
  //    `controls.js` del formulario de login tardaba 304 ms en vez de 10 por
  //    hacer cola detrás. El comentario de antes decía que esto no pasaba.
  //
  // 2. DESPUÉS, no «cuando haya un hueco». `requestIdleCallback` considera
  //    ocioso el rato en que se espera la respuesta de la autenticación, que es
  //    justo el peor momento: son 55 archivos extra bajando y EJECUTÁNDOSE en
  //    el hilo principal mientras la pantalla pedida quiere renderizar. El
  //    retardo deja que la pantalla pida lo suyo primero.
  useEffect(() => {
    if (session === null) return
    const t = window.setTimeout(() => {
      precargarAlDescansar()
      // Si falla no se avisa: al abrirlo, el `lazy` reintenta y ahí sí se ve.
      void importarPanelAsistente().catch(() => {})
    }, 1_500)
    return () => window.clearTimeout(t)
  }, [session])

  /*
   * Y LA PRIMERA PÁGINA DEL CATÁLOGO, pedida antes de que la pidan (Fase 66).
   *
   * Lo de arriba baja el CÓDIGO de las pantallas; esto trae los DATOS de la
   * única cuya primera consulta se siente: medido, `search_products` tarda
   * 2.455 ms con la caché de Postgres fría y 452 ms con la siguiente. Son 45
   * MB de tabla e índices que hay que leer una vez, y no se arreglan con un
   * índice porque el total exacto del paginador obliga a recorrer las 21.893
   * filas igual. Lo que cambia es cuándo se paga.
   *
   * Para TODOS los roles, porque el Catálogo lo es: es la única entrada del
   * menú sin restricción de rol (ver `navegacion.ts`). Lo que cada uno ve
   * adentro lo sigue decidiendo RLS, igual que si hubiera entrado a mano.
   */
  usePrecalentarCatalogo(session !== null)

  // El chat en vivo, montado en el SHELL y no sólo en la pantalla de Chat: así
  // el globito de sin leer se actualiza al instante desde cualquier lado y la
  // conversación abierta recibe los mensajes sin esperar a mandar uno. Sólo para
  // quien usa el chat, para no abrirle un canal a un cliente externo.
  useRealtimeChat((ROLES_CHAT as readonly string[]).includes(empresa.activa?.rol ?? ''))

  // El latido de presencia, para la «última conexión» del chat (Fase 145).
  usePresencia(session !== null)

  // Los mails que entran a la casilla propia: Claude los lee y deja listo el
  // pedido de cotización (2026-12-28).
  useLectorDePedidos(session !== null)

  // Identidad por módulo (Fase 14): Ventas verde, Compras azul, Mantenimiento
  // naranja. Va en el <html> para que los diálogos (portal en body) la hereden.
  const modulo = moduloDeRuta(pathname)
  useEffect(() => {
    const raiz = document.documentElement
    if (modulo) raiz.dataset.modulo = modulo
    else delete raiz.dataset.modulo
    return () => {
      delete raiz.dataset.modulo
    }
  }, [modulo])

  /*
   * Quién está conectado y en qué pantalla (Actividad del equipo, 2026-12-17).
   * Se conecta una vez por empresa y cada cambio de ruta sólo se anuncia. Sólo
   * la gente de adentro: la base no deja entrar a nadie más al canal.
   */
  const presencia = useRef<ConexionPresencia | null>(null)
  const empresaPresencia = empresa.activa?.companyId ?? null
  const rolPresencia = empresa.activa?.rol ?? null
  const yoPresencia = user?.id ?? null
  const nombrePresencia = nombreVisible(user) ?? (user?.email ?? '').split('@')[0] ?? 'Alguien'
  useEffect(() => {
    if (!empresaPresencia || !yoPresencia || !(ROLES_CHAT as readonly string[]).includes(rolPresencia ?? '')) return
    const conexion = conectarPresencia(
      empresaPresencia,
      { userId: yoPresencia, nombre: nombrePresencia },
      window.location.pathname,
    )
    presencia.current = conexion
    return () => {
      conexion.salir()
      presencia.current = null
    }
  }, [empresaPresencia, rolPresencia, yoPresencia, nombrePresencia])
  useEffect(() => {
    presencia.current?.mover(pathname)
  }, [pathname])

  const email = user?.email ?? ''

  return (
    <AsistenteLateralContexto.Provider value={lateral}>
    <div className={styles.shell}>
      {/* Barra de progreso de arriba: da señal cuando una pantalla tarda en
          cargar (su chunk todavía no está). Fase 124. */}
      <BarraProgreso />
      <header className={styles.header} inert={abierto || undefined}>
        {isMobile && (
          <IconButton
            icon="menu"
            aria-label="Abrir menú"
            aria-expanded={abierto}
            aria-controls={idCajon}
            className={styles.hamburguesa}
            onClick={() => abrirCajon(null)}
          />
        )}
        <Link to="/inicio" className={styles.marca} aria-label={`${empresa.activa?.companyName ?? 'Buscatools'} ERP, ir al inicio`}>
          {/* El logo de la empresa activa, si tiene. Sin width/height fijos:
              cada uno tiene su proporción y el alto lo fija el CSS. Sin logo no
              se dibuja la placa: queda sólo «ERP» (Fase 188). */}
          {logoSrc ? (
            <span className={styles.logoFondo}>
              <img src={logoSrc} alt="" className={styles.logo} />
            </span>
          ) : null}
          <span className={styles.marcaErp} aria-hidden="true">
            ERP
          </span>
        </Link>
        <span className={styles.espaciador} />
        {session && (
          <div className={styles.sesion}>
            {/* El orden es el de la web vieja, que es a lo que está
                acostumbrada la gente de la casa: los avisos y el asistente
                primero —son de UNO, no de la empresa elegida, y se tocan
                muchas más veces—, después la apariencia, y al final lo que
                cambia de contexto: la empresa y la sesión. */}
            <BotonesHeader />
            {/* La web pública tal como la ven los clientes, en otra pestaña:
                sin cerrar la sesión del ERP. En el teléfono estos dos van al
                menú: en el header de 375 px no entraban y la página entera
                quedaba de 586 px de ancho (2026-12). */}
            {isMobile ? null : (
              <>
                <IconButton
                  icon="eye"
                  aria-label="Ver la web como la ven los clientes"
                  className={styles.botonHeader}
                  onClick={() => window.open('/', '_blank', 'noopener')}
                />
                <BotonApariencia className={styles.botonHeader} />
              </>
            )}
            <EmpresaSelector />
            <MenuUsuario email={email} nombre={nombreVisible(user)} empresa={empresa.activa?.companyName ?? null} rol={empresa.activa?.rol ?? null} onSalir={() => void salirYVolverAlSitio()} />
          </div>
        )}
      </header>

      <div className={styles.cuerpo}>
        {/* Escritorio: el menú entero, o la barra de íconos si se contrajo.
            La barra es la MISMA de tablet, con su botón de arriba devolviendo
            el menú: una sola forma de verse angosto, no dos. */}
        {!conCajon &&
          (colapsada ? (
            <aside className={styles.sidebarCompacta}>
              <BarraCompacta grupos={grupos} expandida={false} onExpandir={alternarMenu} />
            </aside>
          ) : (
            <aside className={styles.sidebar}>
              <div className={styles.sidebarCabecera}>
                <button type="button" className={styles.colapsar} onClick={() => alternarMenu()} title="Contraer el menú">
                  <Icon name="chevron-left" size={16} />
                  <span>Contraer</span>
                </button>
              </div>
              <PanelNav grupos={grupos} abrir={abrirAlExpandir} />
            </aside>
          ))}
        {isTablet && (
          <aside className={styles.sidebarCompacta} inert={abierto || undefined}>
            <BarraCompacta grupos={grupos} expandida={abierto} onExpandir={abrirCajon} />
          </aside>
        )}

        {abierto && (
          <>
            <button type="button" className={styles.velo} aria-label="Cerrar menú" tabIndex={-1} onClick={cerrarCajon} />
            <div ref={panelCajon} id={idCajon} className={styles.cajon} role="dialog" aria-modal="true" aria-label="Menú principal">
              <div className={styles.cajonCabecera}>
                <span className={styles.cajonTitulo}>Menú</span>
                {isMobile ? (
                  <>
                    <IconButton
                      icon="eye"
                      aria-label="Ver la web como la ven los clientes"
                      onClick={() => window.open('/', '_blank', 'noopener')}
                    />
                    <BotonApariencia />
                  </>
                ) : null}
                <IconButton icon="x" aria-label="Cerrar menú" onClick={cerrarCajon} />
              </div>
              <PanelNav grupos={grupos} abrir={cajon.modulo} onNavegar={cerrarCajon} />
            </div>
          </>
        )}

        <main className={styles.main} inert={abierto || undefined}>
          {session ? (
            <EstadoEmpresa cargando={empresa.cargando} error={empresa.error} sinEmpresa={!empresa.activa} onReintentar={empresa.reintentar} onSalir={() => void salirYVolverAlSitio()}>
              {modulos != null && pathname === '/inicio' ? (
                // Un distribuidor no tiene Inicio: entra directo al catálogo.
                <Navigate to="/catalogo" replace />
              ) : rutaPermitida ? (
                <Outlet />
              ) : (
                <EmptyState
                  icon="eye-off"
                  title="Esta sección no está habilitada"
                  description="Tu empresa no tiene este módulo. Si lo necesitás, pedíselo a quien te dio acceso al sistema."
                  action={<LinkButton to="/inicio" variant="secondary">Volver al inicio</LinkButton>}
                />
              )}
            </EstadoEmpresa>
          ) : (
            <Outlet />
          )}
        </main>

        {/* El Asistente, a la derecha de la pantalla y no encima. */}
        {session && asistente !== 'nunca' ? (
          <Suspense fallback={null}>
            <PanelAsistente abierto={asistente === 'abierto'} onCerrar={lateral.cerrar} />
          </Suspense>
        ) : null}
      </div>
    </div>
    </AsistenteLateralContexto.Provider>
  )
}
