/**
 * La traducción entre el bucle y la API de mensajes de Claude.
 *
 * Está aparte del proveedor —que es el que habla con la red— para poder
 * probarla sin clave y sin Deno: es todo transformación de datos.
 *
 * El bucle habla en un idioma propio (`Mensaje`, `LlamadaHerramienta`) que no
 * sabe de ningún proveedor. Acá se pasa de ese idioma al de Claude y de vuelta.
 * Las diferencias con el de OpenAI que importan:
 *
 *  - Las herramientas llevan `input_schema` en vez de `parameters`.
 *  - El resultado de una herramienta viaja DENTRO de un mensaje de usuario, y
 *    todos los de una misma vuelta tienen que ir en el MISMO mensaje: partirlos
 *    en varios le enseña al modelo a dejar de pedir cosas en paralelo.
 *  - Lo que devolvió el modelo (pensamiento incluido) se le devuelve TAL CUAL
 *    en la vuelta siguiente, igual que con el otro proveedor.
 */
import type { LlamadaHerramienta, Mensaje, RespuestaModelo } from './bucle.ts'

/** Un bloque de los que devuelve Claude, en lo poco que miramos de él. */
export interface BloqueClaude {
  type: string
  text?: string
  id?: string
  name?: string
  input?: unknown
  [otro: string]: unknown
}

export interface MensajeClaude {
  role: 'user' | 'assistant'
  content: string | Record<string, unknown>[]
}

/** Del esquema del bucle (forma «function calling») al de Claude. */
export function herramientaParaClaude(h: Record<string, unknown>): Record<string, unknown> {
  return {
    name: h['name'],
    description: h['description'],
    input_schema: h['parameters'] ?? { type: 'object', properties: {} },
  }
}

/**
 * La conversación, en la forma que espera Claude.
 *
 * Los resultados de herramienta seguidos se juntan en un solo mensaje de
 * usuario, en el orden en que llegaron.
 */
export function mensajesParaClaude(mensajes: readonly Mensaje[]): MensajeClaude[] {
  const salida: MensajeClaude[] = []
  let resultados: Record<string, unknown>[] | null = null

  const cerrarResultados = () => {
    if (resultados && resultados.length > 0) salida.push({ role: 'user', content: resultados })
    resultados = null
  }

  for (const m of mensajes) {
    if (m.rol === 'herramienta') {
      resultados ??= []
      resultados.push({ type: 'tool_result', tool_use_id: m.id, content: m.texto })
      continue
    }
    cerrarResultados()

    if (m.rol === 'usuario') {
      salida.push({ role: 'user', content: m.texto })
      continue
    }

    // Lo que devolvió Claude vuelve sin tocar: los bloques de pensamiento van
    // apareados con las llamadas que siguen, y rearmarlos los rompe.
    if (m.crudo && m.crudo.length > 0) {
      salida.push({ role: 'assistant', content: m.crudo as Record<string, unknown>[] })
      continue
    }

    // Mensajes que vienen del navegador: nunca pasaron por el proveedor.
    const bloques: Record<string, unknown>[] = []
    if (m.texto.trim() !== '') bloques.push({ type: 'text', text: m.texto })
    for (const ll of m.llamadas ?? []) {
      bloques.push({ type: 'tool_use', id: ll.id, name: ll.nombre, input: ll.argumentos })
    }
    if (bloques.length > 0) salida.push({ role: 'assistant', content: bloques })
  }
  cerrarResultados()
  return salida
}

function objeto(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {}
}

/**
 * Los bloques que NO se devuelven cuando hubo un cambio de modelo a mitad.
 *
 * Si Claude rechaza a mitad de camino y sigue otro modelo, lo que estaba antes
 * del bloque `fallback` es del intento rechazado: el pensamiento y las
 * llamadas de ahí no se ejecutan ni se devuelven. El texto sí, y el bloque
 * `fallback` queda en su lugar, que la API lo usa para validar lo que lo rodea.
 */
const DEL_INTENTO_RECHAZADO = new Set(['thinking', 'redacted_thinking', 'tool_use'])

const AVISO_RECHAZO =
  'No puedo ayudar con ese pedido. Si creés que es un error, probá reformularlo ' +
  'o hacelo desde la pantalla correspondiente.'

const AVISO_CORTADO =
  'La respuesta quedó cortada antes de terminar. Probá con una pregunta más acotada.'

/**
 * De la respuesta de Claude a lo que entiende el bucle.
 *
 * Dos casos no ejecutan herramientas aunque las pida:
 *  - `refusal`: el modelo no siguió, y una llamada pudo quedar a medio armar.
 *  - `max_tokens`: los argumentos de la última llamada pueden estar truncados
 *    y aun así parecer válidos. Mejor avisar que ejecutar algo mal armado.
 */
export function interpretarClaude(
  contenido: readonly BloqueClaude[],
  motivo: string | null | undefined,
): RespuestaModelo {
  let corte = -1
  contenido.forEach((b, i) => {
    if (b.type === 'fallback') corte = i
  })
  const crudo = contenido.filter((b, i) => !(i < corte && DEL_INTENTO_RECHAZADO.has(b.type)))

  /*
   * Con la búsqueda web, el modelo escribe notas para sí mismo ANTES de cada
   * búsqueda («Necesito los enlaces…»), todo en el mismo mensaje. Esas notas
   * no son la respuesta: se pegaban al principio (2026-12-17). La respuesta es
   * lo escrito DESPUÉS del último resultado de la web. Si después no hay nada,
   * se usa todo, para no devolver vacío.
   */
  let ultimoWeb = -1
  crudo.forEach((b, i) => {
    if (b.type === 'server_tool_use' || b.type.endsWith('_tool_result')) ultimoWeb = i
  })
  const textoDesde = (desde: number) =>
    crudo
      .filter((b, i) => i > desde && b.type === 'text')
      .map((b) => (typeof b.text === 'string' ? b.text : ''))
      .join('')
  const despues = textoDesde(ultimoWeb)
  const texto = despues.trim() !== '' ? despues : textoDesde(-1)

  if (motivo === 'refusal') {
    return { texto: texto.trim() !== '' ? texto : AVISO_RECHAZO, llamadas: [] }
  }

  const llamadas: LlamadaHerramienta[] = crudo
    .filter((b) => b.type === 'tool_use' && typeof b.name === 'string')
    .map((b) => ({ id: b.id ?? '', nombre: b.name as string, argumentos: objeto(b.input) }))

  if (motivo === 'max_tokens' && llamadas.length > 0) {
    return { texto: texto.trim() !== '' ? `${texto}\n\n${AVISO_CORTADO}` : AVISO_CORTADO, llamadas: [] }
  }

  return { texto, llamadas, crudo }
}
