/**
 * La respuesta del asistente, partida en bloques (2026-12-28). PURO.
 *
 * Hasta acá sólo se dibujaban las negritas: las viñetas eran guiones dentro de
 * un párrafo y una respuesta con seis datos se leía como texto corrido. Pedido
 * textual: «más bullet points, más formato, que no sea puro texto».
 *
 * Entiende títulos (`## `), viñetas (`- `), listas numeradas (`1. `) y
 * párrafos. Devuelve DATOS y no HTML, igual que `formatoRespuesta`: quien
 * dibuja arma elementos de React, así que el modelo no escribe en la página.
 */

export interface Item {
  texto: string
  /** 0 es la lista; 1, lo que cuelga de un ítem. No hay más niveles. */
  nivel: 0 | 1
}

export type Bloque =
  | { tipo: 'titulo'; texto: string }
  | { tipo: 'parrafo'; texto: string }
  | { tipo: 'lista'; numerada: boolean; desde: number; items: Item[] }

const TITULO = /^\s{0,3}#{1,6}\s+(.+?)\s*#*$/
const ITEM = /^(\s*)(?:[-*•·]|(\d{1,2})[.)])\s+(.+)$/
const REGLA = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/

/** El título ya se ve resaltado: los asteriscos de adentro sobran. */
const sinAsteriscos = (s: string) => s.replace(/\*\*/g, '').trim()

export function bloques(texto: string): Bloque[] {
  const salida: Bloque[] = []
  let vacio = true

  for (const linea of texto.split(/\r?\n/)) {
    if (linea.trim() === '' || REGLA.test(linea)) {
      vacio = true
      continue
    }
    const previo = salida.at(-1)

    const titulo = TITULO.exec(linea)
    if (titulo?.[1]) {
      salida.push({ tipo: 'titulo', texto: sinAsteriscos(titulo[1]) })
      vacio = false
      continue
    }

    const item = ITEM.exec(linea)
    if (item?.[3]) {
      const numerada = item[2] !== undefined
      const sangria = (item[1] ?? '').length >= 2
      const cuelga = sangria && previo?.tipo === 'lista'
      const nuevo: Item = { texto: item[3].trim(), nivel: cuelga ? 1 : 0 }
      /* Un renglón vacío entre dos ítems no corta la lista: los modelos los
         separan así seguido, y en las numeradas haría volver a empezar en 1. */
      if (previo?.tipo === 'lista' && (cuelga || previo.numerada === numerada)) previo.items.push(nuevo)
      else salida.push({ tipo: 'lista', numerada, desde: Number(item[2] ?? 1), items: [nuevo] })
      vacio = false
      continue
    }

    const ultimo = previo?.tipo === 'lista' ? previo.items.at(-1) : undefined
    if (!vacio && previo?.tipo === 'parrafo') previo.texto += `\n${linea.trim()}`
    else if (ultimo && /^\s{2,}/.test(linea)) ultimo.texto += `\n${linea.trim()}`
    else salida.push({ tipo: 'parrafo', texto: linea.trim() })
    vacio = false
  }

  return salida
}
