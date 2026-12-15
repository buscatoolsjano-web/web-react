import type {
  EstadoCotizacion,
  EstadoOrden,
  EtapaOrden,
  MotivoPausa,
  ResultadoCheck,
  ResultadoFinal,
  TipoLineaCotizacion,
  TipoServicio,
} from '../types'

/**
 * Los tres ejes de estado de una orden, en castellano.
 *
 * Son independientes a propósito y no se mezclan en un solo `status`:
 *
 *   · `status` es el ciclo de vida del documento.
 *   · `stage` es dónde está el trabajo.
 *   · `quote_status` es del presupuesto.
 *
 * Un valor que no esté en la tabla se muestra crudo en vez de desaparecer.
 */

const ESTADOS: Record<EstadoOrden, string> = {
  open: 'Abierta',
  closed: 'Cerrada',
  cancelled: 'Cancelada',
}

/** Las cinco etapas del circuito real del legacy, en su orden. */
export const ETAPAS: { valor: EtapaOrden; etiqueta: string; femenina: boolean }[] = [
  // El género va acá porque las cinco etapas no coinciden: «Cotización
  // completada» pero «Torque completado». Con una sola palabra, tres de las
  // cinco quedaban mal escritas en pantalla.
  { valor: 'diagnosis', etiqueta: 'Diagnóstico', femenina: false },
  { valor: 'quotation', etiqueta: 'Cotización', femenina: true },
  { valor: 'repair', etiqueta: 'Reparación', femenina: true },
  { valor: 'torque', etiqueta: 'Torque', femenina: false },
  { valor: 'closing', etiqueta: 'Cierre', femenina: false },
]

/** Si la etapa lleva palabras en femenino. Las que no están, no. */
export function etapaEsFemenina(v: string): boolean {
  return ETAPAS.find((e) => e.valor === v)?.femenina ?? false
}

const COTIZACION: Record<EstadoCotizacion, string> = {
  pending: 'Pendiente',
  approved: 'Aprobada',
  rejected: 'Rechazada',
}

const SERVICIOS: Record<TipoServicio, string> = {
  corrective: 'Correctivo',
  preventive: 'Preventivo',
  general_review: 'Revisión general',
  calibration: 'Calibración',
  warranty: 'Garantía',
}

const RESULTADOS: Record<ResultadoCheck, string> = {
  ok: 'OK',
  nok: 'NOK',
  na: 'N/A',
}

export function etiquetaDeEstado(v: string): string {
  return ESTADOS[v as EstadoOrden] ?? v
}

export function etiquetaDeEtapa(v: string): string {
  return ETAPAS.find((e) => e.valor === v)?.etiqueta ?? v
}

export function etiquetaDeCotizacion(v: string): string {
  return COTIZACION[v as EstadoCotizacion] ?? v
}

export function etiquetaDeServicio(v: string): string {
  return SERVICIOS[v as TipoServicio] ?? v
}

export function etiquetaDeResultado(v: string): string {
  return RESULTADOS[v as ResultadoCheck] ?? v
}

export const OPCIONES_ESTADO = (Object.keys(ESTADOS) as EstadoOrden[])
  .map((v) => ({ valor: v, etiqueta: ESTADOS[v] }))
export const OPCIONES_COTIZACION = (Object.keys(COTIZACION) as EstadoCotizacion[])
  .map((v) => ({ valor: v, etiqueta: COTIZACION[v] }))
export const OPCIONES_SERVICIO = (Object.keys(SERVICIOS) as TipoServicio[])
  .map((v) => ({ valor: v, etiqueta: SERVICIOS[v] }))

/**
 * Los tres veredictos que devuelve `capacidad_torque()`.
 *
 * Los umbrales son los del servidor y no se tocan acá: Cpk ≥ 1,33 → capaz;
 * ≥ 1,00 → aceptable; menos → no capaz. Un valor desconocido se muestra crudo.
 */
const VEREDICTOS: Record<string, string> = {
  capaz: 'Capaz',
  aceptable: 'Aceptable',
  no_capaz: 'No capaz',
}

export function etiquetaDeVeredicto(v: string): string {
  return VEREDICTOS[v] ?? v
}

/**
 * Los cinco tipos de línea del CHECK de `maintenance_quote_lines`.
 *
 * `labour` es el default de la base y es lo que más se cotiza en un taller:
 * la mano de obra. `part` es el repuesto que se le COBRA al cliente, que no
 * es lo mismo que el repuesto que se consume del depósito.
 */
const TIPOS_LINEA: Record<TipoLineaCotizacion, string> = {
  labour: 'Mano de obra',
  part: 'Repuesto',
  freight: 'Flete',
  diagnosis: 'Diagnóstico',
  other: 'Otro',
}

export function etiquetaDeTipoLinea(v: string): string {
  return TIPOS_LINEA[v as TipoLineaCotizacion] ?? v
}

export const OPCIONES_TIPO_LINEA = (Object.keys(TIPOS_LINEA) as TipoLineaCotizacion[])
  .map((v) => ({ valor: v, etiqueta: TIPOS_LINEA[v] }))

/**
 * Las tres monedas que existen en `currencies`.
 *
 * No se inventa ninguna: la columna tiene FK a esa tabla, así que una cuarta
 * la rechazaría la base.
 */
export const MONEDAS = ['ARS', 'USD', 'EUR'] as const

/**
 * Qué se puede hacer con la cotización según su estado.
 *
 * `approved` y `rejected` son FINALES. Lo impone el servidor; acá sólo se
 * deja de ofrecer lo que iba a ser rechazado.
 */
export function editabilidadDeCotizacion(
  estadoCotizacion: string,
  estadoOrden: EstadoOrden,
): { lineas: boolean; moneda: boolean; resolver: boolean } {
  const abierta = estadoOrden === 'open'
  const pendiente = estadoCotizacion === 'pending'
  return {
    lineas: abierta && pendiente,
    moneda: abierta && pendiente,
    resolver: abierta && pendiente,
  }
}

/**
 * Los motivos de ingreso del app FEIN AccuTec. Lista abierta: el schema no
 * tiene CHECK sobre `entry_reason`, así que se puede escribir otro.
 */
export const MOTIVOS_INGRESO = [
  'MANTENIMIENTO PREVENTIVO',
  'FALLA DE CORTE',
  'FALLA MECÁNICA',
  'FALLA ELECTRÓNICA',
  'CALIBRACIÓN',
  'GARANTÍA',
] as const

/**
 * La condición visual con la que llega la herramienta, como en el app FEIN
 * AccuTec. Lista corta y cerrada en pantalla, pero la columna es texto libre:
 * los datos viejos (notas sueltas) siguen mostrándose tal cual.
 */
export const CONDICIONES_VISUALES = ['BUENA', 'REGULAR', 'MALA', 'MUY MALA'] as const

/**
 * La secuencia de etapas que corresponde a una orden, salteando las que están
 * marcadas como no requeridas.
 *
 * Es la misma cuenta que hace `app.etapas_requeridas()` del lado del servidor.
 * Acá existe para no ofrecer un botón que el servidor va a rechazar; **la que
 * manda es la del servidor**.
 */
export function etapasRequeridas(
  requiereReparacion: boolean,
  requiereTorque: boolean,
): EtapaOrden[] {
  const todas: (EtapaOrden | null)[] = [
    'diagnosis',
    'quotation',
    requiereReparacion ? 'repair' : null,
    requiereTorque ? 'torque' : null,
    'closing',
  ]
  return todas.filter((e): e is EtapaOrden => e !== null)
}

/**
 * Qué se hace en cada etapa (2026-12-14): la frase de «Paso siguiente» de la
 * orden, igual que en Ventas y Compras. Dice qué hacer y en qué pestaña, para
 * que alguien que nunca usó Mantenimiento sepa cómo seguir.
 */
const QUE_HACER: Record<EtapaOrden, string> = {
  diagnosis: 'Revisá el equipo y anotá el diagnóstico acá abajo.',
  quotation: 'Cargá en la pestaña «Cotización» lo que hay que cobrar y mandásela al cliente. Cuando la apruebe, seguí.',
  repair: 'Hacé la reparación, cargá en «Repuestos» lo que usaste y anotá qué se hizo.',
  torque: 'Medí el torque del equipo y cargá las mediciones en la pestaña «Torque».',
  closing: 'Mirá la pestaña «Cierre»: dice qué falta para cerrar la orden y entregar el equipo.',
}

export function pasoDeEtapa(actual: EtapaOrden, siguiente: EtapaOrden | null): string {
  const que = QUE_HACER[actual]
  return siguiente ? `${que} Después, «Avanzar a ${etiquetaDeEtapa(siguiente)}».` : que
}

/** La etapa siguiente, o `null` si ya está en la última. */
export function etapaSiguiente(
  actual: EtapaOrden,
  requiereReparacion: boolean,
  requiereTorque: boolean,
): EtapaOrden | null {
  const seq = etapasRequeridas(requiereReparacion, requiereTorque)
  const i = seq.indexOf(actual)
  return i >= 0 && i < seq.length - 1 ? (seq[i + 1] ?? null) : null
}

/** Las etapas anteriores a la actual: a cualquiera de ellas se puede volver. */
export function etapasAnteriores(
  actual: EtapaOrden,
  requiereReparacion: boolean,
  requiereTorque: boolean,
): EtapaOrden[] {
  const seq = etapasRequeridas(requiereReparacion, requiereTorque)
  const i = seq.indexOf(actual)
  return i > 0 ? seq.slice(0, i) : []
}

/**
 * Las tres situaciones de una etapa salteable, sin ambigüedad.
 *
 * Es la lectura de los dos campos que el schema garantiza con un CHECK:
 * «no requerida y completada» no existe.
 */
export type SituacionEtapa = 'pendiente' | 'completada' | 'no-requerida'

export function situacionDeEtapa(requerida: boolean, completadaEn: string | null): SituacionEtapa {
  if (!requerida) return 'no-requerida'
  return completadaEn === null ? 'pendiente' : 'completada'
}

/**
 * La situación de una etapa, concordando con su género.
 *
 * «Pendiente» es invariable y sirve para las cinco; «completada» y
 * «no requerida» no.
 */
export function etiquetaDeSituacion(s: SituacionEtapa, femenina = true): string {
  if (s === 'pendiente') return 'Pendiente'
  if (s === 'completada') return femenina ? 'Completada' : 'Completado'
  return femenina ? 'No requerida' : 'No requerido'
}

/** Qué se puede tocar según el estado. Lo impone el servidor; acá no se ofrece. */
export function editabilidadDe(estado: EstadoOrden): {
  cabecera: boolean
  etapa: boolean
  checks: boolean
  cancelar: boolean
} {
  const abierta = estado === 'open'
  return { cabecera: abierta, etapa: abierta, checks: abierta, cancelar: abierta }
}

/**
 * Los cuatro estados operativos del parque (Fase 29 · E8).
 *
 * Son los del panel anterior, con las mismas palabras: es lo que el taller
 * dice en voz alta. El orden NO es alfabético ni casual — va de lo que más
 * exige atención a lo que no exige ninguna, que es como se mira el tablero.
 */
export const ESTADOS_SERVICIO = [
  { valor: 'en_espera', etiqueta: 'En espera', tono: 'warning' },
  { valor: 'cotizacion_pendiente', etiqueta: 'Cotiz. pendiente', tono: 'info' },
  { valor: 'en_servicio', etiqueta: 'En servicio', tono: 'info' },
  { valor: 'ok', etiqueta: 'OK', tono: 'success' },
] as const

export function etiquetaDeEstadoServicio(v: string): string {
  return ESTADOS_SERVICIO.find((e) => e.valor === v)?.etiqueta ?? v
}

/** Por qué se pausó una orden: los cinco motivos del taller. */
export const MOTIVOS_PAUSA: { valor: MotivoPausa; etiqueta: string }[] = [
  { valor: 'sin_repuesto', etiqueta: 'Sin repuesto' },
  { valor: 'repuesto_con_falla', etiqueta: 'Repuesto con falla' },
  { valor: 'urgencia', etiqueta: 'Entró una urgencia' },
  { valor: 'espera_cliente', etiqueta: 'Esperando al cliente' },
  { valor: 'otro', etiqueta: 'Otro' },
]

export function etiquetaDeMotivoPausa(v: string | null): string | null {
  if (v === null) return null
  return MOTIVOS_PAUSA.find((m) => m.valor === v)?.etiqueta ?? v
}

/** Cómo termina el servicio, que el cierre exige. */
export const RESULTADOS_FINALES: { valor: ResultadoFinal; etiqueta: string }[] = [
  { valor: 'aprobada', etiqueta: 'Aprobada' },
  { valor: 'calibrada', etiqueta: 'Calibrada' },
  { valor: 'reprobada', etiqueta: 'Reprobada' },
  { valor: 'espera_repuesto', etiqueta: 'En espera de repuesto' },
]

export function etiquetaDeResultadoFinal(v: string | null): string | null {
  if (v === null) return null
  return RESULTADOS_FINALES.find((m) => m.valor === v)?.etiqueta ?? v
}

const ESTADOS_LOTE: Record<string, string> = {
  open: 'Abierto',
  approved: 'Aprobado',
  rejected: 'Rechazado',
}

/** El estado de un lote de cotización, en castellano. */
export function etiquetaDeLote(v: string): string {
  return ESTADOS_LOTE[v] ?? v
}
