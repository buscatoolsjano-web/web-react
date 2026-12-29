import { supabase } from '@/services/supabase/client'
import {
  fallo,
  FalloAsistente,
  leerDestino,
  leerDetalle,
  leerProductos,
  type Destino,
  type DetallePaso,
  type ProductoNombrado,
} from './asistente'

/**
 * La puerta de la voz en vivo (2026-12-29). El audio va directo a Google; por
 * acá sólo se pide el pase, se consulta el ERP y se guarda lo dicho.
 */

export interface PaseDeVoz {
  pase: string
  modelo: string
}

export interface ConsultaDeVoz {
  /** Lo que se le devuelve al modelo, tal cual. */
  texto: string
  resumen: string
  error: boolean
  destino: Destino | null
  detalle: DetallePaso
  productos: ProductoNombrado[]
}

export interface DichoPorVoz {
  companyId: string
  conversacion: string
  turno: string
  pregunta: string
  respuesta: string
}

async function llamar(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r: { data: unknown; error: Error | null } = await supabase.functions.invoke<unknown>('asistente-voz', { body })
  if (r.error) await fallo(r.error)
  return (r.data ?? {}) as Record<string, unknown>
}

/** Si esta persona puede hablarle. Ante la duda, no: el botón no aparece. */
export async function vozDisponible(): Promise<boolean> {
  try {
    const r: { data: unknown; error: Error | null } = await supabase.functions.invoke<unknown>('asistente-voz', {
      method: 'GET',
    })
    return r.error === null && (r.data as { disponible?: unknown } | null)?.disponible === true
  } catch {
    return false
  }
}

export async function abrirVoz(companyId: string): Promise<PaseDeVoz> {
  const o = await llamar({ accion: 'abrir', companyId })
  if (typeof o['pase'] !== 'string' || typeof o['modelo'] !== 'string') {
    throw new FalloAsistente('error', 'No pude abrir la voz. Probá en un rato.')
  }
  return { pase: o['pase'], modelo: o['modelo'] }
}

export async function consultarPorVoz(p: {
  companyId: string
  turno: string
  nombre: string
  argumentos: Record<string, unknown>
}): Promise<ConsultaDeVoz> {
  const o = await llamar({ accion: 'herramienta', ...p })
  return {
    texto: typeof o['texto'] === 'string' ? o['texto'] : '',
    resumen: typeof o['resumen'] === 'string' ? o['resumen'] : '',
    error: o['error'] === true,
    destino: leerDestino(o['destino']),
    detalle: leerDetalle(o['detalle']),
    productos: leerProductos(o['productos']),
  }
}

export async function guardarDicho(p: DichoPorVoz): Promise<void> {
  await llamar({ accion: 'guardar', ...p, pantalla: window.location.pathname })
}
