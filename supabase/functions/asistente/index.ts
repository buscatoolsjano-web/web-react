/**
 * El asistente: la frontera con el mundo (Fase 31 · E3).
 *
 * Recibe la conversación, arma el entorno —proveedor y ejecutor— y corre el
 * bucle. Todo lo que se puede decidir sin HTTP, sin secrets y sin base vive en
 * `bucle.ts`, `agentes.ts` y `herramientas.ts`, que corren en vitest.
 *
 * Cada pedido queda guardado (2026-12-28): quién, cuándo, qué dijo, qué se le
 * contestó y qué acciones hizo. Ver `asistente_turnos`.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.58.0'
import { type Mensaje, type Resultado, responder } from './bucle.ts'
import { type Bandeja, crearEjecutor } from './ejecutor.ts'
import { FalloProveedor, MAX_BYTES_AUDIO, proveedorConfigurado, transcribir } from './proveedor.ts'
import { AGENTE_RAIZ, agente, todosLosAgentes } from './agentes.ts'
import { manualDe } from '../_shared/manual.ts'
import { conversacionDe, separarAdjunto, tocaCorreo } from './conversacion.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
}

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })

const falla = (motivo: string, mensaje: string, status = 400) =>
  json({ error: { motivo, mensaje } }, status)

/** Lo más grande que se acepta como adjunto. */
const MAX_BYTES_ARCHIVO = 10 * 1024 * 1024

/**
 * Cuánto texto de un documento entra a la pregunta.
 *
 * No es una optimización: un documento largo entero se come la ventana de
 * contexto y el agente se queda sin lugar para razonar sobre él. Veinte mil
 * caracteres son unas diez páginas, de sobra para una orden de compra o una
 * ficha técnica.
 */
const MAX_TEXTO_ARCHIVO = 20_000

/** Cuántos mensajes de la charla se le pasan al modelo. */
const HISTORIAL = 12

/**
 * Qué se le dice a la persona según qué falló.
 *
 * Está acá arriba y no adentro del `catch` porque ahora lo usan dos caminos
 * —el JSON de siempre y el evento `error` del stream— y dos copias del mismo
 * diccionario es una que se queda vieja.
 */
const MENSAJES_DE_FALLO: Record<string, string> = {
  sin_configurar: 'La IA todavía no está configurada.',
  rechazo: 'El proveedor de IA rechazó la consulta.',
  limite: 'Se alcanzó el límite del proveedor de IA. Probá en un rato.',
  caido: 'El proveedor de IA no responde.',
}

/** Los mensajes que llegaron, validados. Lo que no tenga forma, se descarta. */
function mensajesDe(crudo: unknown): Mensaje[] {
  if (!Array.isArray(crudo)) return []
  return crudo
    .slice(-HISTORIAL)
    .map((m): Mensaje | null => {
      const o = (m ?? {}) as { rol?: unknown; texto?: unknown }
      if (typeof o.texto !== 'string' || o.texto.trim() === '') return null
      // Sólo los dos roles de una charla: las llamadas a herramientas son de
      // adentro del bucle y no se aceptan desde afuera. Dejar que el navegador
      // inyecte un `rol: 'herramienta'` sería dejarlo inventar resultados.
      if (o.rol === 'agente') return { rol: 'agente', texto: o.texto }
      if (o.rol === 'usuario') return { rol: 'usuario', texto: o.texto }
      return null
    })
    .filter((m): m is Mensaje => m !== null)
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  /**
   * GET: en qué estado está, sin gastar nada.
   *
   * Es lo que le permite a la pantalla mostrar «IA activa» y que sea verdad.
   * Devuelve también los agentes, para que la pantalla los muestre sin tener
   * una copia de la lista que se desincronice.
   */
  if (req.method === 'GET') {
    const p = proveedorConfigurado()
    return json({
      proveedor: p.nombre,
      listo: p.listo,
      agentes: todosLosAgentes().map((a) => ({ id: a.id, titulo: a.titulo, paraQue: a.paraQue })),
    })
  }
  if (req.method !== 'POST') return falla('metodo', 'Sólo GET o POST.', 405)

  const cabecera = req.headers.get('Authorization') ?? ''
  const token = cabecera.startsWith('Bearer ') ? cabecera.slice(7) : ''
  if (token === '') return falla('sin_sesion', 'Hay que estar logueado.', 401)

  /**
   * Un audio para pasar a texto.
   *
   * Va por el MISMO POST y se distingue por el tipo de contenido, después de
   * exigir la sesión igual que todo lo demás: transcribir cuesta plata, así
   * que no puede quedar abierto a cualquiera con la clave pública.
   */
  const tipo = req.headers.get('content-type') ?? ''
  if (tipo.includes('multipart/form-data')) {
    const form = await req.formData().catch(() => null)

    /**
     * Un documento para poder preguntar SOBRE él.
     *
     * Se le saca el TEXTO y se devuelve; el archivo no se guarda en ningún
     * lado. Lo que se manda después al modelo es ese texto dentro de la
     * pregunta, así que el bucle de agentes no se entera de que hubo un
     * adjunto: para él es una consulta más larga.
     */
    const archivo = form?.get('archivo')
    if (archivo instanceof File) {
      if (archivo.size > MAX_BYTES_ARCHIVO) {
        return falla('demasiado_grande', 'El archivo pesa más de 10 MB.')
      }
      try {
        /**
         * `unpdf` se carga ACÁ y no arriba de todo.
         *
         * Trae pdf.js entero —varios megas— y en un `import` de módulo eso se
         * paga en CADA arranque en frío de la función, incluido el de alguien
         * que sólo escribió «hola». Adjuntar un PDF es lo raro; empezar una
         * conversación es lo común. Quien adjunta espera esos milisegundos
         * una vez y de todas formas ya está esperando a que se lea el archivo.
         */
        const { extractText, getDocumentProxy } = await import('npm:unpdf@1.3.2')
        const doc = await getDocumentProxy(new Uint8Array(await archivo.arrayBuffer()))
        const { text, totalPages } = await extractText(doc, { mergePages: true })
        const crudo = (typeof text === 'string' ? text : text.join('\n')).trim()
        if (crudo === '') {
          return falla('sin_texto',
            'Ese PDF no tiene texto: parece escaneado. Por ahora sólo puedo leer PDF con texto.')
        }
        // Se recorta acá y no en el navegador: un documento largo entero se
        // come la ventana de contexto y el agente se queda sin lugar para
        // razonar. Se avisa que se recortó.
        const recortado = crudo.length > MAX_TEXTO_ARCHIVO
        return json({
          nombre: archivo.name,
          paginas: totalPages ?? null,
          recortado,
          texto: recortado ? crudo.slice(0, MAX_TEXTO_ARCHIVO) : crudo,
        })
      } catch {
        return falla('ilegible', 'No pude abrir el archivo. ¿Es un PDF y está completo?')
      }
    }

    const audio = form?.get('audio')
    if (!(audio instanceof File)) return falla('sin_archivo', 'No llegó ningún archivo.')
    if (audio.size > MAX_BYTES_AUDIO) {
      return falla('demasiado_grande', 'El audio es muy largo. Probá con algo más corto.')
    }
    try {
      const texto = await transcribir(audio)
      if (texto === '') return falla('vacio', 'No se entendió nada. Probá de nuevo.')
      return json({ texto })
    } catch (e) {
      if (e instanceof FalloProveedor) {
        return falla(e.motivo, e.motivo === 'sin_configurar'
          ? 'La transcripción todavía no está configurada.'
          : 'No pude entender el audio. Probá de nuevo o escribilo.', 502)
      }
      return falla('interno', 'No pude procesar el audio.', 500)
    }
  }

  let cuerpo: { companyId?: unknown; mensajes?: unknown; agente?: unknown; pantalla?: unknown; conversacion?: unknown }
  try {
    cuerpo = (await req.json()) as typeof cuerpo
  } catch {
    return falla('cuerpo', 'El cuerpo tiene que ser JSON.')
  }

  const companyId = typeof cuerpo.companyId === 'string' ? cuerpo.companyId : ''
  if (companyId === '') return falla('sin_empresa', 'Falta la empresa.')

  const mensajes = mensajesDe(cuerpo.mensajes)
  if (mensajes.length === 0) return falla('sin_mensaje', 'No llegó ningún mensaje.')

  const inicial = typeof cuerpo.agente === 'string' && agente(cuerpo.agente)
    ? cuerpo.agente
    : AGENTE_RAIZ

  /**
   * Quién pregunta y a qué empresa.
   *
   * Se resuelve contra la base CON SU PROPIO TOKEN: si dice pertenecer a una
   * empresa que no es suya, la consulta vuelve vacía y no hay nada que
   * comprobar a mano. La misma RLS que protege la pantalla protege esto.
   */
  const comoElUsuario = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )

  /**
   * Las dos comprobaciones de entrada, JUNTAS.
   *
   * Estaban en serie y no se necesitan: la empresa se consulta con el token,
   * no con el id del usuario, así que esperar a `getUser()` para recién
   * entonces preguntar por la empresa era una ida y vuelta de regalo delante
   * de cada consulta. Las dos siguen siendo obligatorias y las dos siguen
   * validándose con el token de quien pregunta.
   */
  // Las membresías de ESA empresa que el token deja ver: la propia siempre, y
  // las de los demás si es administrador. De ahí sale el rol, que decide si
  // lo sensible pasa por la cola de aprobación (`aprobaciones.ts`).
  const [{ data: usuario }, { data: empresa }, { data: membresias }] = await Promise.all([
    comoElUsuario.auth.getUser(),
    comoElUsuario.from('companies').select('id').eq('id', companyId).maybeSingle(),
    comoElUsuario.from('company_memberships').select('user_id, role').eq('company_id', companyId),
  ])

  const userId = usuario?.user?.id ?? ''
  if (userId === '') return falla('sin_sesion', 'La sesión no es válida.', 401)
  if (!empresa) return falla('sin_empresa', 'Esa empresa no es tuya.', 403)
  const rol = ((membresias ?? []) as { user_id: string; role: string }[]).find((m) => m.user_id === userId)?.role ?? null

  const proveedor = proveedorConfigurado()

  /**
   * Lo que el agente tiene que saber de ESTA consulta.
   *
   * La fecha, sobre todo. Sin ella, «el mejor cliente de agosto» se contestaba
   * preguntando de qué año, y tenía razón: no lo podía saber. Va en la zona
   * horaria de Buenos Aires, que es donde se trabaja: a las 21 de Argentina,
   * en UTC ya es mañana, y «lo de hoy» sería el día equivocado.
   *
   * Y quién pregunta, que es lo que le da sentido a «¿qué tengo pendiente?».
   */
  const ahora = new Date().toLocaleDateString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  const meta = (usuario.user.user_metadata ?? {}) as { full_name?: unknown; nombre?: unknown }
  const quien =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.nombre === 'string' && meta.nombre) ||
    usuario.user.email ||
    'alguien de la empresa'
  /*
   * En qué pantalla está (2026-12-15): «¿cómo hago esto?» se refiere a lo que
   * tiene adelante. Viene de la app como una ruta; acá se traduce al nombre
   * de la pantalla con el manual, y una ruta que no está
   * en el manual no se menciona —no se le pasa al modelo texto suelto del
   * cliente—.
   */
  const ruta = typeof cuerpo.pantalla === 'string' && cuerpo.pantalla.startsWith('/') ? cuerpo.pantalla.slice(0, 200) : ''
  const pantalla = ruta ? manualDe(ruta) : null
  const contexto =
    `CONTEXTO DE ESTA CONSULTA\nHoy es ${ahora}. Cuando digan un mes sin año, es el más reciente que ya pasó.\nQuien pregunta es ${quien}.` +
    (pantalla ? `\nEstá mirando la pantalla «${pantalla.titulo}».` : '')

  // Lo que las herramientas dejan para la pantalla: el borrador de cotización
  // y los productos y correos que se nombraron. Va aparte del texto a
  // propósito.
  const bandeja: Bandeja = { propuesta: null, productos: [], correos: [] }

  /**
   * El pedido, guardado (2026-12-28).
   *
   * Se abre al empezar y se cierra con la respuesta, los dos sin que nadie
   * espere: si la base tarda o falla, la persona recibe su respuesta igual.
   * Abrirlo primero deja rastro también de lo que se cortó a la mitad.
   */
  const turnoId = crypto.randomUUID()
  const dicho = separarAdjunto(mensajes[mensajes.length - 1]!.texto)
  let leyoCorreo = false
  const sinEsperar = (p: Promise<unknown>) => {
    const er = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
    er?.waitUntil(p)
  }
  const abierto = (async () => {
    const { error } = await comoElUsuario.rpc('asistente_turno_abrir', {
      p_id: turnoId,
      p_company: companyId,
      p_conversacion: conversacionDe(cuerpo.conversacion, () => crypto.randomUUID()),
      p_pregunta: dicho.pregunta,
      p_adjunto: dicho.adjunto,
      p_pantalla: ruta || null,
    })
    if (error) console.error(`historial: no se pudo abrir el turno: ${error.message}`)
  })()
  sinEsperar(abierto)
  const guardar = (r: { resultado: Resultado } | { error: string }) =>
    sinEsperar((async () => {
      await abierto
      const { error } = await comoElUsuario.rpc('asistente_turno_cerrar', {
        p_id: turnoId,
        p_ok: 'resultado' in r,
        p_respuesta: 'resultado' in r ? r.resultado.texto : null,
        p_error: 'error' in r ? r.error : null,
        p_proveedor: proveedor.nombre,
        p_llamadas: 'resultado' in r ? r.resultado.llamadas : null,
        p_correo: leyoCorreo,
      })
      if (error) console.error(`historial: no se pudo cerrar el turno: ${error.message}`)
    })())

  const ejecutor = crearEjecutor({ token, companyId, userId, origen: 'asistente', rol, turnoId }, bandeja)
  const ejecutar: typeof ejecutor = (nombre, argumentos) => {
    if (tocaCorreo(nombre)) leyoCorreo = true
    return ejecutor(nombre, argumentos)
  }

  const cerrar = (r: Resultado) => ({
    texto: r.texto,
    // La traza se muestra: «consulté a Catálogo, busqué productos». Es lo
    // que convierte una espera muda en algo que se entiende, y lo que
    // permite ver de dónde salió un dato cuando parece raro.
    pasos: r.pasos.map((p) => ({ agente: p.agente, tipo: p.tipo, nombre: p.nombre })),
    llamadas: r.llamadas,
    corte: r.corte,
    proveedor: proveedor.nombre,
    propuesta: bandeja.propuesta,
    // Los productos nombrados, para dibujarlos como tarjetas con sus botones.
    productos: bandeja.productos,
    // Y los correos, con su id, para que cada uno tenga su «Ver mail».
    correos: bandeja.correos,
  })

  /**
   * EN VIVO (Fase 65), si el cliente lo pide con `Accept: text/event-stream`.
   *
   * Medido: la consulta tarda 21 s y antes no se veía nada hasta el final. No
   * baja el total —el modelo tarda lo que tarda—, pero el primer signo de
   * vida pasa de 21 s a dos o tres: se ve a quién se consultó, qué herramienta
   * se usó, y después la respuesta escribiéndose.
   *
   * ES OPCIONAL A PROPÓSITO. Sin esa cabecera contesta el JSON de siempre, de
   * una sola vez. Así el camino viejo sigue existiendo y sirve de refugio: si
   * el stream se corta a mitad en alguna red, el cliente puede reintentar sin
   * streaming y obtener la misma respuesta.
   *
   * LOS ERRORES VAN COMO EVENTO, no como status. Para cuando falla el modelo
   * ya se mandaron las cabeceras con un 200: no hay forma de cambiar el
   * código después. El cliente tiene que leer el evento `error`.
   */
  if ((req.headers.get('accept') ?? '').includes('text/event-stream')) {
    const codificador = new TextEncoder()
    const flujo = new ReadableStream({
      async start(control) {
        let vivo = true
        const mandar = (evento: string, dato: unknown) => {
          if (!vivo) return
          try {
            control.enqueue(codificador.encode(`event: ${evento}\ndata: ${JSON.stringify(dato)}\n\n`))
          } catch {
            // El cliente cerró. Se deja de escribir, pero la consulta sigue
            // hasta el final: ya se pagó, y cortarla a la mitad no devuelve
            // nada de eso.
            vivo = false
          }
        }

        try {
          const r = await responder(
            {
              modelo: (pedido) => proveedor.responder(pedido),
              ejecutar,
              contexto,
              emitir: (e) => mandar(e.tipo, e),
            },
            mensajes,
            inicial,
          )
          guardar({ resultado: r })
          mandar('fin', cerrar(r))
        } catch (e) {
          guardar({ error: e instanceof FalloProveedor ? e.motivo : 'interno' })
          mandar('error', {
            motivo: e instanceof FalloProveedor ? e.motivo : 'interno',
            mensaje:
              e instanceof FalloProveedor
                ? (MENSAJES_DE_FALLO[e.motivo] ?? 'No pude consultar la IA.')
                : 'No pude responder en este momento.',
          })
        } finally {
          try {
            control.close()
          } catch {
            // ya estaba cerrado
          }
        }
      },
    })

    return new Response(flujo, {
      headers: {
        ...CORS,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // Sin esto algún proxy guarda el cuerpo entero y lo entrega junto al
        // final, que es exactamente lo que vinimos a evitar.
        'X-Accel-Buffering': 'no',
      },
    })
  }

  try {
    const r = await responder(
      {
        modelo: (pedido) => proveedor.responder(pedido),
        ejecutar,
        contexto,
      },
      mensajes,
      inicial,
    )
    guardar({ resultado: r })
    return json(cerrar(r))
  } catch (e) {
    guardar({ error: e instanceof FalloProveedor ? e.motivo : 'interno' })
    if (e instanceof FalloProveedor) {
      return falla(e.motivo, MENSAJES_DE_FALLO[e.motivo] ?? 'No pude consultar la IA.', 502)
    }
    return falla('interno', 'No pude responder en este momento.', 500)
  }
})
