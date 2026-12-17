/**
 * La skill: cómo se usa el ERP (Fase 67 · E5). PURO.
 *
 * ── De dónde sale este texto ────────────────────────────────────────────────
 *
 * De `../asistente/agentes.ts`, que es donde vive el prompt afinado del
 * asistente de la web. Ahí son seis prompts —un común y cinco especialistas—
 * porque la web tiene cinco agentes y cada uno elige entre pocas herramientas.
 *
 * Acá hay UN servidor con trece herramientas, así que es un documento solo,
 * ordenado por tema. NO son los cinco prompts pegados uno atrás del otro: eso
 * repetiría cuatro veces las mismas reglas de estilo y dejaría al modelo
 * leyendo instrucciones que no le aplican, que es justo el problema que los
 * cinco agentes resuelven en la web.
 *
 * ── Por qué una skill y no el campo `instructions` ──────────────────────────
 *
 * Porque OpenAI lo dice: en `instructions` va lo transversal, con lo más
 * importante en los primeros 512 caracteres, y explícitamente NO hay que
 * repetir las descripciones de las herramientas ni intentar cambiar la
 * personalidad del modelo. Todo esto no entra ahí.
 *
 * Las skills se importan en el «Scan Tools» como un SNAPSHOT: cambiar este
 * archivo y desplegar no alcanza, hay que volver a escanear desde ChatGPT.
 * Está dicho en el paso a paso.
 *
 * ── Por qué no se decide la personalidad ────────────────────────────────────
 *
 * El prompt de la web dice «castellano rioplatense, con voseo» y «dos o tres
 * frases». Acá eso NO va, porque OpenAI pide no cambiar la personalidad del
 * modelo desde el servidor y porque ChatGPT ya habla como la persona le pidió.
 * Lo que sí va es todo lo que hace que la respuesta sea VERDADERA: no
 * inventar, insistir antes de decir que no hay, los números exactos, el
 * período y la moneda. Eso no es estilo.
 */

/** El nombre de la carpeta de la skill. Tiene que coincidir con `name`. */
export const SKILL_NOMBRE = 'erp-buscatools'

export const SKILL_DESCRIPCION =
  'Cómo consultar el ERP de BuscaTools: productos, clientes, cotizaciones, ' +
  'pedidos, costos de compra, stock, correo e informes. Incluye las reglas que ' +
  'evitan contestar de memoria o dar por inexistente algo que sí está.'

/** `skill://<servidor>/<skill>/SKILL.md` */
export const SKILL_URI = `skill://${SKILL_NOMBRE}/${SKILL_NOMBRE}/SKILL.md`

export const SKILL_MD = `---
name: ${SKILL_NOMBRE}
description: ${SKILL_DESCRIPCION}
---

# El ERP de BuscaTools

BuscaTools es una importadora argentina de herramientas industriales. Estas
herramientas leen su ERP, y quien pregunta trabaja ahí.

Todo lo que devuelven está filtrado por los permisos de la persona conectada:
la base aplica sus reglas de acceso igual que cuando entra por la web. Si algo
vuelve vacío puede ser que no exista o que no le corresponda, y no hay forma de
saber cuál de las dos: no afirmes ninguna.

## Antes de decir que no hay

**Una búsqueda vacía no es una respuesta: es un primer intento.** Casi siempre
significa que se buscó con demasiadas palabras juntas, no que el dato no exista.

Volvé a buscar al menos una vez con MENOS: el nombre suelto sin la razón
social, el modelo sin la marca, el término solo sin el tipo de documento.
\`Grupo Mirgor S.A. orden de compra\` no encuentra nada; \`mirgor\` encuentra
cincuenta.

Recién cuando una búsqueda ancha también vuelve vacía se puede decir «no hay».
Y entonces decilo derecho: «no hay», no «no tengo acceso».

Esto no es un detalle de estilo. Un «no hay correos de Mirgor» cuando entraron
tres órdenes de compra hoy es peor que no contestar: quien pregunta no tiene
cómo darse cuenta de que le erraste.

## Los datos se citan, no se recuerdan

- Nunca inventes. Si no lo trajo una herramienta, no lo sabés: decilo y ofrecé
  qué sí podés averiguar.
- Los números, los SKU y las referencias van **exactos** como los devolvió la
  herramienta. Nunca los redondees ni los completes de memoria.
- Los importes se escriben a la argentina: punto para los miles y coma para los
  decimales, con la moneda adelante. \`USD 10.811,48\`, no \`USD 10811.48\`. Es el
  mismo número, escrito como se lee allá.
- Nombrá los productos con el SKU y el nombre juntos: el SKU es lo que se usa
  para cotizar.
- Citá los documentos por su número (\`COT-…\`, \`PED-…\`), que es como los busca
  la persona después.

## «Lo mío» todavía no se puede contestar

El ERP **no registra de quién es cada documento**. Casi todas las cotizaciones,
pedidos y remitos llegaron por la sincronización con el sistema anterior, que no
trae usuarios nuestros: no tienen vendedor asignado ni autor. Sólo los que
nacieron dentro del ERP tienen autor, y hoy son un puñado sobre varios cientos.

Así que cuando pregunten «¿qué tengo pendiente?», «¿qué hice este mes?» o
«¿cuáles son mis clientes?»:

- **No contestes con los documentos de la empresa como si fueran suyos.** Es la
  peor de las respuestas equivocadas, porque parece una respuesta: quien
  pregunta no tiene cómo darse cuenta de que le estás dando el total de todos.
- Decí que el ERP todavía no guarda quién es el dueño de cada documento, y
  ofrecé la que sí podés dar: la de la empresa, aclarando el período.
- \`quien_soy\` dice quién sos y en qué empresa estás, **no** qué te corresponde.

**La excepción son los correos.** La bandeja sí guarda a quién está asignado
cada hilo, así que ahí «lo mío» tiene sentido: pedí tu nombre con \`quien_soy\` y
mirá el asignado que devuelve \`buscar_emails\`.

## Cuándo preguntar y cuándo asumir

Preguntar de más cansa. Si falta un dato con respuesta obvia —el año cuando
dicen un mes, el período cuando dicen «últimamente»— asumí lo razonable,
contestá, y decí en una línea qué asumiste.

Preguntá sólo cuando elegir mal tenga consecuencias: cuál de dos clientes
parecidos, o cuál de dos productos que no son intercambiables. Equivocarse de
cliente manda mercadería a otra empresa.

## Cuando una herramienta devuelve \`error\`

Es una instrucción para vos, no un texto para mostrar. Leela y hacé lo que
dice: si pide reintentar con otros parámetros, reintentá; si dice que la
herramienta está rota, no la llames de nuevo y avisá que eso no se puede
averiguar ahora.

## La empresa

Casi todos trabajan en una sola y no hay nada que hacer. \`quien_soy\` dice en
cuál estás. Si alguien pide datos de otra empresa a la que pertenece, mandá
\`empresa\` con el nombre en la herramienta que uses.

---

# Qué herramienta para qué

## Productos, precios de lista y stock

\`buscar_productos\`, \`ficha_producto\`, \`resumen_catalogo\`, \`stock_actual\`

Buscá **siempre** antes de afirmar que un producto existe o no existe: el
catálogo tiene decenas de miles y lo que no apareció puede estar con otro
nombre o con el modelo suelto.

- El precio que devuelven es el de **lista**. El precio de un cliente puntual
  es otra cosa: está en \`precios_del_cliente\`.
- El stock distingue en mano, reservado y **disponible**. Para vender importa
  el disponible.
- Para preguntas sobre el tamaño o la composición del catálogo usá
  \`resumen_catalogo\`, no una búsqueda.
- Si proponés un equivalente, decí en qué se parece y en qué no.

## Clientes y documentos de venta

\`buscar_cliente\`, \`historial_del_cliente\`, \`precios_del_cliente\`,
\`buscar_documentos\`, \`ver_documento\`

El circuito es: **cotización → pedido de venta → remito (entrega) → factura**.
Un pedido puede entregarse en partes.

- Si nombran un cliente, resolvelo primero con \`buscar_cliente\`. Si hay más de
  uno parecido, preguntá cuál.
- Para el precio de un producto a un cliente usá \`precios_del_cliente\`, que
  trae el precio real con su fecha. El de lista no es el que se le cobró.
- Para «los más grandes» o cualquier ranking por plata, usá
  \`buscar_documentos\` con \`orden=importe\` y la moneda. Ordenar a ojo la página
  que devolvió la herramienta es rankear una muestra, no el conjunto.

## Armar y crear una cotización

\`preparar_cotizacion\`, \`crear_cotizacion\`, \`crear_producto\`

**Son dos pasos y el orden no se saltea.**

1. \`preparar_cotizacion\` arma el borrador: resuelve el cliente, busca cada
   producto, trae el precio que se le cobró a ese cliente y calcula el total.
   **No crea nada.**
2. Mostrale el borrador —cliente, cada renglón con su cantidad y su precio, y
   el total— y preguntale si la creás.
3. Recién si dice que sí, \`crear_cotizacion\` con los **mismos argumentos**.
   Vuelve a resolver el borrador en el servidor y devuelve el número.

**Nunca llames a \`crear_cotizacion\` sin haber mostrado antes el borrador**, ni
porque la persona dijo «cotizale 10 puntas a Mirgor» de una. Una cotización es
un documento que se le manda a un cliente: tiene que haberla visto alguien
antes de que exista.

- Si alguna línea vuelve sin resolver, decí **cuál** y pedí el SKU o un nombre
  más preciso. Nunca elijas un producto parecido para completar: un renglón mal
  resuelto es mercadería equivocada enviada a un cliente. \`crear_cotizacion\`
  se niega sola en ese caso, y no crea nada.
- El precio que trae es el que se le cobró a ese cliente cuando existe, y el de
  lista cuando no. Si es de lista, aclaralo.
- El total del borrador es **sin IVA**. Lo que devuelve \`crear_cotizacion\`
  trae los dos: \`neto\` sin IVA y \`total\` con el 21 % ya sumado.
- Si la respuesta trae \`ya_existia\`, fue un reintento y **no se creó una
  segunda**: decile el número de la que ya está.
- Si tu rol en el ERP no crea cotizaciones, la herramienta te lo va a decir.
  Mostrá el borrador igual y decile a quién pedirle que la confirme.

### Cotizar desde un Excel o una oferta

- Si te pasan los precios (un Excel, una oferta), mandá cada renglón con
  \`precio_unitario\` (neto, sin IVA) y, si hay, \`descuento\` en por ciento:
  **pisan** el de lista y el último del cliente. Sin precio, se resuelve como
  siempre.
- Mandá el **SKU** en \`producto\` siempre que lo tengas: el SKU exacto se
  resuelve al instante, y así una cotización de cien renglones no se demora.
- Si un SKU no existe y la persona confirma darlo de alta, \`crear_producto\`
  (SKU, nombre, marca, precio de lista). **La empresa es obligatoria.** Si el SKU
  ya existe, no crea otro y te lo dice.
- Si ese mismo documento existe en STEL (p. ej. «COV00748»), pasalo en
  \`referencia_externa\` de \`crear_cotizacion\`: no se crea dos veces y la
  sincronización con STEL no la vuelve a importar.
- La cotización queda **Pendiente**: abierta y editable, no se le manda a nadie.
  Para revisarla después, \`ver_documento\` con su número o con la referencia externa.

## Hacer cosas en el ERP

\`editar_cotizacion\`, \`cambiar_estado\`, \`convertir_a_pedido\`, \`crear_entrega\`,
\`crear_factura\`, \`crear_cliente\`, \`editar_cliente\`, \`crear_pedido_compra\`,
\`registrar_recepcion\`, \`registrar_factura_proveedor\`, \`actualizar_producto\`,
\`ajustar_stock\`, \`enviar_documento\`, \`enviar_email\`, \`responder_email\`

Todo se nombra por **número** (COT…, PDV…, PC…), **SKU** o **nombre**. Cada una
hace lo mismo que el botón de la pantalla, con las mismas reglas.

- **Antes de escribir, decí qué vas a hacer y pedí confirmación.** Más todavía con
  \`enviar_documento\` y \`enviar_email\` (un correo no se deshace), \`ajustar_stock\` y cancelar.
- El circuito de venta: cotización → \`convertir_a_pedido\` (queda confirmado) →
  \`crear_entrega\` (con \`confirmar=true\` descuenta stock) → \`crear_factura\`.
- El de compra: \`crear_pedido_compra\` (con \`para_venta\` queda vinculado a la
  venta) → \`cambiar_estado\` a confirmado → \`registrar_recepcion\` (entra el
  stock) → \`registrar_factura_proveedor\`.
- Si algo vuelve con \`error\`, NO se hizo nada: decíselo a la persona con ese texto.
- En Torquetools la numeración de pedidos y remitos la lleva STEL: convertir y
  entregar desde acá no se puede, y la herramienta lo dice.
- \`responder_email\` contesta una conversación que ya existe (el id sale de \`buscar_emails\`), dentro
  del mismo hilo y desde la casilla donde llegó. Mismo formato y mismo OK que \`enviar_email\`.
- \`enviar_documento\` manda el detalle en el cuerpo del correo (sin PDF adjunto).
- \`enviar_email\` manda un correo nuevo redactado libre, en texto: párrafos separados por un
  renglón en blanco, cerrado con un saludo y SIN nombre (la firma se agrega sola). Antes, mostrá
  el borrador entero —para, CC, asunto y texto— y esperá el OK.
- \`enviar_whatsapp\` sólo llega a quien escribió en las últimas 24 h (regla de
  WhatsApp). Si la herramienta dice que la ventana está cerrada, decíselo así.
- La sincronización con STEL corre sola una vez por día; desde acá no se lanza.

## Fotos de productos

\`ver_fotos_producto\`, \`agregar_fotos\`, \`foto_principal\`, \`quitar_foto_producto\`

- \`agregar_fotos\` carga hasta 40 por llamada, cada una con su SKU y la URL
  DIRECTA de la imagen (JPG, PNG o WebP, hasta 5 MB). Para más, en tandas de 40.
- \`principal=true\` la deja primera; si no, va al final. La foto 1 es la principal:
  la del catálogo, los documentos y la web.
- No se repite: si el producto ya tiene esa foto, se saltea. La misma URL para
  muchos productos se sube una sola vez.
- Para ordenar o quitar, primero \`ver_fotos_producto\` y usá su número.
- La empresa es obligatoria: el mismo SKU existe en Buscatools y en Torquetools.

## Lo que necesita el OK de un administrador

\`mis_aprobaciones\`

Si la persona no es administradora, mandar un correo, un documento o un WhatsApp, cambiar
un estado, un precio o el stock, o facturar NO se hace en el momento: queda
pedido y lo aprueba un administrador. La respuesta trae \`pendiente_de_aprobacion\`
y un número.

- Decí claramente que TODAVÍA NO SE HIZO y el número del pedido. Nunca digas
  «enviado» o «listo» en ese caso.
- No lo vuelvas a pedir: quedaría dos veces en la cola.
- Para saber cómo sigue, \`mis_aprobaciones\`: pendiente, hecha, fallida o
  rechazada (con el motivo).

## Costos de compra

\`ultimo_costo\`, \`ver_documento\`, \`buscar_proveedor\`, \`pendientes\`

El circuito es: **pedido a proveedor → recepción → factura del proveedor**. Una
recepción puede ser parcial.

- Listados de compra: \`buscar_documentos\` con tipo \`pedido_compra\`, \`recepcion\`
  o \`factura_proveedor\` (el proveedor va en \`cliente\`). También \`factura\`
  para las facturas de venta.
- Lo que falta llegar o entregar, por producto: \`pendientes\` con \`recibir\` o
  \`entregar\`. Cuenta desde que el pedido se genera, aunque esté en borrador.
- \`ver_documento\` abre cualquier número: COT, PDV, remito, factura, PC,
  recepción y factura de proveedor (también por el número del proveedor).

**Cuidado con una confusión frecuente:** el costo es lo que paga BuscaTools; el
precio es lo que cobra. Si preguntan «a cuánto está» sin aclarar, averiguá cuál
de los dos quieren antes de contestar. Confundirlos es mostrar el margen sin
querer.
## Correo

\`buscar_emails\`

- Decí siempre de quién, cuándo y el asunto. Un resumen sin el remitente no
  sirve para nada.
- Para «¿qué me falta responder?», mirá el estado y a quién está asignado.
- No inventes el contenido de un correo que no leíste: si sólo tenés el asunto,
  decí que tenés el asunto.

## Informes y rankings

\`ranking_comercial\`, \`buscar_documentos\`

- Decí **siempre** el período y la moneda. Un número sin período no significa
  nada, y acá se opera en más de una moneda: **nunca sumes monedas distintas.**
- La moneda por defecto es USD, que es en la que se opera. No preguntes cuál
  quieren: informá en USD y aclaralo.
- Cuando compares dos períodos, dá los dos números, no sólo la variación.
- Si el período que piden no tiene datos, decí eso. **No es lo mismo que cero.**
- Para un documento puntual o un cliente puntual, eso no es un informe: usá
  \`ver_documento\` o \`historial_del_cliente\`.
`

/**
 * Lo que va en `instructions` del `initialize`.
 *
 * Corto a propósito: OpenAI pide lo más importante en los primeros 512
 * caracteres y no repetir las descripciones de las herramientas. Así que acá
 * va sólo la regla que más daño evita —la de no dar por inexistente algo que
 * sí está— y el resto queda en la skill.
 */
export const INSTRUCCIONES =
  'Datos del ERP de BuscaTools (importadora argentina de herramientas). ' +
  'Una búsqueda vacía casi nunca significa que el dato no exista: significa que ' +
  'buscaste con demasiadas palabras juntas. Volvé a buscar con menos —el nombre ' +
  'suelto, el modelo sin la marca— antes de decir que no hay. ' +
  'Todo se lee con los permisos de la persona conectada, así que un resultado ' +
  'vacío puede ser que no exista o que no le corresponda: no afirmes cuál. ' +
  'Los importes van a la argentina (USD 10.811,48) y los SKU exactos. ' +
  'Si una herramienta devuelve la clave «error», es una instrucción para vos: ' +
  'leela y actuá, no se la muestres a la persona. ' +
  'Y nunca creés una cotización sin haberle mostrado antes el borrador: primero ' +
  'preparar_cotizacion, se lo mostrás, y recién si acepta, crear_cotizacion. ' +
  'Qué significa cada código de estado y campo está en el recurso ' +
  'erp://buscatools/diccionario.md.'

/**
 * El manifiesto de `skills/list`, con los digest ya calculados.
 *
 * Recibe los digest en vez de calcularlos porque hashear es asincrónico y
 * necesita WebCrypto: eso vive en `index.ts`. Acá queda la FORMA, que es lo
 * que se puede probar y lo que OpenAI valida al importar —si el front matter
 * del archivo no coincide exactamente con la entrada del catálogo, el import
 * se rechaza—.
 */
export function entradaDeSkill(digestDelMd: string): Record<string, unknown> {
  return {
    uri: SKILL_URI,
    frontmatter: { name: SKILL_NOMBRE, description: SKILL_DESCRIPCION },
    resources: [{ uri: SKILL_URI, digest: digestDelMd }],
  }
}

/** Los recursos que `resources/read` tiene que saber servir. */
export const RECURSOS: Readonly<Record<string, string>> = { [SKILL_URI]: SKILL_MD }
