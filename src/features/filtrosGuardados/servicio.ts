export type ListadoConFiltros =
  | 'cotizaciones'
  | 'pedidos'
  | 'notas-de-entrega'
  | 'pedidos-de-compra'
  | 'recepciones'
  | 'facturas-de-proveedor'
  | 'proveedores'
  | 'clientes'

export interface FiltroGuardado {
  id: string
  nombre: string
  consulta: string
}

// En diferido: importar el cliente pide las variables de entorno, y los tests
// de los listados corren sin ellas.
const cliente = async () => (await import('@/services/supabase/client')).supabase

export async function listarFiltros(companyId: string, listado: ListadoConFiltros): Promise<FiltroGuardado[]> {
  const supabase = await cliente()
  const { data, error } = await supabase
    .from('saved_filters')
    .select('id, nombre, consulta')
    .eq('company_id', companyId)
    .eq('listado', listado)
    .order('nombre')
  if (error) throw new Error(error.message)
  return data
}

export async function guardarFiltro(
  companyId: string,
  listado: ListadoConFiltros,
  nombre: string,
  consulta: string,
): Promise<void> {
  const supabase = await cliente()
  const { error } = await supabase.from('saved_filters').insert({ company_id: companyId, listado, nombre, consulta })
  if (!error) return
  throw new Error(
    error.code === '23505' ? 'Ya tenés un filtro con ese nombre.' : 'No se pudo guardar el filtro. Probá de nuevo.',
  )
}

export async function borrarFiltro(id: string): Promise<void> {
  const supabase = await cliente()
  const { error } = await supabase.from('saved_filters').delete().eq('id', id)
  if (error) throw new Error('No se pudo borrar el filtro. Probá de nuevo.')
}
