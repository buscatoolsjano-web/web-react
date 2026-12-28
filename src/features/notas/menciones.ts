/**
 * Las menciones de una nota: `@Facundo` en el texto.
 *
 * El texto es la única fuente: los botones de personas escriben y sacan el
 * `@Nombre`, y a quién se avisa sale de leerlo. Así lo que se ve es lo que se
 * manda, se haya tocado el botón o escrito a mano.
 */
export interface Persona {
  id: string
  nombre: string
}

export interface Trozo {
  texto: string
  personaId: string | null
}

const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? nombre

/** Sin acentos ni mayúsculas, letra por letra: conserva el largo. */
const plano = (t: string) => Array.from({ length: t.length }, (_, i) => (t[i] ?? '').normalize('NFD').charAt(0).toLowerCase()).join('')

/** Con qué se nombra a cada persona: el primer nombre, o el completo si se repite. */
export function apodoDe(persona: Persona, personas: readonly Persona[]): string {
  const corto = primerNombre(persona.nombre)
  const repetido = personas.some((p) => p.id !== persona.id && plano(primerNombre(p.nombre)) === plano(corto))
  return repetido ? persona.nombre.trim() : corto
}

const esLetra = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}_]/u.test(c)

/** Parte el texto en trozos y marca los que nombran a alguien. */
export function partirMenciones(original: string, personas: readonly Persona[]): Trozo[] {
  const texto = original.normalize('NFC')
  const buscado = plano(texto)
  // El más largo primero: «@José Luis» no es «@José».
  const apodos = personas
    .map((p) => ({ id: p.id, apodo: plano(apodoDe(p, personas).normalize('NFC')) }))
    .sort((a, b) => b.apodo.length - a.apodo.length)

  const trozos: Trozo[] = []
  let desde = 0
  for (let i = 0; i < texto.length; i++) {
    // `ventas@juan.com` es un mail, no una mención.
    if (texto[i] !== '@' || esLetra(texto[i - 1])) continue
    const quien = apodos.find((a) => buscado.startsWith(a.apodo, i + 1) && !esLetra(texto[i + 1 + a.apodo.length]))
    if (!quien) continue
    const fin = i + 1 + quien.apodo.length
    if (i > desde) trozos.push({ texto: texto.slice(desde, i), personaId: null })
    trozos.push({ texto: texto.slice(i, fin), personaId: quien.id })
    desde = fin
    i = fin - 1
  }
  if (desde < texto.length) trozos.push({ texto: texto.slice(desde), personaId: null })
  return trozos
}

export function mencionados(texto: string, personas: readonly Persona[]): string[] {
  return [...new Set(partirMenciones(texto, personas).flatMap((t) => (t.personaId ? [t.personaId] : [])))]
}

/** Agrega la mención al final, o la saca de todo el texto si ya estaba. */
export function alternarMencion(texto: string, persona: Persona, personas: readonly Persona[]): string {
  if (!mencionados(texto, personas).includes(persona.id)) {
    const separador = texto === '' || /\s$/.test(texto) ? '' : ' '
    return `${texto}${separador}@${apodoDe(persona, personas)} `
  }
  return partirMenciones(texto, personas)
    .filter((t) => t.personaId !== persona.id)
    .map((t) => t.texto)
    .join('')
    .replace(/ {2,}/g, ' ')
    .replace(/^ /, '')
}
