/**
 * El manual del ERP: qué es cada pantalla y cómo se hace cada cosa (2026-12-15).
 *
 * UNA sola fuente para dos lectores:
 * - la app, que lo muestra en el botón «?» de cada pantalla
 *   (`src/features/ayuda`), y
 * - el Asistente (Edge Function `asistente`), que lo usa para contestar
 *   «¿cómo hago…?».
 *
 * Vive en `supabase/functions/_shared` porque una Edge Function sólo puede
 * importar lo que está adentro de `supabase/functions`; la app sí puede
 * importar de acá. Por eso este archivo es puro: sin imports, sin Deno y sin
 * React.
 *
 * Al cambiar cómo funciona una pantalla, se actualiza su entrada acá: si no,
 * la ayuda y el Asistente le enseñan a la gente un camino que ya no existe.
 * Se escribe para alguien que nunca usó el sistema: sin siglas internas y
 * nombrando los botones tal como dicen en pantalla.
 */

export interface PaginaManual {
  /** El patrón de la ruta: `/ventas/pedidos/:id`. */
  ruta: string
  titulo: string
  /** Para qué sirve la pantalla, en una o dos frases. */
  queEs: string
  /** Cómo se hace lo principal, paso por paso. */
  pasos: readonly string[]
  /** Pantallas relacionadas a las que conviene ir. */
  ver?: readonly { ruta: string; rotulo: string }[]
}

export const MANUAL: readonly PaginaManual[] = [
  // ── Inicio ──────────────────────────────────────────────────────────────
  {
    ruta: '/inicio',
    titulo: 'Inicio',
    queEs:
      'El resumen del día: lo que necesita atención, los últimos documentos y accesos rápidos a cada sección.',
    pasos: [
      'Si la empresa es nueva, seguí los «Primeros pasos» de arriba: se van tachando solos a medida que cargás cada cosa.',
      'Los accesos rápidos llevan a cada sección; lo mismo está en el menú de la izquierda.',
      '«Acomodar» deja mover y esconder los bloques del tablero.',
      'En cualquier pantalla, el botón «?» de arriba explica para qué sirve y cómo se usa.',
    ],
  },

  // ── Catálogo y precios ──────────────────────────────────────────────────
  {
    ruta: '/catalogo',
    titulo: 'Catálogo',
    queEs: 'Todos los productos de la empresa, con su precio, su stock y sus fotos.',
    pasos: [
      'Para encontrar un producto: escribí arriba el código (SKU) o el nombre, o elegí un rubro en «¿Qué estás buscando?» y después filtrá.',
      'Tocá un producto para ver su ficha completa.',
      'Para cotizar desde acá: sumá productos con «+» en la columna «Carrito» y tocá «Ver cotización» en la barra de abajo. Te lleva a una cotización nueva con esos productos.',
      'Para cargar un producto: «Nuevo». Para cargar muchos de una vez: «Importar» (Excel o CSV).',
      '«Stock real» es lo que hay en el depósito; «Stock virtual» le resta lo que ya está reservado para pedidos de clientes.',
    ],
    ver: [{ ruta: '/precios', rotulo: 'Listas de precios' }],
  },
  {
    ruta: '/catalogo/:sku',
    titulo: 'Ficha del producto',
    queEs: 'Todo sobre un producto: datos técnicos, precios, stock por depósito, fotos y movimientos.',
    pasos: [
      'Para cambiar sus datos, usá «Editar».',
      'Las fotos se agregan y se ordenan en el bloque de fotos; la primera es la que se ve en el listado.',
    ],
  },
  {
    ruta: '/precios',
    titulo: 'Listas de precios',
    queEs: 'Las listas que manda cada marca, con el precio nuevo al lado del anterior.',
    pasos: [
      'Para cargar una lista: «Importar lista» y elegí el Excel o CSV del proveedor.',
      'Antes de aplicarla, revisá las diferencias: se muestran el precio anterior y el nuevo.',
    ],
  },

  // ── Clientes ────────────────────────────────────────────────────────────
  {
    ruta: '/clientes',
    titulo: 'Clientes',
    queEs: 'A quiénes les vendés, con sus contactos, direcciones y documentos.',
    pasos: [
      'Para cargar uno: «Nuevo cliente».',
      'Para buscar: escribí el nombre, el CUIT o la referencia.',
      'Desde la ficha de un cliente podés empezar una cotización o un pedido para él.',
    ],
  },
  {
    ruta: '/clientes/nuevo',
    titulo: 'Nuevo cliente',
    queEs: 'El alta de un cliente: sus datos, su primer contacto y su primera dirección se guardan juntos.',
    pasos: [
      'Completá la razón social; el CUIT y lo demás se puede cargar después.',
      'Atajo: «Completar desde una imagen» lee una foto de una tarjeta o constancia y sugiere los datos. Revisalos antes de guardar.',
      'Guardá. La referencia (CLI…) la pone el sistema.',
    ],
  },
  {
    ruta: '/clientes/:id',
    titulo: 'Ficha del cliente',
    queEs: 'Todo sobre un cliente: datos, contactos, direcciones y sus cotizaciones, pedidos y facturas.',
    pasos: [
      'Para venderle: «Nueva cotización» o «Nuevo pedido» (ya sale con este cliente elegido).',
      'Para cambiar sus datos: «Editar».',
    ],
  },

  // ── Ventas ──────────────────────────────────────────────────────────────
  {
    ruta: '/ventas/cotizaciones',
    titulo: 'Cotizaciones',
    queEs:
      'Los presupuestos que se le mandan a los clientes. Es el primer paso de una venta: cotización → pedido → nota de entrega → factura.',
    pasos: [
      'Para hacer una: «Nueva cotización».',
      'Para encontrar una: filtrá por cliente, estado o fecha, o buscá por número.',
      '«Para reclamar» muestra las abiertas que hace rato no tienen respuesta.',
      'Si el cliente te mandó su orden de compra en PDF, «Importar OC» la lee y arma el documento.',
    ],
    ver: [{ ruta: '/ventas/pedidos', rotulo: 'Pedidos' }],
  },
  {
    ruta: '/ventas/cotizaciones/nueva',
    titulo: 'Nueva cotización',
    queEs: 'El armado de un presupuesto para un cliente.',
    pasos: [
      'Elegí el cliente y escribí un título que la identifique.',
      'Elegí la moneda en la pestaña «Más información».',
      'Agregá productos con «Añadir producto» (buscador del catálogo) o «Nueva línea» (una línea escrita a mano).',
      '«Nuevo capítulo» agrega un título que agrupa las líneas de abajo, por ejemplo «Opción A» o «Repuestos».',
      'Arriba dice lo que falta. Cuando no falta nada, «Crear cotización».',
    ],
  },
  {
    ruta: '/ventas/cotizaciones/:id',
    titulo: 'Cotización',
    queEs: 'Un presupuesto ya creado. Desde acá se manda, se sigue y se convierte en pedido.',
    pasos: [
      'Para mandarla: «Ver / Imprimir» para el PDF, o «Más» → «Enviar por mail».',
      '«Agendar contacto» te recuerda cuándo volver a llamar; «Marcar perdida» la cierra con su motivo.',
      'Cuando el cliente acepta: «Generar pedido». La cotización queda cerrada y el pedido sale con las mismas líneas.',
      'Para cambiarla y guardar la versión anterior: «Más» → «Nueva revisión».',
      'Los circulitos de arriba a la derecha muestran la venta completa; tocá uno para ir a ese documento.',
    ],
  },
  {
    ruta: '/ventas/pedidos',
    titulo: 'Pedidos',
    queEs: 'Lo que los clientes ya compraron. De cada pedido salen la nota de entrega y la factura.',
    pasos: [
      'Un pedido nace de una cotización aceptada («Generar pedido») o se carga directo con «Nuevo pedido».',
      'Filtrá por estado para ver lo que falta confirmar, entregar o facturar.',
    ],
    ver: [{ ruta: '/ventas/pendiente-entregar', rotulo: 'Pendiente de entregar' }],
  },
  {
    ruta: '/ventas/pedidos/nuevo',
    titulo: 'Nuevo pedido',
    queEs: 'Cargar un pedido de venta directo, sin cotización previa.',
    pasos: [
      'Elegí el cliente, la moneda (en «Más información») y agregá los productos.',
      '«Crear pedido». Nace en borrador: confirmalo cuando esté listo.',
    ],
  },
  {
    ruta: '/ventas/pedidos/:id',
    titulo: 'Pedido',
    queEs: 'Una venta cerrada. Desde acá se confirma, se entrega y se factura.',
    pasos: [
      'En borrador: revisalo y «Confirmar pedido». Recién confirmado se puede entregar y facturar.',
      'Para entregar: «Generar nota de entrega» y elegí cuánto de cada línea se lleva el cliente.',
      'Para facturar: el circulito «Factura» de arriba a la derecha (cuando ya está todo entregado, el botón principal pasa a ser «Generar factura»).',
      'Si hay que comprarle algo a un proveedor para este pedido: el circulito «Compra» genera el pedido al proveedor.',
      'Arriba, «Paso siguiente» dice qué falta.',
    ],
  },
  {
    ruta: '/ventas/entregas',
    titulo: 'Notas de entrega',
    queEs:
      'Lo que se lleva el cliente: qué mercadería y cuánta. Al despacharlas se descuenta el stock. No se crean acá: salen de un pedido confirmado.',
    pasos: [
      'Para hacer una: abrí el pedido y tocá «Generar nota de entrega».',
      'Filtrá por estado para ver las que faltan despachar o marcar entregadas.',
    ],
    ver: [{ ruta: '/ventas/pedidos', rotulo: 'Pedidos' }],
  },
  {
    ruta: '/ventas/entregas/:id',
    titulo: 'Nota de entrega',
    queEs: 'Lo que se le entrega al cliente en una entrega puntual.',
    pasos: [
      'En borrador se puede editar. «Confirmar y despachar» descuenta el stock; se hace una sola vez.',
      'Cuando el cliente la recibe: «Marcar entregada», con la fecha y quién recibió.',
      'Después: «Facturar el pedido».',
    ],
  },
  {
    ruta: '/ventas/pendiente-entregar',
    titulo: 'Pendiente de entregar',
    queEs: 'Lo vendido que todavía no se entregó, ordenado por lo que hay que hacer primero.',
    pasos: ['Abrí el pedido de cada renglón para generar su nota de entrega.'],
  },
  {
    ruta: '/ventas/facturas',
    titulo: 'Facturas',
    queEs:
      'Las facturas de venta. Se generan desde el pedido; el comprobante fiscal lo emite AFIP a través de Tango.',
    pasos: [
      'Para facturar: abrí el pedido y tocá «Generar factura».',
      'Cuando Tango la emite, abrí la factura y cargale el número fiscal.',
    ],
  },
  {
    ruta: '/ventas/facturas/:id',
    titulo: 'Factura',
    queEs: 'Una factura de venta.',
    pasos: [
      'En borrador: cuando Tango emita el comprobante, «Cargar número fiscal».',
      'Cuando el cliente paga: «Marcar cobrada».',
      'Si se hizo por error y sigue en borrador: «Anular borrador».',
    ],
  },
  {
    ruta: '/ventas/consultas',
    titulo: 'Consultas del sitio',
    queEs: 'Los pedidos de cotización que dejan los clientes en la web pública.',
    pasos: [
      'Arranca en «Nuevas»: son clientes esperando respuesta.',
      'Cuando le escribiste, marcala «Contactada»; cuando terminó, «Cerrada» (deja de aparecer en la campana).',
    ],
  },

  // ── Compras ─────────────────────────────────────────────────────────────
  {
    ruta: '/compras/proveedores',
    titulo: 'Proveedores',
    queEs: 'A quiénes les comprás.',
    pasos: [
      'Para cargar uno: «Nuevo proveedor».',
      'Desde su ficha, «Nuevo pedido a este proveedor» arma un pedido de compra para él.',
    ],
  },
  {
    ruta: '/compras/proveedores/nuevo',
    titulo: 'Nuevo proveedor',
    queEs: 'El alta de un proveedor.',
    pasos: [
      'Completá la razón social (obligatoria). La moneda, la forma de pago y los días de entrega se proponen solos al hacerle un pedido.',
      'Guardá. La referencia (PROV…) la pone el sistema.',
    ],
  },
  {
    ruta: '/compras/proveedores/:id',
    titulo: 'Ficha del proveedor',
    queEs: 'Todo sobre un proveedor: datos, compras y adjuntos.',
    pasos: [
      'Para comprarle: «Nuevo pedido a este proveedor».',
      'Para cambiar sus datos: «Editar». «Dar de baja» lo saca de los pedidos nuevos sin borrar su historia.',
    ],
  },
  {
    ruta: '/compras/pedidos',
    titulo: 'Pedidos de compra',
    queEs:
      'Lo que le pedís a los proveedores. Una compra va: pedido → nota de entrega del proveedor (entra el stock) → factura del proveedor.',
    pasos: [
      'Para hacer uno: «Nuevo pedido».',
      'Filtrá por estado para ver lo que falta recibir o facturar.',
    ],
    ver: [{ ruta: '/compras/pendiente-recibir', rotulo: 'Pendiente de recibir' }],
  },
  {
    ruta: '/compras/pedidos/nuevo',
    titulo: 'Nuevo pedido de compra',
    queEs: 'El armado de un pedido a un proveedor.',
    pasos: [
      'Elegí el proveedor: la moneda y la forma de pago se completan solas.',
      'Agregá los productos. Al lado de cada línea ves el último precio pagado.',
      '«Crear pedido». Nace en borrador; confirmalo cuando se lo mandes al proveedor.',
    ],
  },
  {
    ruta: '/compras/pedidos/:id',
    titulo: 'Pedido de compra',
    queEs: 'Un pedido a un proveedor. Desde acá se recibe la mercadería y se factura.',
    pasos: [
      'En borrador: «Confirmar pedido» cuando se lo mandes al proveedor.',
      'Cuando llega todo: «Recibir todo». Si llegó una parte: «Recibir una parte» y cargá las cantidades.',
      'Cuando llega la factura: «Facturar todo» (o «Facturar lo recibido»).',
      'Arriba, «Paso siguiente» dice qué falta. «Deshacer compra» anula, en orden, todo lo que salió del pedido.',
    ],
  },
  {
    ruta: '/compras/recepciones',
    titulo: 'Notas de entrega de proveedor',
    queEs:
      'La mercadería que te llega de un proveedor. Al confirmarlas entra el stock. Salen de un pedido de compra confirmado.',
    pasos: ['Para hacer una: abrí el pedido de compra y tocá «Recibir mercadería».'],
    ver: [{ ruta: '/compras/pedidos', rotulo: 'Pedidos de compra' }],
  },
  {
    ruta: '/compras/recepciones/nueva',
    titulo: 'Recibir mercadería',
    queEs: 'Registrar lo que llegó de un proveedor. Siempre se hace a partir de un pedido de compra.',
    pasos: [
      'Si entraste sin pedido, tocá «Elegir el pedido» y abrí el que corresponde.',
      'Cargá cuánto llegó de cada línea y guardá. Recién al confirmar la nota entra el stock.',
    ],
  },
  {
    ruta: '/compras/recepciones/:id',
    titulo: 'Nota de entrega de proveedor',
    queEs: 'Lo que llegó de un proveedor.',
    pasos: [
      'En borrador: revisá las cantidades y confirmala. Recién ahí entra el stock.',
      'Si se cargó mal: «Anular recepción» descuenta lo que sumó.',
      'Después: «Facturar lo recibido».',
    ],
  },
  {
    ruta: '/compras/pendiente-recibir',
    titulo: 'Pendiente de recibir',
    queEs: 'Lo pedido a proveedores que todavía no llegó, por producto, y cuándo llega.',
    pasos: ['Abrí el pedido de cada renglón para registrar lo que va llegando.'],
  },
  {
    ruta: '/compras/facturas',
    titulo: 'Facturas de proveedor',
    queEs: 'Las facturas que te mandan los proveedores. Se registran a partir de lo recibido.',
    pasos: [
      'Lo más simple: desde el pedido de compra, «Facturar todo».',
      'También: «Nueva factura», elegí el proveedor y las notas de entrega que factura.',
      'La factura nace en borrador; «Registrar» cuando la controlaste.',
    ],
  },
  {
    ruta: '/compras/facturas/nueva',
    titulo: 'Nueva factura de proveedor',
    queEs: 'Cargar la factura que mandó un proveedor, a partir de lo que ya se recibió.',
    pasos: [
      'Elegí el proveedor y las notas de entrega que factura.',
      'Revisá los importes contra el papel y guardá. Nace en borrador: después, «Registrar factura».',
    ],
  },
  {
    ruta: '/compras/facturas/:id',
    titulo: 'Factura de proveedor',
    queEs: 'Una factura de un proveedor.',
    pasos: [
      'Revisá que coincida con el papel y «Registrar factura». Registrarla no mueve stock: el stock entró con la nota de entrega.',
      'Si se cargó por error: «Borrar borrador» o «Anular factura».',
    ],
  },

  // ── Mantenimiento ───────────────────────────────────────────────────────
  {
    ruta: '/mantenimiento/activos',
    titulo: 'Equipos',
    queEs:
      'Las máquinas de los clientes que entran a mantenimiento, cada una con su número de serie y su historia.',
    pasos: [
      'Para cargar uno: «Nuevo equipo».',
      'Desde la ficha del equipo se abre una orden de servicio.',
    ],
  },
  {
    ruta: '/mantenimiento/activos/nuevo',
    titulo: 'Nuevo equipo',
    queEs: 'El alta de una máquina de un cliente para seguir sus servicios.',
    pasos: ['Elegí el cliente, el modelo y cargá el número de serie. Guardá.'],
  },
  {
    ruta: '/mantenimiento/ordenes',
    titulo: 'Órdenes de servicio',
    queEs:
      'Cada equipo que entra a revisión o reparación, seguido etapa por etapa: diagnóstico, cotización, reparación, torque y cierre.',
    pasos: [
      'Para abrir una: «Nueva orden», elegí el equipo y cargá cómo llegó (fotos incluidas).',
      'En la orden, cada etapa dice qué hacer; «Avanzar a …» pasa a la siguiente.',
    ],
    ver: [{ ruta: '/mantenimiento/activos', rotulo: 'Equipos' }],
  },
  {
    ruta: '/mantenimiento/ordenes/nueva',
    titulo: 'Nueva orden de servicio',
    queEs: 'Abrir el trabajo sobre un equipo que entró al taller.',
    pasos: [
      'Elegí el equipo (si no existe, cargalo antes en «Equipos»).',
      'Contá cómo llegó y agregá fotos. Guardá: la orden arranca en diagnóstico.',
    ],
  },
  {
    ruta: '/mantenimiento/ordenes/:id',
    titulo: 'Orden de servicio',
    queEs: 'El trabajo sobre un equipo, etapa por etapa.',
    pasos: [
      'La pestaña «Trabajo» muestra la etapa y qué hacer en ella.',
      '«Cotización» es lo que se le cobra al cliente; «Repuestos», lo que se usó; «Torque», las mediciones.',
      '«Cierre» dice qué falta para cerrar la orden y entregar el equipo.',
      'Si hay que esperar algo (un repuesto, la aprobación del cliente): «Poner en espera».',
    ],
  },
  {
    ruta: '/mantenimiento/lotes',
    titulo: 'Lotes de cotización',
    queEs:
      'Juntan las órdenes de un mismo cliente en un solo presupuesto: se aprueba de una vez y genera un solo pedido.',
    pasos: ['«Nuevo lote», elegí el cliente y las órdenes que entran.'],
  },
  {
    ruta: '/mantenimiento/historico',
    titulo: 'Histórico',
    queEs: 'Todos los servicios hechos, para consultar qué se le hizo a cada equipo.',
    pasos: ['Cada renglón es un servicio terminado: equipo, técnico, fecha y mediciones.'],
  },

  // ── Comunicación ────────────────────────────────────────────────────────
  {
    ruta: '/emails',
    titulo: 'Emails',
    queEs: 'La casilla de Gmail de la empresa, dentro del ERP, para asignar y seguir cada conversación.',
    pasos: [
      'Si dice que no hay casilla conectada, un administrador la conecta con «Conectar casilla de Gmail».',
      'Abrí un hilo para leerlo y contestar. Asignalo a alguien con el desplegable de la fila.',
      '«Nuevo email» para escribir uno.',
      '«Reglas» clasifica solos los correos que llegan; «Plantillas» guarda textos para no escribirlos cada vez.',
    ],
  },
  {
    ruta: '/whatsapp',
    titulo: 'WhatsApp',
    queEs: 'Las conversaciones del número de WhatsApp de la empresa.',
    pasos: ['Elegí una conversación de la izquierda para leerla y contestar.'],
  },
  {
    ruta: '/chat',
    titulo: 'Chat',
    queEs: 'Mensajes entre la gente del equipo.',
    pasos: ['Elegí a una persona para escribirle.'],
  },

  // ── Análisis y web ──────────────────────────────────────────────────────
  {
    ruta: '/informes',
    titulo: 'Informes',
    queEs: 'Cómo viene la actividad comercial y el stock: rankings, evolución y alertas.',
    pasos: ['Arriba elegís qué mirar y en qué moneda.'],
  },
  {
    ruta: '/web',
    titulo: 'Web',
    queEs: 'Lo que pasa en el sitio público: visitas, consultas y qué se muestra.',
    pasos: ['«Visibilidad» decide qué productos ven los clientes en el sitio.'],
  },
  {
    ruta: '/web/visibilidad',
    titulo: 'Visibilidad',
    queEs: 'Qué productos ven los clientes en el sitio público. Ocultar no borra: sigue en el catálogo del ERP.',
    pasos: ['Buscá un producto o andá «Por categoría», y elegí si se muestra o no en el sitio.'],
  },

  // ── Configuración ───────────────────────────────────────────────────────
  {
    ruta: '/configuracion/empresa',
    titulo: 'Datos de la empresa',
    queEs: 'Los datos que salen en los documentos impresos: nombre, CUIT, dirección, contacto y logo.',
    pasos: ['Completá los datos y el logo, y guardá. Es lo primero que conviene hacer en una empresa nueva.'],
  },
  {
    ruta: '/configuracion/usuarios',
    titulo: 'Usuarios',
    queEs:
      'Quién entra al sistema y con qué rol. Está en Configuración → Usuarios, y la ve cualquier administrador de la empresa.',
    pasos: [
      'Para sumar a alguien: tocá «Invitar usuario», escribí su email (el nombre es opcional), elegí su «Rol en» la empresa y tocá «Invitar». Le llega un mail para entrar.',
      'Los roles son: Administrador (todo, incluida la configuración), Empleado, Vendedor y Técnico (mantenimiento).',
      'Para cambiarle el rol a alguien, elegilo en su fila. Si la invitación no llegó, en su fila está «Reenviar invitación».',
      'Siempre tiene que quedar al menos un administrador activo: al último no se le puede sacar el rol.',
    ],
  },
  {
    ruta: '/configuracion/numeracion',
    titulo: 'Numeración',
    queEs: 'Con qué número sale cada tipo de documento (cotizaciones, pedidos, notas de entrega…).',
    pasos: [
      'Muestra el próximo número de cada tipo de documento.',
      'Las series que todavía numera el sistema anterior (STEL) son de sólo lectura: esos documentos se emiten allá y llegan con la sincronización diaria.',
    ],
  },
  {
    ruta: '/configuracion/formas-de-pago',
    titulo: 'Formas de pago',
    queEs: 'Las opciones que aparecen en el desplegable «Forma de pago» de los documentos.',
    pasos: ['Desde acá se agregan opciones y se desactivan las que ya no se usan.'],
  },
  {
    ruta: '/configuracion/borrados',
    titulo: 'Borrados',
    queEs: 'Todo lo que se borró, con quién, cuándo, el motivo y una copia de lo que decía.',
    pasos: ['Se consulta; no se edita.'],
  },
  {
    ruta: '/configuracion/modulos',
    titulo: 'Módulos',
    queEs: 'Qué secciones tiene habilitadas la empresa.',
    pasos: ['Un administrador general prende o apaga cada módulo. Lo apagado desaparece del menú.'],
  },
]

/**
 * Las palabras que en la app son pantallas propias y no ids. Sin esto,
 * `/clientes/revisar` caería en «Ficha del cliente» (`/clientes/:id`) y la
 * ayuda explicaría otra pantalla.
 */
const NO_SON_IDS = new Set([
  'nuevo',
  'nueva',
  'revisar',
  'condicion-iva',
  'redactar',
  'borradores',
  'reglas',
  'plantillas',
  'informes',
])

/** `/ventas/pedidos/:id` contra `/ventas/pedidos/4b60…`. */
function coincide(patron: string, ruta: string): boolean {
  const a = patron.split('/').filter(Boolean)
  const b = ruta.split('/').filter(Boolean)
  if (a.length !== b.length) return false
  return a.every((parte, i) => (parte.startsWith(':') ? !NO_SON_IDS.has(b[i] ?? '') : parte === b[i]))
}

/**
 * La entrada del manual para una ruta. Una ruta fija le gana a una con
 * parámetro: `/ventas/pedidos/nuevo` no es «el pedido cuyo id es nuevo».
 */
export function manualDe(ruta: string): PaginaManual | null {
  const limpia = ruta.replace(/\/+$/, '') || '/'
  const candidatas = MANUAL.filter((p) => coincide(p.ruta, limpia))
  if (candidatas.length === 0) return null
  return candidatas.sort((x, y) => (x.ruta.match(/:/g)?.length ?? 0) - (y.ruta.match(/:/g)?.length ?? 0))[0] ?? null
}

/** El manual entero como texto, para el prompt del Asistente. */
export function manualComoTexto(): string {
  const pantallas = MANUAL.map(
    (p) =>
      `## ${p.titulo} (${p.ruta})\n${p.queEs}\n${p.pasos.map((x) => `- ${x}`).join('\n')}`,
  ).join('\n\n')
  const glosario = GLOSARIO.map((g) => `- ${g.termino}: ${g.significa}`).join('\n')
  return `${pantallas}\n\n## Palabras del sistema\n${glosario}`
}

/**
 * Las palabras del sistema que alguien nuevo no tiene por qué saber.
 *
 * El «?» muestra las que aparecen en la pantalla que se está mirando; el
 * Asistente las tiene todas. `busca` es lo que se busca en el texto de la
 * pantalla (sin distinguir mayúsculas), por si la palabra aparece en plural o
 * conjugada.
 */
export interface Termino {
  termino: string
  significa: string
  busca: readonly string[]
}

export const GLOSARIO: readonly Termino[] = [
  {
    termino: 'STEL',
    significa:
      'STEL Order, el sistema que se usaba antes del ERP. Los documentos «importados de STEL» o «históricos» vienen de ahí: se consultan, pero no se editan acá. Algunas series todavía las numera STEL.',
    busca: ['STEL'],
  },
  {
    termino: 'Tango',
    significa: 'El sistema contable que emite la factura fiscal ante AFIP. El ERP arma la factura y Tango le da el número fiscal.',
    busca: ['Tango'],
  },
  {
    termino: 'Serie',
    significa:
      'El prefijo y la numeración de un tipo de documento (por ejemplo «COT» para cotizaciones). Una empresa puede tener varias series para el mismo documento.',
    busca: ['serie'],
  },
  {
    termino: 'Quién numera',
    significa:
      'Qué sistema le pone el número a cada serie: el ERP o STEL. Si la numera STEL, ese documento todavía se emite allá y llega al ERP con la sincronización.',
    busca: ['Quién numera', 'autoridad'],
  },
  {
    termino: 'Borrador',
    significa:
      'Un documento que todavía se puede cambiar y que no tiene efecto: no mueve stock ni cuenta como venta o compra hasta que se confirma.',
    busca: ['borrador'],
  },
  {
    termino: 'Confirmar y despachar',
    significa: 'Dar por salida la mercadería de una nota de entrega: recién ahí se descuenta el stock. Se hace una sola vez.',
    busca: ['despach'],
  },
  {
    termino: 'Stock real y virtual',
    significa:
      '«Real» es lo que hay físicamente en el depósito. «Virtual» le resta lo que ya está reservado para pedidos de clientes: es lo que se puede vender.',
    busca: ['stock virtual', 'stock real', 'disponible'],
  },
  {
    termino: 'Reservado',
    significa: 'Unidades que están en el depósito pero ya comprometidas en un pedido de cliente confirmado.',
    busca: ['reservad'],
  },
  {
    termino: 'SKU',
    significa: 'El código del producto. Es único y es lo que se usa para buscarlo y cotizarlo.',
    busca: ['SKU'],
  },
  {
    termino: 'Capítulo',
    significa:
      'Un título que agrupa las líneas de abajo en una cotización o pedido, por ejemplo «Opción A» o «Repuestos». Sirve para ordenar y para presentar alternativas.',
    busca: ['capítulo'],
  },
  {
    termino: 'Revisión',
    significa:
      'Una versión guardada de una cotización (Rev. A, B…). Se crea con «Nueva revisión» antes de cambiarla, para no perder lo que se le mandó al cliente.',
    busca: ['revisión', 'Rev. '],
  },
  {
    termino: 'Lista de precios',
    significa: 'Un juego de precios en una moneda. Cada cliente usa una; la «predeterminada» es la que se usa si no tiene otra.',
    busca: ['lista de precios', 'listas de precios', 'tarifa'],
  },
  {
    termino: 'Nota de entrega',
    significa:
      'El documento que acompaña la mercadería. En ventas, lo que se lleva el cliente (descuenta stock al despacharse). En compras, la «nota de entrega del proveedor»: lo que llegó (suma stock al confirmarse).',
    busca: ['nota de entrega', 'notas de entrega'],
  },
  {
    termino: 'Pedido de compra',
    significa: 'Lo que se le pide a un proveedor. Cuando llega la mercadería se registra su nota de entrega, y después su factura.',
    busca: ['pedido de compra', 'pedidos de compra'],
  },
  {
    termino: 'Depósito',
    significa: 'El lugar físico donde está el stock. Cada movimiento de mercadería dice de qué depósito sale o a cuál entra.',
    busca: ['depósito'],
  },
  {
    termino: 'Condición frente al IVA',
    significa: 'Cómo está inscripto el cliente en AFIP (responsable inscripto, monotributo, exento…). Define qué tipo de factura le corresponde.',
    busca: ['condición frente al IVA', 'condición IVA', 'condicion-iva'],
  },
]

/** Los términos del glosario que aparecen en un texto (el de la pantalla). */
export function terminosEn(texto: string): Termino[] {
  const t = texto.toLowerCase()
  return GLOSARIO.filter((g) => g.busca.some((b) => t.includes(b.toLowerCase())))
}
