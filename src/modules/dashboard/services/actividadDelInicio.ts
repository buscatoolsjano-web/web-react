import { obtenerActividad } from '@/modules/informes/services/actividad'
import type { FilaActividad } from '@/modules/informes/types'
import { leerInicioOperativo } from './inicioOperativo'

/** La actividad del mes en curso, en el mismo viaje que los documentos en atención. */
export async function actividadDelInicio(companyId: string, mes: string | null): Promise<FilaActividad[]> {
  const junto = mes === null ? await leerInicioOperativo(companyId) : null
  // El respaldo es el que explica el error: sin permiso, mes futuro…
  return junto ? (junto.actividad as FilaActividad[]) : obtenerActividad(companyId, mes)
}
