import { supabase } from '@/services/supabase/client'
import type { TipoAbrible } from '../lib/enPantalla'
import { rutaDe } from './destinos'

/** De lo que se nombra hablando a la ruta del ERP, con la sesión de quien habla. */
type Hallado = { ruta: string } | { error: string }
interface Persona {
  id: string
  legal_name: string
  trade_name: string | null
}

const igual = (a: string | null, b: string) => a !== null && a.trim().toLowerCase() === b.trim().toLowerCase()

/** Uno solo, o el que se llama exactamente así. Si hay dudas, se pregunta. */
export function elegir(filas: readonly Persona[], texto: string): Persona | { error: string } {
  const exactas = filas.filter((f) => igual(f.legal_name, texto) || igual(f.trade_name, texto))
  const quedan = exactas.length > 0 ? exactas : filas
  if (quedan.length === 1) return quedan[0]!
  if (quedan.length === 0) return { error: `No encontré «${texto}».` }
  return { error: `Hay más de uno: ${quedan.slice(0, 4).map((f) => f.legal_name).join('; ')}. Preguntale cuál.` }
}

export async function buscarAbrible(companyId: string, tipo: TipoAbrible, referencia: string): Promise<Hallado> {
  const fallo = { error: 'No pude buscarlo en el ERP.' }
  if (tipo === 'cliente') {
    const { data, error } = await supabase.rpc('clientes_similares', { p_company: companyId, p_nombre: referencia, p_limite: 8 })
    if (error) return fallo
    const r = elegir(data, referencia)
    return 'error' in r ? r : { ruta: `/clientes/${r.id}` }
  }
  if (tipo === 'proveedor') {
    // Sin comas, paréntesis ni comodines: en `or` son sintaxis.
    const q = referencia.replace(/[,()%*"\\]/g, ' ').trim()
    const { data, error } = await supabase
      .from('suppliers')
      .select('id,legal_name,trade_name')
      .eq('company_id', companyId)
      .is('deleted_at', null)
      .or(`legal_name.ilike.%${q}%,trade_name.ilike.%${q}%`)
      .limit(8)
    if (error) return fallo
    const r = elegir(data, referencia)
    return 'error' in r ? r : { ruta: `/compras/proveedores/${r.id}` }
  }
  if (tipo === 'producto') {
    const skus = () => supabase.from('products').select('sku').eq('company_id', companyId)
    // Exacto primero, que usa el índice; sin distinguir mayúsculas recorre todo.
    let r = await skus().in('sku', [referencia, referencia.toUpperCase()]).limit(1)
    if (!r.error && r.data.length === 0) r = await skus().ilike('sku', referencia.replace(/[\\%_]/g, '\\$&')).limit(1)
    if (r.error) return fallo
    const sku = r.data[0]?.sku
    return sku ? { ruta: `/catalogo/${encodeURIComponent(sku)}` } : { error: `No encontré el producto «${referencia}». Buscalo con buscar_productos y usá su SKU.` }
  }
  const ruta = await rutaDe({ tipo: 'documento', doc: tipo, numero: referencia.toUpperCase() }, companyId)
  return ruta === null ? { error: `No encontré «${referencia}». Buscalo con buscar_documentos y usá su número entero.` } : { ruta }
}
