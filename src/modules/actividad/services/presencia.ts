import { supabase } from '@/services/supabase/client'
import { REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from '@supabase/supabase-js'
import { unaPorPersona, type PresenteEquipo } from '../lib/frases'

/**
 * Quién está conectado ahora y en qué pantalla (2026-12-17).
 *
 * Presencia de Realtime en un canal PRIVADO `equipo:<empresa>`: la base sólo
 * deja entrar a la gente de esa empresa (políticas sobre realtime.messages).
 * Cada pestaña anuncia su ruta; al cerrarla, Realtime la saca sola —no hay
 * latidos ni «visto hace 2 minutos»—.
 *
 * La lista vive acá, fuera de React, y las pantallas la leen con
 * `useSyncExternalStore`: el layout conecta una sola vez y cualquiera la mira.
 */

let lista: PresenteEquipo[] = []
let conectada = false
let yo: string | null = null
const oyentes = new Set<() => void>()

function avisar(nueva: PresenteEquipo[], estaConectada = conectada) {
  lista = nueva
  conectada = estaConectada
  for (const o of oyentes) o()
}

/**
 * Si la presencia está andando. Con el canal caído, «no está en la lista» no
 * quiere decir «no está conectado»: el chat vuelve a la última conexión.
 */
export function presenciaConectada(): boolean {
  return conectada
}

export function suscribirPresencia(oyente: () => void): () => void {
  oyentes.add(oyente)
  return () => {
    oyentes.delete(oyente)
  }
}

export function presentes(): PresenteEquipo[] {
  return lista
}

export interface ConexionPresencia {
  mover: (ruta: string) => void
  salir: () => void
}

function leer(canal: RealtimeChannel): PresenteEquipo[] {
  const estado = canal.presenceState<PresenteEquipo>()
  const metas: PresenteEquipo[] = []
  for (const grupo of Object.values(estado)) {
    for (const m of grupo) {
      if (typeof m.userId === 'string' && typeof m.ruta === 'string') {
        metas.push({ userId: m.userId, nombre: String(m.nombre ?? 'Alguien'), ruta: m.ruta, desde: String(m.desde ?? '') })
      }
    }
  }
  return unaPorPersona(metas, yo)
}

export function conectarPresencia(
  companyId: string,
  persona: { userId: string; nombre: string },
  rutaInicial: string,
): ConexionPresencia {
  yo = persona.userId
  let ruta = rutaInicial
  let listo = false
  const canal = supabase.channel(`equipo:${companyId}`, {
    config: { private: true, presence: { key: persona.userId } },
  })

  const anunciar = () => {
    if (!listo) return
    void canal.track({ userId: persona.userId, nombre: persona.nombre, ruta, desde: new Date().toISOString() })
  }

  canal
    .on('presence', { event: 'sync' }, () => avisar(leer(canal), true))
    .subscribe((estado) => {
      if (estado === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
        listo = true
        anunciar()
      } else if (
        estado === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR ||
        estado === REALTIME_SUBSCRIBE_STATES.TIMED_OUT ||
        estado === REALTIME_SUBSCRIBE_STATES.CLOSED
      ) {
        avisar(lista, false)
      }
    })

  return {
    mover(nueva: string) {
      if (nueva === ruta) return
      ruta = nueva
      anunciar()
    },
    salir() {
      listo = false
      void supabase.removeChannel(canal)
      avisar([], false)
    },
  }
}
