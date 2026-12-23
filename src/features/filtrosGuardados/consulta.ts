/**
 * La consulta de un listado, lista para guardar o comparar.
 *
 * Quedan afuera la página y el tamaño de página, que no son filtros, y lo que
 * el listado avise que tampoco lo es (en Clientes, `cliente` es la ficha
 * abierta). Va ordenada: los mismos filtros elegidos en otro orden son iguales.
 */
export function consultaParaGuardar(params: URLSearchParams, ignorar: readonly string[] = []): string {
  const p = new URLSearchParams(params)
  for (const clave of ['page', 'per', ...ignorar]) p.delete(clave)
  p.sort()
  return p.toString()
}

/** Los filtros guardados, sin perder el tamaño de página ni lo que no es filtro. */
export function aplicarConsulta(
  actuales: URLSearchParams,
  consulta: string,
  ignorar: readonly string[] = [],
): URLSearchParams {
  const p = new URLSearchParams(consulta)
  for (const clave of ['per', ...ignorar]) {
    const valor = actuales.get(clave)
    if (valor !== null) p.set(clave, valor)
  }
  return p
}
