import type { Persona } from './menciones'

export type TipoConNotas = 'cotizacion' | 'pedido'

export interface Nota {
  id: string
  autor: string
  texto: string
  creada: string
  menciones: (Persona & { visto: boolean })[]
}

/** Una nota que me menciona y todavía no abrí. */
export interface MencionPendiente {
  notaId: string
  numero: string
  autor: string
  texto: string
  creada: string
  destino: string
}

// En diferido: importar el cliente pide las variables de entorno, y los tests
// de las pantallas corren sin ellas.
const cliente = async () => (await import('@/services/supabase/client')).supabase

const RUTA: Record<TipoConNotas, string> = {
  cotizacion: '/ventas/cotizaciones',
  pedido: '/ventas/pedidos',
}

export async function listarNotas(tipo: TipoConNotas, documentoId: string): Promise<Nota[]> {
  const { data, error } = await (await cliente()).rpc('notas_de_documento', { p_tipo: tipo, p_documento: documentoId })
  if (error) throw new Error(error.message)
  return data.map((n) => ({ id: n.id, autor: n.autor, texto: n.texto, creada: n.creada, menciones: n.menciones }))
}

export async function personasParaNotas(companyId: string): Promise<Persona[]> {
  const { data, error } = await (await cliente()).rpc('usuarios_para_notas', { p_company: companyId })
  if (error) throw new Error(error.message)
  return data.map((u) => ({ id: u.user_id, nombre: u.nombre }))
}

export async function agregarNota(tipo: TipoConNotas, documentoId: string, texto: string, menciones: string[]): Promise<void> {
  const { error } = await (await cliente()).rpc('agregar_nota_documento', {
    p_tipo: tipo,
    p_documento: documentoId,
    p_texto: texto,
    p_menciones: menciones,
  })
  if (error) throw new Error('No se pudo guardar la nota. Probá de nuevo.')
}

export async function marcarMencionesVistas(tipo: TipoConNotas, documentoId: string): Promise<void> {
  const { error } = await (await cliente()).rpc('marcar_menciones_vistas', { p_tipo: tipo, p_documento: documentoId })
  if (error) throw new Error(error.message)
}

export async function misMenciones(companyId: string): Promise<MencionPendiente[]> {
  const { data, error } = await (await cliente()).rpc('mis_menciones', { p_company: companyId })
  if (error) throw new Error(error.message)
  return data.map((m) => ({
    notaId: m.nota_id,
    numero: m.numero,
    autor: m.autor,
    texto: m.texto,
    creada: m.creada,
    destino: `${RUTA[m.tipo]}/${m.documento_id}?tab=notas`,
  }))
}
