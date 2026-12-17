import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js'
import { supabase } from '@/services/supabase/client'

/**
 * «Está escribiendo…» (2026-12-18).
 *
 * Un canal privado de Realtime por conversación (`escribiendo:<id>`): la base
 * sólo deja entrar a sus participantes. No pasa por la base de datos ni queda
 * guardado: es un aviso que dura unos segundos.
 */

const CADA_MS = 2500
const DURA_MS = 5000

export interface CanalEscribiendo {
  /** Llamar en cada tecla: avisa como mucho cada 2,5 s. */
  tecleo: () => void
  /** Al mandar el mensaje: deja de figurar escribiendo enseguida. */
  paro: () => void
  salir: () => void
}

export function abrirCanalEscribiendo(
  conversacionId: string,
  yo: { userId: string; nombre: string },
  alCambiar: (nombres: string[]) => void,
): CanalEscribiendo {
  let listo = false
  let ultimoAviso = 0
  const escribiendo = new Map<string, { nombre: string; hasta: ReturnType<typeof setTimeout> }>()
  const publicar = () => alCambiar([...escribiendo.values()].map((e) => e.nombre).sort())

  const sacar = (userId: string) => {
    const e = escribiendo.get(userId)
    if (!e) return
    clearTimeout(e.hasta)
    escribiendo.delete(userId)
    publicar()
  }

  const canal = supabase.channel(`escribiendo:${conversacionId}`, { config: { private: true } })
  canal
    .on('broadcast', { event: 'escribiendo' }, ({ payload }) => {
      const p = payload as { userId?: unknown; nombre?: unknown }
      if (typeof p.userId !== 'string' || p.userId === yo.userId) return
      const previo = escribiendo.get(p.userId)
      if (previo) clearTimeout(previo.hasta)
      const userId = p.userId
      escribiendo.set(userId, { nombre: typeof p.nombre === 'string' ? p.nombre : 'Alguien', hasta: setTimeout(() => sacar(userId), DURA_MS) })
      publicar()
    })
    .on('broadcast', { event: 'paro' }, ({ payload }) => {
      const p = payload as { userId?: unknown }
      if (typeof p.userId === 'string') sacar(p.userId)
    })
    .subscribe((estado) => {
      if (estado === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) listo = true
    })

  return {
    tecleo() {
      const ahora = Date.now()
      if (!listo || ahora - ultimoAviso < CADA_MS) return
      ultimoAviso = ahora
      void canal.send({ type: 'broadcast', event: 'escribiendo', payload: { userId: yo.userId, nombre: yo.nombre } })
    },
    paro() {
      if (!listo || ultimoAviso === 0) return
      ultimoAviso = 0
      void canal.send({ type: 'broadcast', event: 'paro', payload: { userId: yo.userId } })
    },
    salir() {
      listo = false
      for (const e of escribiendo.values()) clearTimeout(e.hasta)
      escribiendo.clear()
      void supabase.removeChannel(canal)
    },
  }
}
