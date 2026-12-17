import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/useAuth'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import {
  abrirChatDirecto,
  documentosDeChat,
  enviarMensaje,
  lecturasDeChat,
  listarChats,
  marcarChatLeido,
  mensajesDeChat,
  usuariosParaChat,
} from '../services/chat'
import { suscribirChat, suscribirLecturas, type EstadoCanal } from '../services/realtime'
import { abrirCanalEscribiendo, type CanalEscribiendo } from '../services/escribiendo'
import { numerosDeDocumento } from '../lib/conversacion'
import type { MensajeChat, UsuarioDeChat } from '../types'

/**
 * `companyId` va primero en cada clave, como en el resto de los módulos: dos
 * empresas nunca comparten caché, y cambiar de empresa no deja conversaciones
 * de la otra en pantalla.
 */
export const claves = {
  todo: (companyId: string | null) => ['chat', companyId] as const,
  lista: (companyId: string | null) => ['chat', companyId, 'conversaciones'] as const,
  usuarios: (companyId: string | null) => ['chat', companyId, 'usuarios'] as const,
  mensajes: (companyId: string | null, id: string | null) => ['chat', companyId, 'mensajes', id] as const,
  sinLeer: (companyId: string | null) => ['nav', companyId, 'sin-leer', 'chat'] as const,
  lecturas: (companyId: string | null, id: string | null) => ['chat', companyId, 'lecturas', id] as const,
  documentos: (companyId: string | null, numeros: string) => ['chat', companyId, 'documentos', numeros] as const,
}

function useCompany(): string | null {
  return useEmpresa().activa?.companyId ?? null
}

export function useConversaciones() {
  const companyId = useCompany()
  return useQuery({
    queryKey: claves.lista(companyId),
    queryFn: () => listarChats(companyId!),
    enabled: companyId !== null,
    // Realtime la mantiene al día: no hace falta volver a pedirla sola.
    staleTime: 5 * 60_000,
  })
}

export function useUsuariosParaChat() {
  const companyId = useCompany()
  return useQuery({
    queryKey: claves.usuarios(companyId),
    queryFn: () => usuariosParaChat(companyId!),
    enabled: companyId !== null,
    staleTime: 10 * 60_000,
  })
}

export function useMensajes(conversacionId: string | null) {
  const companyId = useCompany()
  const miId = useAuth().user?.id ?? ''
  return useQuery({
    queryKey: claves.mensajes(companyId, conversacionId),
    queryFn: () => mensajesDeChat(conversacionId!, miId),
    enabled: companyId !== null && conversacionId !== null && miId !== '',
    staleTime: 5 * 60_000,
  })
}

export function useAbrirChat() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (otroUsuarioId: string) => abrirChatDirecto(companyId!, otroUsuarioId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: claves.lista(companyId) }),
  })
}

/**
 * Mandar un mensaje a una persona.
 *
 * Si todavía no hablaron, primero crea la conversación (Fase 28 · E16): en la
 * lista la fila figuraba sin una, porque la lista muestra a todo el equipo. Va
 * junto y no en dos pasos de la pantalla para que no quede una conversación
 * vacía si el envío falla.
 *
 * No se parchea la caché con el mensaje propio: el `INSERT` vuelve por
 * realtime y lo trae con su id y su hora de servidor. Escribirlo dos veces
 * —una a mano y otra por el evento— era el camino corto al mensaje duplicado.
 */
export function useEnviarMensaje() {
  const companyId = useCompany()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      conversacionId,
      personaId,
      texto,
    }: {
      conversacionId: string | null
      personaId: string | null
      texto: string
    }) => {
      const id = conversacionId ?? (personaId ? await abrirChatDirecto(companyId!, personaId) : null)
      if (id === null) throw new Error('No sé a quién mandarle el mensaje')
      await enviarMensaje(id, texto)
      return id
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: claves.mensajes(companyId, id) })
      void qc.invalidateQueries({ queryKey: claves.lista(companyId) })
    },
  })
}

/**
 * Marcar leída la conversación abierta.
 *
 * Se dispara cuando la conversación cambia y cuando llegan mensajes nuevos
 * mientras está abierta: si la estás mirando, ya la leíste.
 */
export function useMarcarLeido(conversacionId: string | null, cuantosMensajes: number) {
  const companyId = useCompany()
  const qc = useQueryClient()

  useEffect(() => {
    if (conversacionId === null || cuantosMensajes === 0) return
    let vivo = true
    void marcarChatLeido(conversacionId)
      .then(() => {
        if (!vivo) return
        void qc.invalidateQueries({ queryKey: claves.lista(companyId) })
        void qc.invalidateQueries({ queryKey: claves.sinLeer(companyId) })
      })
      // Que falle marcar leído no puede romper la pantalla: lo peor que pasa
      // es que el globito siga mostrando un número de más.
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [conversacionId, cuantosMensajes, companyId, qc])
}

/**
 * El canal en vivo del chat.
 *
 * Se monta en DOS lugares: en el shell (`AppLayout`), siempre, para que el
 * globito de sin leer se actualice al instante desde cualquier pantalla y la
 * conversación abierta reciba los mensajes sin esperar a mandar uno; y en la
 * pantalla de Chat, para su indicador de conexión. Las dos suscripciones
 * invalidan las mismas claves —TanStack Query deduplica el refetch—, así que la
 * redundancia no cuesta. `habilitado` deja que el shell no abra el canal para
 * quien no usa el chat (un cliente externo).
 */
export function useRealtimeChat(habilitado = true): { canal: EstadoCanal; reconectar: () => void } {
  const companyId = useCompany()
  const qc = useQueryClient()
  const miId = useAuth().user?.id ?? null
  const navegar = useNavigate()
  const { pathname } = useLocation()
  // En refs: el canal no se tiene que reabrir cada vez que cambia la ruta.
  const ruta = useRef(pathname)
  const ir = useRef(navegar)
  useEffect(() => {
    ruta.current = pathname
    ir.current = navegar
  }, [pathname, navegar])
  const [canal, setCanal] = useState<EstadoCanal>('conectando')
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    if (!companyId || !habilitado) return
    return suscribirChat(companyId, {
      canal: setCanal,
      mensaje: (c) => {
        const fila = c.new as { conversacion_id?: string; autor_id?: string; texto?: string } | null
        if (fila?.autor_id && fila.autor_id !== miId && companyId) {
          const usuarios = qc.getQueryData<UsuarioDeChat[]>(claves.usuarios(companyId)) ?? []
          avisarEnElEscritorio({
            quien: usuarios.find((u) => u.id === fila.autor_id)?.nombre ?? 'Alguien del equipo',
            texto: fila.texto ?? '',
            conversacionId: fila.conversacion_id ?? '',
            mirandoElChat: ruta.current === '/chat' && document.visibilityState === 'visible',
            abrir: () => void ir.current('/chat'),
          })
        }
        // La lista cambia de orden y de contador con cualquier mensaje; los
        // mensajes, sólo los de esa conversación.
        void qc.invalidateQueries({ queryKey: claves.lista(companyId) })
        void qc.invalidateQueries({ queryKey: claves.sinLeer(companyId) })
        if (fila?.conversacion_id) {
          void qc.invalidateQueries({ queryKey: claves.mensajes(companyId, fila.conversacion_id) })
        }
      },
    })
  }, [companyId, qc, intento, habilitado, miId])

  return {
    canal,
    reconectar: () => {
      void qc.invalidateQueries({ queryKey: claves.todo(companyId) })
      setIntento((n) => n + 1)
    },
  }
}

/**
 * El aviso del sistema operativo cuando llega un mensaje (2026-12-18). Sólo si
 * la persona lo permitió y no está mirando el chat: con el chat a la vista el
 * aviso sobra. `tag` junta los de una misma conversación en uno.
 */
function avisarEnElEscritorio(p: {
  quien: string
  texto: string
  conversacionId: string
  mirandoElChat: boolean
  abrir: () => void
}) {
  if (p.mirandoElChat || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try {
    const n = new Notification(`Mensaje de ${p.quien}`, { body: p.texto.slice(0, 200), tag: `chat:${p.conversacionId}` })
    n.onclick = () => {
      window.focus()
      p.abrir()
      n.close()
    }
  } catch {
    // Algunos navegadores (Android) sólo avisan desde un service worker: ahí no hay aviso.
  }
}

/** Hasta dónde leyó cada uno de los otros; se actualiza solo (2026-12-18). */
export function useLecturas(conversacionId: string | null) {
  const companyId = useCompany()
  const miId = useAuth().user?.id ?? ''
  const qc = useQueryClient()
  useEffect(() => {
    if (!conversacionId) return
    return suscribirLecturas(conversacionId, () =>
      void qc.invalidateQueries({ queryKey: claves.lecturas(companyId, conversacionId) }),
    )
  }, [conversacionId, companyId, qc])
  return useQuery({
    queryKey: claves.lecturas(companyId, conversacionId),
    queryFn: () => lecturasDeChat(conversacionId!, miId),
    enabled: companyId !== null && conversacionId !== null && miId !== '',
    staleTime: 5 * 60_000,
  })
}

/** Los números de documento de la charla que existen, para dibujarlos como enlace. */
export function useDocumentosDeChat(mensajes: readonly MensajeChat[]) {
  const companyId = useCompany()
  const numeros = useMemo(() => numerosDeDocumento(mensajes.map((m) => m.texto)), [mensajes])
  return useQuery({
    queryKey: claves.documentos(companyId, numeros.join(',')),
    queryFn: () => documentosDeChat(companyId!, numeros),
    enabled: companyId !== null && numeros.length > 0,
    staleTime: 10 * 60_000,
  })
}

/** Quién está escribiendo en la conversación abierta, y cómo avisar que escribo yo. */
export function useEscribiendo(conversacionId: string | null, nombre: string) {
  const miId = useAuth().user?.id ?? null
  const [estado, setEstado] = useState<{ conv: string | null; nombres: string[] }>({ conv: null, nombres: [] })
  const canal = useRef<CanalEscribiendo | null>(null)
  useEffect(() => {
    if (!conversacionId || !miId) return
    const c = abrirCanalEscribiendo(conversacionId, { userId: miId, nombre }, (nombres) =>
      setEstado({ conv: conversacionId, nombres }),
    )
    canal.current = c
    return () => {
      c.salir()
      canal.current = null
    }
  }, [conversacionId, miId, nombre])
  return {
    nombres: estado.conv === conversacionId ? estado.nombres : [],
    tecleo: () => canal.current?.tecleo(),
    paro: () => canal.current?.paro(),
  }
}
