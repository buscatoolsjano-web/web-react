import type { LineaBorrador } from './borrador'

const MAXIMO = 70

function recortar(t: string): string {
  if (t.length <= MAXIMO) return t
  const corte = t.slice(0, MAXIMO)
  const espacio = corte.lastIndexOf(' ')
  return `${(espacio > 30 ? corte.slice(0, espacio) : corte).trim()}…`
}

/**
 * El título con el que sale una cotización si nadie escribe uno.
 *
 * Es el renglón impreso debajo de «COTIZACIÓN DE VENTA»: dice de qué es, o
 * sea lo que se cotiza. Sin ningún producto todavía, a quién va.
 */
export function tituloSugerido(lineas: readonly LineaBorrador[], cliente: string | null): string {
  const items = lineas.filter((l) => l.tipoLinea !== 'chapter' && !l.alternativa && (l.nombre ?? '').trim() !== '')
  const primero = items[0]
  if (!primero) return cliente ? recortar(`Cotización para ${cliente}`) : ''
  const otros = items.length - 1
  const nombre = recortar((primero.nombre ?? '').trim())
  if (otros === 0) return nombre
  return `${nombre} y ${otros === 1 ? 'un producto más' : `${otros} productos más`}`
}
