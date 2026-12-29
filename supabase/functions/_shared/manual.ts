/**
 * El manual del ERP: qué es cada pantalla y cómo se hace cada cosa (2026-12-15).
 *
 * Lo lee el Asistente (Edge Function `asistente`) para contestar «¿cómo
 * hago…?». El botón «?» que lo mostraba en cada pantalla se sacó el
 * 2026-12-28 a pedido de Jano: era mucho texto.
 *
 * Este archivo es puro: sin imports, sin Deno y sin React.
 *
 * Al cambiar cómo funciona una pantalla, se actualiza su entrada acá: si no,
 * el Asistente le enseña a la gente un camino que ya no existe.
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
      'Los accesos rápidos llevan a cada sección; lo mismo está en el menú de la izquierda. Lo que no se usa todos los días está en «Más».',
      '«Acomodar» deja mover y esconder los bloques del tablero.',
      'Si no sabés cómo se hace algo, preguntáselo al «Asistente Digital», arriba a la derecha.',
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
      'Para dejarle algo dicho al equipo: pestaña «Notas», escribí y tocá «Agregar nota». Con «Avisar a» (o escribiendo @ y el nombre) le llega un aviso a esa persona. El cliente no las ve ni salen en el PDF, y no se editan ni se borran.',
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
    queEs:
      'Cargar un pedido de venta directo, sin cotización previa. Se llega desde Ventas → Pedidos con «Nuevo pedido», o desde la ficha de un cliente. Sólo los administradores y los empleados pueden crear pedidos. La mayoría de los pedidos nacen de una cotización aceptada.',
    pasos: [
      'En «Datos del documento», elegí el cliente: se completan solos el vendedor, la tarifa, la forma de pago, la moneda, el contacto y la dirección que tenga cargados. Escribí el «Título», que es obligatorio.',
      'La moneda se elige en la pestaña «Más información». Si falta, la pestaña dice «Más información · falta la moneda» y en las líneas aparece el botón «Elegir moneda».',
      'Para agregar líneas: «Añadir producto» (buscador del catálogo), «Nueva línea» (una línea escrita a mano) o «Nuevo capítulo» (un título que agrupa las líneas de abajo).',
      'Cuando no falta nada, tocá «Crear pedido». Mientras tanto, abajo dice qué falta: el cliente, la moneda o el título. El pedido se crea en borrador; después, en el pedido, «Confirmar pedido».',
      'Si aparece el aviso de que la numeración la lleva el sistema anterior (STEL), no se puede crear con esa serie. Si hay más de una serie, elegí una que se emita desde el ERP.',
      '«Cancelar» vuelve a Pedidos sin crear nada. Si cargaste algo, primero te pregunta.',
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
      'Para dejarle algo dicho al equipo: pestaña «Notas», escribí y tocá «Agregar nota». Con «Avisar a» (o escribiendo @ y el nombre) le llega un aviso a esa persona. El cliente no las ve ni salen en el PDF, y no se editan ni se borran.',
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
    queEs:
      'Lo vendido que todavía no se entregó, producto por producto y ordenado por lo que hay que hacer. Está en Ventas → Pendiente de entregar. Es para consultar: las notas de entrega se hacen desde cada pedido.',
    pasos: [
      'Arriba hay tres tarjetas: «Pedir al proveedor» (se vendió y no hay stock ni compra que lo cubra), «Esperando al proveedor» (ya está comprado) y «Listo para entregar» (hay stock). Tocá una para ver sólo esos productos, y tocala de nuevo para volver a ver todo.',
      'Cada renglón dice qué hacer: «Pedí N», «Llegan N» o «Entregá N ya». También dice para qué cliente es y hace cuánto espera. Lo que espera hace 30 días o más se marca en rojo, y lo que más espera sale primero.',
      'Tocá un producto para ver los pedidos de donde sale: cuánto se vendió, cuánto se entregó, cuánto falta y el «Stock disponible hoy».',
      'Para entregar, tocá el número del pedido. En el pedido, «Generar nota de entrega».',
      'Con «Pedidos desde» elegís cuánto tiempo atrás mirar («3 meses», «6 meses», «1 año» o «Todo»). El buscador encuentra por producto, cliente o número de pedido.',
    ],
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
    queEs:
      'Una factura de venta. Se genera desde el pedido y acá no se editan sus líneas. El comprobante fiscal lo emite AFIP a través de Tango: mientras no tenga ese número, la factura existe sólo en el ERP y su número es interno. Puede estar en Borrador, Emitida, Cobrada o Anulada.',
    pasos: [
      'En borrador: emití la factura en Tango y después tocá «Cargar número fiscal». Escribí el «Número fiscal» tal como figura en el comprobante (por ejemplo A-0001-00001234), revisá la «Fecha de emisión» y tocá «Marcar emitida». Deja de ser un borrador.',
      'Cuando el cliente paga: «Marcar cobrada». El pedido queda como pagado.',
      'Si el borrador se hizo por error: «Anular borrador». Se borra y el pedido vuelve a quedar para facturar. Una factura ya emitida no se anula acá: lleva nota de crédito.',
      '«Ver / Imprimir» muestra la factura para imprimir. En «Datos de la factura», «Pedido de origen» lleva al pedido del que salió.',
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
    queEs:
      'La lista de los proveedores, es decir, a quiénes les comprás. Está en Compras → Proveedores. La ven sólo los administradores y los empleados.',
    pasos: [
      'Para buscar uno, escribí en el buscador la razón social, el nombre comercial, la referencia o el email. Al lado podés elegir «Activos» o «Inactivos».',
      'Los proveedores dados de baja no aparecen en la lista. Para verlos, marcá «Incluir dados de baja». «Sólo los marcados para revisión» deja solamente los que tienen alguna observación.',
      'Para cargar uno nuevo, tocá «+ Nuevo proveedor».',
      'Tocá un proveedor para abrir su ficha. Desde ahí, «Nuevo pedido a este proveedor» arma un pedido de compra para él.',
      '«Exportar a CSV» baja lo que muestran los filtros. Si marcaste algunos proveedores, el botón pasa a decir «Exportar N a CSV» y baja sólo esos.',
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
      'La mercadería que te llegó de los proveedores. El stock entra cuando se confirma la nota. Estas notas no se crean acá: salen de un pedido de compra confirmado. Está en Compras → Notas de entrega de proveedor, sólo para administradores y empleados.',
    pasos: [
      'Para hacer una: abrí el pedido de compra confirmado y tocá «Recibir todo» si llegó todo, o «Recibir una parte» para cargar las cantidades.',
      'Para encontrar una: buscá por número (NTEP…) o filtrá por proveedor, por estado («Borradores» o «Confirmadas») y por fecha («Desde» y «Hasta»). Si la empresa tiene más de un depósito, también podés filtrar por depósito.',
      'Una nota en borrador todavía no movió stock. Una confirmada ya sumó el stock.',
      'Para borrar: marcá las notas y tocá «Eliminar N». Sólo se borran las que están en borrador, porque una confirmada ya movió stock.',
      '«Exportar a CSV» baja la lista sin importes, porque estas notas no tienen precios.',
    ],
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
    queEs:
      'Lo que llegó de un proveedor en una entrega. Mientras está en borrador se puede corregir y todavía no movió stock. Una vez confirmada, suma el stock y ya no se puede editar ni borrar.',
    pasos: [
      'En borrador: «Editar» deja cambiar el depósito, la «Fecha en que llegó», el número de la «Nota de entrega del proveedor» (el papel que trajo, es opcional), las notas y las cantidades. «Recibir todo lo pendiente» completa todas las líneas con lo que falta. Después, «Guardar cambios». No se puede anotar más de lo que falta recibir del pedido.',
      'Las cantidades de un borrador no quedan reservadas: si antes se confirma otra nota de las mismas líneas, ésta va a fallar por recibir más de lo pedido.',
      'Para que entre el stock: «Confirmar nota de entrega» y después «Confirmar y sumar stock». Desde ese momento queda congelada: no vuelve a borrador ni se borra.',
      'Si llegó algo comprado para una venta, aparece el aviso «Ya se puede entregar» con los pedidos de los clientes. Abrí cada pedido y hacé su nota de entrega.',
      'Para seguir con la compra, usá el botón del paso siguiente, por ejemplo «Facturar lo recibido». «Imprimir» sale sin importes.',
      'Si se cargó mal: en borrador, «Borrar borrador». Si ya está confirmada, «Anular nota de entrega», con un motivo: descuenta del stock lo que sumó. No se puede anular si la mercadería ya salió, ni si está en una factura de proveedor sin anular (primero hay que anular esa factura). Una vez anulada, «Eliminar» la saca de la lista.',
    ],
  },
  {
    ruta: '/compras/pendiente-recibir',
    titulo: 'Pendiente de recibir',
    queEs:
      'Lo que les pediste a los proveedores y todavía no llegó, producto por producto: cuánto es para ventas (ya hay un cliente esperando), cuánto es para stock y cuándo llega. Está en Compras → Pendiente de recibir, sólo para administradores y empleados. Es para consultar: acá no se registra nada ni se mueve stock.',
    pasos: [
      'Arriba elegí desde cuándo mirar los pedidos en «Pedidos desde»: «3 meses», «6 meses», «1 año» o «Todo». Para encontrar un producto, buscalo por referencia o nombre.',
      'Las tarjetas de arriba sirven de filtro: «productos atrasados», «u. esperadas por clientes» y «productos sin fecha de llegada». Tocá una para filtrar y tocala de nuevo para sacar el filtro.',
      'Los colores de la barra de cada producto: «Recibido», «Por recibir · para ventas», «Por recibir · para stock» y, en rojo, «Atrasado» (la fecha de llegada estimada ya pasó).',
      'Tocá un producto para ver de qué pedidos de compra viene, con el proveedor, la fecha de llegada y cuánto falta.',
      'Para registrar lo que llegó, tocá el número del pedido. Se abre el pedido de compra y ahí usás «Recibir todo» o «Recibir una parte».',
    ],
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
      'Las máquinas de los clientes que entran a mantenimiento, cada una con su referencia, su número de serie y su historia. Está en Más → Mantenimiento → Equipos, y la ven los administradores y los empleados.',
    pasos: [
      'Para encontrar un equipo: escribí en el buscador la serie, la referencia, la etiqueta, la marca o el modelo, o filtrá con los desplegables («Todos los clientes», marcas, modelos, tipos y «Estado del equipo»). También podés buscar dentro de una columna con la cajita «Buscar» que tiene debajo.',
      'Los atajos de arriba de la tabla («Todos», «Con serie», «Sin serie», «Sin cliente») y los del estado de servicio («En espera», «Cotiz. pendiente», «En servicio», «OK») filtran de un toque. Si tocás otra vez un atajo de estado que ya está prendido, se apaga.',
      'Tocá una fila para ver la «Ficha rápida» al costado. Desde ahí, «Abrir ficha» lleva a la ficha completa y «Ver historial» al historial anterior (STEL) del equipo, cuando lo tiene.',
      'Para cargar uno: «Nuevo equipo». Para abrirle un trabajo: «Servicio» en su fila, «Nuevo servicio» en la ficha rápida o «Nueva orden» en su ficha completa; el equipo ya viene elegido.',
      '«Exportar a CSV» y «Etiquetas QR» toman los equipos que muestran los filtros, no sólo la página que se ve. En las etiquetas elegís las «Copias por equipo» (1, 2, 3, 4 o 6). Escaneada con el celular, cada etiqueta abre la ficha del equipo, y para eso hay que tener la sesión iniciada en el sistema.',
    ],
  },
  {
    ruta: '/mantenimiento/activos/nuevo',
    titulo: 'Nuevo equipo',
    queEs:
      'El alta de una máquina de un cliente para seguir sus servicios. Se entra con «Nuevo equipo» desde Más → Mantenimiento → Equipos, y sólo pueden cargarlos los administradores y los empleados.',
    pasos: [
      'La «Referencia» (EQ00001, EQ00002…) la pone el sistema al guardar: no se escribe.',
      'Completá lo que tengas: «Número de serie», «Etiqueta interna», «Marca», «Modelo» y «Tipo de equipo». Ninguno es obligatorio. Si el número de serie ya existe en otro equipo, aparece un aviso con esos equipos, pero se puede guardar igual.',
      'Si la herramienta está en el catálogo, tocá «Elegir del catálogo» y buscala por SKU, nombre o marca. Es opcional, y marca, modelo y tipo no se completan solos: se escriben como dice la chapa del equipo.',
      'En «Dueño actual (opcional)» buscá el cliente. Puede quedar vacío y cambiarse después; cambiarlo no modifica las órdenes ya creadas.',
      'Si corresponde, cargá «Garantía desde», «Garantía hasta» (no puede ser anterior al comienzo), marcá «Bajo contrato de mantenimiento» y agregá «Notas».',
      'Tocá «Crear equipo». Te lleva a la ficha del equipo nuevo.',
    ],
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
    queEs:
      'Abrir el trabajo sobre un equipo que entró al taller, con todo lo del diagnóstico de ingreso. Se entra con «Nueva orden» desde Más → Mantenimiento → Órdenes de servicio o desde un equipo, y sólo pueden crearlas los administradores y los empleados.',
    pasos: [
      'En «Equipo» buscá por referencia (EQ000…), número de serie o etiqueta. Si no existe, cargalo antes en «Equipos». Si venís desde un equipo, ya viene elegido.',
      '«Cliente de la orden» es obligatorio y se completa con el dueño actual del equipo. Revisalo bien: después de crear la orden no se puede cambiar. Si el equipo no tiene dueño, elegilo a mano.',
      'En «Datos de ingreso» son obligatorios «Fecha de ingreso» (viene con la fecha de hoy) y «Tipo de servicio» (Correctivo, Preventivo, Revisión general, Calibración o Garantía). «Técnico / responsable», «Aprietes al ingresar», «Condición visual» y «Motivo de ingreso» se pueden dejar vacíos.',
      'En «Fotos del ingreso» usá «Sacar foto», «Grabar video» (hasta 2 minutos) o «Adjuntar imagen o video»: imágenes de hasta 20 MB y videos de hasta 1 GB. Si YouTube no está conectado, sólo se guardan las fotos.',
      'En «Diagnóstico de partes — estado al ingreso» marcá cada parte con OK, NOK o N/A según cómo llegó. Es opcional y se puede completar después desde la orden. Si tocás de nuevo la opción elegida, se desmarca. Abajo van las «Observaciones de diagnóstico».',
      'Tocá «Crear orden». La orden nace abierta y en diagnóstico, y te lleva a ella.',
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
      'Juntan las órdenes de un mismo cliente en un solo presupuesto: se manda en un PDF, se aprueba o se rechaza de una vez y genera un solo pedido de venta, con un capítulo por equipo. Está en Más → Mantenimiento → Lotes de cotización, y la ven los administradores y los empleados.',
    pasos: [
      'Tocá «Nuevo lote» y buscá el cliente en «Cliente».',
      'Aparecen las órdenes de ese cliente que están abiertas, con la cotización pendiente y fuera de otro lote, cada una con su total o «sin cotizar». Marcá las que entran.',
      'Tocá «Crear el lote con …» (hace falta al menos una orden). Te lleva al lote.',
      'Dentro del lote podés sumar más con «Agregar órdenes», mandarlo con «Enviar por mail», y después «Aprobar el lote» o «Rechazar el lote». Una vez aprobado, «Generar pedido de venta» arma un solo pedido en borrador.',
      'La tabla muestra cada lote con su cliente, cantidad de equipos, total, estado y fecha. Tocá el número para abrirlo.',
    ],
  },
  {
    ruta: '/mantenimiento/historico',
    titulo: 'Histórico',
    queEs:
      'Todas las órdenes de servicio en una tabla, para consultar qué se le hizo a cada equipo. Está en Más → Mantenimiento → Histórico, y la ven los administradores y los empleados.',
    pasos: [
      'Cada renglón es una orden: número, equipo, fecha, tipo de servicio, técnico, el estado de carcasa, tornillos, embrague y firmware al diagnóstico (OK, NOK o N/A), aprietes, Cp y Cpk del torque, horas de trabajo y estado.',
      'Por defecto aparecen todas, también las abiertas. Para ver sólo los servicios terminados, marcá «Sólo cerradas».',
      'Tocá el número para abrir la orden, o la referencia del equipo para ir a su ficha.',
      '«Exportar a CSV» baja lo que se está viendo, con el número de serie y el cliente agregados.',
      'Cp y Cpk dicen «N/D» cuando la orden no tiene mediciones de torque.',
    ],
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
      'Los mails que entran a tu Gmail conectado los lee la IA mientras tenés el ERP abierto. Si piden precio, aparece arriba «pedido de cotización para revisar»: abrilo, compará con el mail y tocá «Revisar y crear». No crea ni manda nada sola. En la casilla de la empresa todavía no lee.',
    ],
  },
  {
    ruta: '/whatsapp',
    titulo: 'WhatsApp',
    queEs:
      'Las conversaciones del número de WhatsApp de la empresa, con los datos del cliente al lado. Está en Más → WhatsApp y la ven el Administrador, el Empleado y el Vendedor; el vendedor ve sólo las conversaciones que tiene asignadas.',
    pasos: [
      'Elegí una conversación de la izquierda para leerla. Arriba filtrás: «Todos», «No leídos», «Sin asignar» o «Míos».',
      'Para contestar, escribí abajo y tocá «Enviar» (Enter también manda; Shift+Enter hace otro renglón). WhatsApp deja escribir libremente sólo durante 24 horas desde el último mensaje del cliente: si dice «Ventana cerrada», no se puede escribir en esa conversación.',
      'A la derecha, la pestaña «Contacto» muestra el cliente vinculado, con «Abrir cliente», «Ver cotizaciones» y «Ver pedidos». Si dice «Sin vincular», el número no coincide con un solo cliente y no se vincula solo.',
      'Para hacerte cargo: «Asignarme»; para soltarla: «Quitar asignación». Asignar lo pueden hacer el Administrador y el Empleado.',
      'La pestaña «IA» arma un resumen con «Generar resumen» (o «Actualizar resumen») y lista los pendientes que encontró; cada uno se cierra con «Resolver» o «Descartar».',
      'El botón «Informes» de arriba lleva a los informes de las conversaciones.',
    ],
  },
  {
    ruta: '/chat',
    titulo: 'Chat',
    queEs:
      'Mensajes entre la gente de la empresa; no sale hacia clientes. Está en Más → Chat y lo usan el Administrador, el Empleado, el Vendedor y el Técnico.',
    pasos: [
      'A la izquierda están todas las personas del equipo, hayas hablado con ellas o no. Tocá una para abrir la conversación.',
      'Escribí en «Escribí un mensaje…» y tocá «Enviar». Enter manda; Shift+Enter hace otro renglón.',
      'El número al lado de un nombre son los mensajes sin leer. Debajo del nombre de la persona abierta se ve cuándo se conectó por última vez.',
      'Los mensajes no se pueden editar ni borrar.',
      'Si aparece «La actualización en vivo se desconectó», tocá «Reconectar»: hasta entonces los mensajes nuevos no aparecen solos.',
    ],
  },

  // ── Análisis y web ──────────────────────────────────────────────────────
  {
    ruta: '/informes',
    titulo: 'Informes',
    queEs:
      'Cómo viene la actividad comercial y el stock: lo cotizado, lo pedido y lo entregado de cada mes, comparado con el mes anterior, rankings y movimientos de stock. Está en Informes y la ven el Administrador y el Empleado.',
    pasos: [
      'Arriba elegís la pestaña: «Comercial», «Clientes» o «Stock».',
      'En «Comercial» elegí el «Mes» («Mes en curso» vuelve al actual) y la moneda. Cada moneda se muestra por separado: nunca se suman ni se convierten.',
      'Los cuadros «Cotizado», «Pedidos» y «Entregado» muestran el total y la diferencia con el mes anterior; «Ver los … documentos» abre exactamente los documentos que forman ese número.',
      'En «Rankings» elegís «Clientes» o «Productos», qué «Documentos» contar y el período.',
      'Para llevarlo a Excel: elegí qué bajar en «Exportar» y tocá «CSV». El ranking se baja con «Exportar ranking completo (CSV)».',
      '«Actualizar» vuelve a leer todo. Informes sólo muestra: no corrige nada.',
    ],
  },
  {
    ruta: '/web',
    titulo: 'Web',
    queEs:
      'Las métricas del sitio público: visitas, visitantes, consultas recibidas y pendientes. Está en Más → Web → Métricas, junto a «Consultas del sitio» y «Visibilidad». La ven el Administrador y el Empleado, y sólo aparece en las empresas que tienen sitio público.',
    pasos: [
      'Elegí el período arriba: «7 días», «30 días» o «90 días».',
      'Los cuadros muestran «Visitas», «Visitantes únicos», «Consultas recibidas» y «Consultas pendientes».',
      'Abajo: «Visitas y consultas por día», «Páginas más vistas» y «Productos más pedidos» (los que más se pidieron para cotizar en el sitio).',
      'Para contestar las consultas, andá a «Consultas del sitio»; para elegir qué productos se muestran, a «Visibilidad».',
    ],
  },
  {
    ruta: '/web/visibilidad',
    titulo: 'Visibilidad',
    queEs:
      'Qué productos ven los clientes en el sitio público y qué foto de portada tiene cada categoría. Está en Más → Web → Visibilidad y la ven el Administrador y el Empleado. Ocultar no borra: el producto sigue en el catálogo del ERP.',
    pasos: [
      'Para un producto puntual: en «Buscar un producto» escribí al menos dos letras de la referencia o el nombre, y tildá o destildá la casilla. Al lado dice «En la web» u «Oculto».',
      'Para una categoría entera: en «Por categoría», «Mostrar todo» u «Ocultar todo». La columna «En la web» dice cuántos se ven sobre el total.',
      'Para cambiar la foto de portada de una categoría: «Modificar foto» y elegí un producto de la categoría (su foto pasa a ser la portada), o «Subir una imagen propia». «Quitar la foto» la saca.',
    ],
  },

  // ── Configuración ───────────────────────────────────────────────────────
  {
    ruta: '/configuracion/empresa',
    titulo: 'Datos de la empresa',
    queEs:
      'Los datos que salen en los documentos impresos: nombre, CUIT, dirección, contacto, color y logo. Está en Configuración → Empresa. La ven el Administrador y el Empleado, pero sólo el administrador puede cambiarla: el empleado la ve como «Sólo lectura».',
    pasos: [
      'Es lo primero que conviene completar en una empresa nueva.',
      'Completá «Nombre comercial» (obligatorio), «Razón social», «CUIT / NIF», «Email», «Teléfono», «Sitio web» y «Dirección completa» (calle, ciudad, código postal, provincia y país en un solo campo). Después tocá «Guardar cambios»; «Deshacer cambios» vuelve atrás lo que no guardaste.',
      'Logo: «Subir logo» (o «Reemplazar logo») y después «Guardar logo». PNG, JPEG o WEBP, hasta 2 MB. Sale en el encabezado y en cotizaciones, pedidos y notas de entrega. «Quitar logo» lo borra.',
      'La clave interna, la moneda base y el estado no se cambian desde acá.',
      'Si otra persona guardó mientras editabas, no se pisa nada: tocá «Descartar mis cambios y recargar» y volvé a cargar lo tuyo.',
    ],
  },
  {
    ruta: '/configuracion/usuarios',
    titulo: 'Usuarios',
    queEs:
      'Quién entra al sistema y con qué rol. Está en Configuración → Usuarios, y la ve cualquier administrador de la empresa.',
    pasos: [
      'Para sumar a alguien: tocá «Invitar usuario», escribí su email (el nombre es opcional), elegí su «Rol en» la empresa y tocá «Invitar». Le llega un mail para entrar.',
      'Los roles son: Administrador (todo, incluida la configuración), Empleado, Vendedor y Técnico.',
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
    queEs:
      'Las opciones del desplegable de forma de pago. Hay dos listas: «Ventas» (cotizaciones y pedidos de venta) y «Compras» (proveedores y pedidos de compra). Está en Configuración → Formas de pago y la ven el Administrador y el Empleado.',
    pasos: [
      'Elegí la lista arriba: «Ventas» o «Compras».',
      'Para agregar una: «Nueva forma de pago», escribí el nombre (por ejemplo «30 días») y «Crear». Pueden hacerlo el Administrador y el Empleado.',
      'Renombrar, desactivar y eliminar es sólo del administrador: «Renombrar», «Desactivar» (deja de ofrecerse y se puede «Reactivar» después) o «Eliminar» (desaparece de la lista).',
      'Los documentos guardan el texto, así que renombrar o eliminar no cambia los documentos ya hechos. La columna «En documentos» dice cuántas veces se usó; si se usó mucho, conviene desactivarla en vez de eliminarla.',
    ],
  },
  {
    ruta: '/configuracion/borrados',
    titulo: 'Borrados',
    queEs:
      'Todo lo que se borró o se dio de baja en la empresa: qué, cuándo, quién, por qué y una copia de lo que decía. Está en Configuración → Borrados y la ven el Administrador y el Empleado. Es de sólo lectura.',
    pasos: [
      'Buscá por número, nombre o motivo, o elegí en «Tipo» qué clase de cosa buscás («Todo» muestra todo).',
      'Cada renglón dice «Cuándo», «Qué», la «Acción» («Borrado» o «Baja»), «Quién» y «Por qué».',
      '«Ver lo que decía» muestra la copia de cómo estaba antes de borrarse.',
      'No hay botón para recuperar: si se borró por error, usá esa copia para cargarlo de nuevo a mano. El registro no se puede editar ni borrar.',
    ],
  },  {
    ruta: '/configuracion/agentes',
    titulo: 'Agentes',
    queEs:
      'Lo que los agentes de cada persona (ChatGPT, Grok, Muse o el Asistente) pidieron e hicieron en la empresa. Cuando el agente de alguien que no es administrador quiere mandar un documento o un WhatsApp, cambiar un estado, un precio o el stock, o facturar, no lo hace solo: queda acá esperando el OK. Está en Configuración → Agentes y la ven sólo los administradores.',
    pasos: [
      'En «Por aprobar» está cada pedido con su número, qué quiere hacer, quién lo pidió y desde dónde. «Ver los datos completos» muestra exactamente lo que se va a ejecutar.',
      '«Aprobar» lo hace en el acto, con tu usuario, y te dice si salió bien o falló. «Rechazar…» pide un motivo (opcional) y lo descarta: no se hace nada.',
      'Si otro administrador ya lo decidió, la pantalla avisa y se actualiza.',
      '«Historial» muestra cada pedido al Asistente: quién lo hizo, cuándo, qué dijo, qué acciones hizo y qué contestó. Se busca por texto y se filtra por persona. Si la respuesta usó un correo personal, sólo la ve su dueño.',
      '«Ya decididas» muestra lo aprobado, lo rechazado y lo que falló, con quién lo decidió y cuándo.',
      '«Registro» lista cada cosa que hizo un agente: cuándo, quién, desde dónde, qué y cómo salió. Es de sólo lectura: nadie lo puede editar ni borrar.',
      'La persona que pidió algo no necesita entrar acá: le pregunta a su agente cómo quedaron sus aprobaciones.',
    ],
  },

  {
    ruta: '/configuracion/modulos',
    titulo: 'Módulos',
    queEs:
      'Qué secciones tiene la empresa en la que estás (Compras, Mantenimiento, WhatsApp, Informes…). Inicio, catálogo, clientes, cotizaciones y configuración están siempre. Sólo la ve un administrador general, en Configuración → Módulos: ser administrador de una empresa no alcanza.',
    pasos: [
      '«Todos los módulos» deja todo prendido, incluidos los módulos que se agreguen más adelante.',
      'Para elegir uno por uno, destildá «Todos los módulos» y marcá los que van en «Módulos habilitados».',
      '«Usar los de distribuidor» marca los que trae un distribuidor nuevo: «Pedidos y entregas» y «Emails».',
      'Tocá «Guardar». Lo que se apaga desaparece del menú y el sistema no deja usarlo.',
    ],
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
 * El Asistente las tiene todas. `busca` es lo que se busca en el texto de la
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
