import type { IconName } from '@/components/icons/Icon'
import { navegacionPara } from '@/layouts/navegacion'
import { SIN_MONEDA, type Moneda, type PipelineComercial } from '@/modules/informes/types'

/**
 * Reglas del Inicio (Fase 13 · E6). Todo es presentación de datos que ya
 * existen: no hay consultas nuevas ni cifras calculadas acá que no estén en
 * Informes, Ventas, Mantenimiento o Emails.
 */

/**
 * Qué ve cada rol al entrar.
 *   · operativa: admin y employee — los mismos que ya leen Informes, Emails y
 *     Mantenimiento.
 *   · ventas: salesperson — lo suyo en Ventas (RLS ya filtra por vendedor).
 *   · accesos: el resto (technician, customer, distributor, supplier). No hay
 *     datos propios que mostrar sin inventarlos: sólo accesos rápidos.
 */
export type VistaInicio = 'operativa' | 'ventas' | 'accesos'

export function vistaPara(rol: string | null | undefined): VistaInicio {
  if (rol === 'admin' || rol === 'employee') return 'operativa'
  if (rol === 'salesperson') return 'ventas'
  return 'accesos'
}

export interface AccesoRapido {
  to: string
  label: string
  /** Módulo al que pertenece («Ventas»), para leer «Pedidos» con contexto. */
  modulo: string | null
  icon: IconName
}

/**
 * Los accesos rápidos salen de la MISMA navegación del shell, ya filtrada por
 * rol: nunca se ofrece algo que el menú no ofrece. Inicio y lo «próximamente»
 * quedan afuera.
 */
export function accesosPara(rol: string): AccesoRapido[] {
  return navegacionPara(rol).flatMap((g) =>
    g.entradas.flatMap<AccesoRapido>((e) => {
      if (e.proximamente || e.id === 'inicio') return []
      if (e.destino) return [{ to: e.destino.to, label: e.destino.label, modulo: null, icon: e.icon }]
      return (e.hijos ?? []).map((h) => ({ to: h.to, label: h.label, modulo: e.label, icon: e.icon }))
    }),
  )
}

/** Un importe por moneda. Nunca se suman monedas distintas ni se convierten. */
export interface ImporteMoneda {
  moneda: Moneda
  documentos: number
  importe: number
}

/** SIN MONEDA siempre al final, el resto como vienen (Informes ya las ordena). */
function ordenar(filas: ImporteMoneda[]): ImporteMoneda[] {
  return [...filas.filter((f) => f.moneda !== SIN_MONEDA), ...filas.filter((f) => f.moneda === SIN_MONEDA)]
}

export interface ResumenMonedas {
  /** Documentos de todas las monedas: contar sí se puede sumar. */
  documentos: number
  porMoneda: ImporteMoneda[]
}

export function cotizacionesAbiertas(p: PipelineComercial): ResumenMonedas {
  const porMoneda = ordenar(p.abiertas.map((a) => ({ moneda: a.moneda, documentos: a.documentos, importe: a.importe })))
  return { documentos: porMoneda.reduce((s, m) => s + m.documentos, 0), porMoneda }
}

/** Los tipos de documento que STEL numera, en castellano y en orden de uso. */
export function textoAutoridadStel(tipos: readonly ('quote' | 'sales_order' | 'delivery')[]): string {
  const nombres = { quote: 'cotizaciones', sales_order: 'pedidos', delivery: 'notas de entrega' }
  const lista = tipos.map((t) => nombres[t])
  if (lista.length <= 1) return lista.join('')
  return `${lista.slice(0, -1).join(', ')} y ${lista.at(-1)}`
}

// ── Pendientes (2026-12) ────────────────────────────────────────────────────
//
// «Atención hoy» contaba TODO: 403 cotizaciones abiertas, 52 pedidos por
// entregar y 3.836 mails sin responder, casi todo histórico de STEL que nadie
// va a reclamar. Un número así no se trabaja: se ignora. Ahora cada pendiente
// mira una ventana reciente y muestra los primeros, para entrar directo.

/** Cuántos días mira cada pendiente. */
export const VENTANA_PENDIENTES = { cotizaciones: 30, pedidos: 60, mails: 14 } as const

/** Las filas que se muestran debajo de cada número. */
export const FILAS_POR_PENDIENTE = 5

/** `YYYY-MM-DD` de hace `dias` días, en la fecha local (como los filtros). */
export function haceDias(dias: number, ahora: Date = new Date()): string {
  return new Date(ahora.getTime() - dias * 86_400_000).toLocaleDateString('sv-SE')
}

/** Un mail, lo mínimo para decidir si es reciente. */
export interface MailParaPendiente {
  ultimoMensajeEn: string | null
}

/**
 * Los mails de la ventana, y si puede haber más de los que se trajeron.
 *
 * La bandeja no filtra por fecha, pero viene ordenada de la más nueva a la más
 * vieja: alcanza con cortar donde empiezan los viejos. Si TODOS los traídos
 * son recientes, puede haber más atrás y el número se dice «N o más».
 */
export function mailsRecientes<T extends MailParaPendiente>(
  filas: readonly T[],
  dias: number,
  ahora: Date = new Date(),
): { filas: T[]; hayMas: boolean } {
  const limite = ahora.getTime() - dias * 86_400_000
  const recientes = filas.filter((f) => f.ultimoMensajeEn !== null && new Date(f.ultimoMensajeEn).getTime() >= limite)
  return { filas: recientes, hayMas: filas.length > 0 && recientes.length === filas.length }
}
