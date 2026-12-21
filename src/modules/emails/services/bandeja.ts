import { supabase } from '@/services/supabase/client'
import { COLORES_ETIQUETA } from '../types'
import type {
  ClaseSugerencia,
  ClienteVinculado,
  ColorEtiqueta,
  CuentaEmail,
  EstadoHilo,
  EstadoTrabajo,
  EtiquetaEmail,
  FiltrosEmails,
  HiloIndice,
  PaginaBandeja,
  SugerenciaCliente,
  UsuarioAsignable,
} from '../types'

/**
 * El índice y el trabajo del ERP, en Supabase.
 *
 * NADA de acá habla con Gmail, y nada de acá trae un cuerpo: el listado sale
 * de `email_threads`, que no tiene dónde guardarlo.
 */

function fallo(que: string, error: { message: string }): never {
  throw new Error(`${que}: ${error.message}`)
}

export async function listarCuentas(companyId: string): Promise<CuentaEmail[]> {
  const { data, error } = await supabase
    .from('email_accounts')
    .select('id, email_address, display_name, sync_error, sync_error_at, last_synced_at, owner_user_id')
    .eq('company_id', companyId)
    .eq('active', true)
    .order('email_address')
  if (error) fallo('No se pudieron leer las cuentas de correo', error)
  return (data ?? []).map((c) => ({
    id: c.id,
    direccion: c.email_address,
    nombre: c.display_name,
    errorSync: c.sync_error,
    errorSyncEn: c.sync_error_at,
    ultimaSync: c.last_synced_at,
    propia: c.owner_user_id !== null,
  }))
}

/**
 * El `jsonb` de etiquetas que devuelve la RPC, ya tipado.
 *
 * Un color que no sea de los seis del sistema cae en `neutral` en vez de
 * pintar una clase que no existe: el CHECK de la base lo impide, pero acá no
 * se confía en eso para elegir una clase de CSS.
 */
function comoEtiquetas(bruto: unknown): EtiquetaEmail[] {
  if (!Array.isArray(bruto)) return []
  return bruto.flatMap((e) => {
    if (typeof e !== 'object' || e === null) return []
    const { id, nombre, color } = e as Record<string, unknown>
    if (typeof id !== 'string' || typeof nombre !== 'string') return []
    const tono = (COLORES_ETIQUETA as readonly string[]).includes(String(color))
      ? (color as ColorEtiqueta)
      : 'neutral'
    return [{ id, nombre, color: tono }]
  })
}

export async function listarBandeja(companyId: string, f: FiltrosEmails): Promise<PaginaBandeja> {
  const { data, error } = await supabase.rpc('listar_bandeja_email', {
    p_company: companyId,
    p_account: f.cuenta,
    p_q: f.q.trim() || null,
    p_sin_leer: f.soloNoLeidos,
    p_estado: f.estado,
    p_asignado: f.asignado,
    p_cliente: f.cliente,
    p_adjuntos: f.soloConAdjuntos,
    p_carpeta: f.carpeta,
    /*
     * «Sin responder» es un concepto y dos flags. El último mensaje tiene que
     * haber ENTRADO (`p_sin_responder`) y nadie tiene que haberlo dado por
     * resuelto (`p_excluir_resueltos`). Con el primero solo, un hilo que
     * alguien ya atendió seguiría apareciendo como si esperara.
     */
    p_sin_responder: f.soloSinResponder,
    p_excluir_resueltos: f.soloSinResponder,
    p_etiqueta: f.etiqueta,
    p_limite: f.porPagina,
    p_offset: (f.pagina - 1) * f.porPagina,
  })
  if (error) fallo('No se pudo leer la bandeja', error)
  const filas = data ?? []
  return {
    filas: filas.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      gmailThreadId: r.gmail_thread_id,
      asunto: r.subject,
      extracto: r.snippet,
      ultimoMensajeEn: r.last_message_at,
      ultimoRemitente: r.last_message_from,
      ultimaDireccion: r.last_message_dir === 'in' || r.last_message_dir === 'out' ? r.last_message_dir : null,
      participantes: r.participants,
      cantidadMensajes: r.message_count,
      tieneAdjuntos: r.has_attachments,
      estado: r.workflow_status as EstadoTrabajo,
      asignadoA: r.assigned_to,
      asignadoNombre: r.assigned_name,
      clienteId: r.customer_id,
      clienteNombre: r.customer_name,
      vinculoOrigen: r.vinculo_origen,
      sinLeer: r.sin_leer,
      eliminado: r.eliminado ?? false,
      etiquetas: comoEtiquetas(r.etiquetas),
    })),
    total: Number(filas[0]?.total ?? 0),
    totalSinLeer: Number(filas[0]?.total_sin_leer ?? 0),
  }
}

export async function obtenerHilo(companyId: string, id: string): Promise<HiloIndice | null> {
  const { data, error } = await supabase
    .from('email_threads')
    .select('id, account_id, gmail_thread_id, subject, participants, last_message_at, message_count, has_attachments')
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  if (error) fallo('No se pudo leer el hilo', error)
  if (!data) return null
  return {
    id: data.id,
    accountId: data.account_id,
    gmailThreadId: data.gmail_thread_id,
    asunto: data.subject,
    participantes: data.participants,
    ultimoMensajeEn: data.last_message_at,
    cantidadMensajes: data.message_count,
    tieneAdjuntos: data.has_attachments,
  }
}

/** Sin fila de estado, el hilo es `pendiente` y no tiene nada asignado. */
export async function obtenerEstado(accountId: string, gmailThreadId: string): Promise<EstadoHilo> {
  const { data, error } = await supabase
    .from('email_thread_state')
    .select('workflow_status, assigned_to, customer_id, customer_contact_id, vinculo_origen')
    .eq('account_id', accountId)
    .eq('gmail_thread_id', gmailThreadId)
    .maybeSingle()
  if (error) fallo('No se pudo leer el estado del hilo', error)
  return {
    estado: (data?.workflow_status as EstadoTrabajo | undefined) ?? 'pendiente',
    asignadoA: data?.assigned_to ?? null,
    clienteId: data?.customer_id ?? null,
    contactoId: data?.customer_contact_id ?? null,
    vinculoOrigen: data?.vinculo_origen ?? null,
  }
}

export async function usuariosAsignables(companyId: string): Promise<UsuarioAsignable[]> {
  const { data, error } = await supabase.rpc('usuarios_asignables_email', { p_company: companyId })
  if (error) fallo('No se pudieron leer los usuarios', error)
  return (data ?? []).map((u) => ({ id: u.user_id, nombre: u.full_name }))
}

export async function sugerenciasCliente(accountId: string, gmailThreadId: string): Promise<SugerenciaCliente[]> {
  const { data, error } = await supabase.rpc('sugerencias_cliente_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
  })
  if (error) fallo('No se pudieron calcular las sugerencias', error)
  return (data ?? []).map((s) => ({
    clienteId: s.customer_id,
    clienteNombre: s.customer_name ?? 'Cliente sin nombre',
    contactoId: s.contact_id,
    contactoNombre: s.contact_name,
    direccion: s.direccion,
    clase: s.clase as ClaseSugerencia,
  }))
}

export async function clienteVinculado(companyId: string, clienteId: string): Promise<ClienteVinculado | null> {
  const [cliente, contactos] = await Promise.all([
    supabase
      .from('customers')
      .select('id, legal_name, trade_name, legacy_ref')
      .eq('company_id', companyId)
      .eq('id', clienteId)
      .maybeSingle(),
    supabase
      .from('customer_contacts')
      .select('id, full_name, email, phone')
      .eq('company_id', companyId)
      .eq('customer_id', clienteId)
      .order('is_default', { ascending: false })
      .limit(5),
  ])
  if (cliente.error) fallo('No se pudo leer el cliente', cliente.error)
  if (contactos.error) fallo('No se pudieron leer los contactos', contactos.error)
  if (!cliente.data) return null
  return {
    id: cliente.data.id,
    nombre: cliente.data.trade_name?.trim() || cliente.data.legal_name,
    referencia: cliente.data.legacy_ref,
    contactos: (contactos.data ?? []).map((c) => ({
      id: c.id,
      nombre: c.full_name,
      email: c.email,
      telefono: c.phone,
    })),
  }
}

export interface ClienteEncontrado {
  id: string
  nombre: string
  referencia: string | null
}

/** Para vincular a mano. Como mucho 10 filas: son 1.010 clientes. */
export async function buscarClientes(companyId: string, texto: string): Promise<ClienteEncontrado[]> {
  const t = texto.trim()
  if (t.length < 2) return []
  const patron = `%${t.replace(/[\\%_,()]/g, ' ')}%`
  const { data, error } = await supabase
    .from('customers')
    .select('id, legal_name, trade_name, legacy_ref')
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .or(`legal_name.ilike.${patron},trade_name.ilike.${patron},legacy_ref.ilike.${patron}`)
    .order('legal_name')
    .limit(10)
  if (error) fallo('No se pudo buscar clientes', error)
  return (data ?? []).map((c) => ({
    id: c.id,
    nombre: c.trade_name?.trim() || c.legal_name,
    referencia: c.legacy_ref,
  }))
}

// ── Acciones: siempre por RPC, nunca un UPDATE desde el navegador ─────────

export async function marcarLeido(accountId: string, gmailThreadId: string): Promise<void> {
  const { error } = await supabase.rpc('marcar_hilo_leido_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
  })
  if (error) fallo('No se pudo marcar como leído', error)
}

export async function asignar(accountId: string, gmailThreadId: string, usuario: string | null): Promise<void> {
  const { error } = await supabase.rpc('asignar_hilo_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
    p_usuario: usuario,
  })
  if (error) fallo('No se pudo asignar', error)
}

export async function cambiarEstado(accountId: string, gmailThreadId: string, estado: EstadoTrabajo): Promise<void> {
  const { error } = await supabase.rpc('cambiar_estado_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
    p_estado: estado,
  })
  if (error) fallo('No se pudo cambiar el estado', error)
}

export async function vincularCliente(
  accountId: string,
  gmailThreadId: string,
  cliente: { id: string; contactoId: string | null; origen: ClaseSugerencia | 'manual' } | null,
): Promise<void> {
  const { error } = await supabase.rpc('vincular_cliente_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
    p_customer: cliente?.id ?? null,
    p_contacto: cliente?.contactoId ?? null,
    p_origen: cliente?.origen ?? 'manual',
  })
  if (error) fallo(cliente ? 'No se pudo vincular el cliente' : 'No se pudo desvincular el cliente', error)
}

// ── Etiquetas del ERP (Fase 28 · E8) ──────────────────────────────────────

/** Las etiquetas de la empresa. Son pocas: se cachean con staleTime largo. */
export async function listarEtiquetas(companyId: string): Promise<EtiquetaEmail[]> {
  const { data, error } = await supabase
    .from('email_labels')
    .select('id, nombre, color')
    .eq('company_id', companyId)
    .order('nombre')
  if (error) fallo('No se pudieron leer las etiquetas', error)
  return comoEtiquetas(data ?? [])
}

/** Crear (`id` null) o renombrar. El nombre es único por empresa. */
export async function guardarEtiqueta(
  companyId: string,
  datos: { id: string | null; nombre: string; color: ColorEtiqueta },
): Promise<void> {
  const { error } = await supabase.rpc('guardar_etiqueta_email', {
    p_company: companyId,
    p_nombre: datos.nombre,
    p_color: datos.color,
    p_id: datos.id,
  })
  if (error) fallo(datos.id ? 'No se pudo renombrar la etiqueta' : 'No se pudo crear la etiqueta', error)
}

/** Borra la etiqueta y la saca de todos los hilos. Ningún correo se toca. */
export async function borrarEtiqueta(labelId: string): Promise<void> {
  const { error } = await supabase.rpc('borrar_etiqueta_email', { p_label: labelId })
  if (error) fallo('No se pudo borrar la etiqueta', error)
}

export async function etiquetarHilo(
  accountId: string,
  gmailThreadId: string,
  labelId: string,
  poner: boolean,
): Promise<void> {
  const { error } = await supabase.rpc('etiquetar_hilo_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
    p_label: labelId,
    p_poner: poner,
  })
  if (error) fallo(poner ? 'No se pudo poner la etiqueta' : 'No se pudo sacar la etiqueta', error)
}

/**
 * Sacar un hilo de la bandeja, o devolverlo (Fase 28 · E2).
 *
 * **No borra nada en Gmail.** El navegador nunca habla con Gmail, y escribir
 * allá es del servicio de correo, que no vive en este repo. Lo que hace es
 * marcarlo como eliminado en el ERP: desaparece de la bandeja y de los
 * contadores, y queda en la carpeta «Eliminados» con su «Restaurar».
 */
export async function eliminarHilo(accountId: string, gmailThreadId: string, eliminar: boolean): Promise<void> {
  const { error } = await supabase.rpc('eliminar_hilo_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
    p_eliminar: eliminar,
  })
  if (error) fallo(eliminar ? 'No se pudo eliminar el hilo' : 'No se pudo restaurar el hilo', error)
}

/**
 * Cuántos hilos sin leer hay, y nada más (Fase 27 · E3).
 *
 * Lo pide el contador del menú. Es la MISMA RPC que la bandeja —no hay una
 * segunda definición de «sin leer»— pidiendo una sola fila: el total viene
 * repetido en cada una, así que traer cincuenta para contar sería pagar la
 * bandeja entera para dibujar un número.
 *
 * Sólo Recibidos (2026-12), como el número de Gmail: con «Todos» contaba
 * también unos 1.500 archivados sin leer —listas y avisos que nunca pasan por
 * la bandeja de entrada— y el globito no bajaba nunca.
 */
export async function contarSinLeer(companyId: string): Promise<number> {
  const { data, error } = await supabase.rpc('listar_bandeja_email', {
    p_company: companyId,
    p_carpeta: 'recibidos',
    p_sin_leer: true,
    p_limite: 1,
    p_offset: 0,
  })
  if (error) fallo('No se pudo contar los correos sin leer', error)
  return Number(data?.[0]?.total_sin_leer ?? 0)
}

/** Un correo asignado a alguien y todavía sin leer, para las notificaciones. */
export interface CorreoAsignado {
  id: string
  de: string
  asunto: string
  resumen: string | null
  cuando: string | null
}

/**
 * Los correos asignados A UNA PERSONA y sin leer (Fase 33 · E1).
 *
 * `p_asignado` es lo que los hace «suyos». Sin ese filtro serían los sin leer
 * de toda la empresa, que es el número del menú: que a alguien le asignen un
 * correo a OTRO no es una notificación para uno.
 */
export async function asignadosAMi(companyId: string, userId: string): Promise<CorreoAsignado[]> {
  const { data, error } = await supabase.rpc('listar_bandeja_email', {
    p_company: companyId,
    p_asignado: userId,
    p_sin_leer: true,
    p_limite: 15,
    p_offset: 0,
  })
  if (error) fallo('No se pudieron leer tus correos asignados', error)

  return (data ?? []).map((h) => ({
    id: String(h.id),
    de: h.last_message_from ?? 'Alguien',
    asunto: h.subject ?? '(sin asunto)',
    resumen: h.snippet ?? null,
    cuando: h.last_message_at ?? null,
  }))
}

/**
 * Quién del equipo mandó cada mensaje del hilo que salió por el ERP
 * (info@ en equipo, 2026-12-17). La clave es el id de Gmail del mensaje.
 * Lo que salió desde Gmail directo no está: ahí no se sabe quién fue.
 */
export async function enviadosPorHilo(accountId: string, gmailThreadId: string): Promise<Map<string, string>> {
  const { data, error } = await supabase.rpc('enviados_por_hilo_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
  })
  if (error) fallo('No se pudo leer quién mandó cada mensaje', error)
  return new Map((data ?? []).map((r) => [r.gmail_message_id, r.nombre]))
}

/** Otro del equipo ya contestó el hilo: quién (si se sabe) y cuándo. */
export interface RespuestaAjena {
  quien: string | null
  cuando: string | null
  desdeGmail: boolean
}

/**
 * Si el último mensaje del hilo ya es una respuesta nuestra que NO mandó
 * quien está mirando. Sirve para avisar antes de contestar, así el cliente no
 * recibe dos respuestas. `null` = nada que avisar.
 */
export async function respuestaAjena(accountId: string, gmailThreadId: string): Promise<RespuestaAjena | null> {
  const { data, error } = await supabase.rpc('respuesta_ajena_email', {
    p_account: accountId,
    p_thread: gmailThreadId,
  })
  if (error) fallo('No se pudo ver si alguien ya contestó', error)
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const quien = data['quien']
  const cuando = data['cuando']
  return {
    quien: typeof quien === 'string' ? quien : null,
    cuando: typeof cuando === 'string' ? cuando : null,
    desdeGmail: data['desde_gmail'] === true,
  }
}

/** Un hilo que otra persona me asignó, para la campanita. */
export interface AsignacionParaMi {
  id: string
  asunto: string
  de: string
  asignadoPor: string
  cuando: string
}

/** Lo que otros me asignaron en los últimos 7 días y sigue a mi cargo. */
export async function asignacionesParaMi(companyId: string): Promise<AsignacionParaMi[]> {
  const { data, error } = await supabase.rpc('email_asignaciones_para_mi', { p_company: companyId })
  if (error) fallo('No se pudieron leer los correos que te asignaron', error)
  return (data ?? []).map((r) => ({
    id: String(r.id),
    asunto: r.asunto,
    de: r.de,
    asignadoPor: r.asignado_por,
    cuando: r.cuando,
  }))
}

/** Un problema de sincronización de la bandeja, listo para mostrar. */
export interface AvisoSync {
  cuenta: string
  nivel: 'critico' | 'aviso'
  clave: string
  titulo: string
  detalle: string
}

/**
 * Si el correo está entrando o no (Fase 34).
 *
 * Existe por cómo falla esto: el correo entra por *push* de Gmail, con un
 * permiso que VENCE cada 7 días. Cuando vence, Gmail deja de avisar y
 * `sync_error` queda en NULL — nada falla, simplemente se hace silencio. Una
 * bandeja que dejó de recibir se ve igual que una bandeja tranquila, y eso
 * se puede sostener días sin que nadie lo note.
 *
 * Devuelve `[]` cuando está todo bien, que es lo normal.
 */
export async function avisosDeSincronizacion(companyId: string): Promise<AvisoSync[]> {
  const { data, error } = await supabase.rpc('estado_sync_email', { p_company: companyId })
  if (error) fallo('No se pudo comprobar la sincronización del correo', error)

  const texto = (v: unknown): string => (typeof v === 'string' ? v : '')
  return ((data ?? []) as Record<string, unknown>[]).map((a) => ({
    cuenta: texto(a['cuenta']),
    nivel: a['nivel'] === 'critico' ? 'critico' : 'aviso',
    clave: texto(a['clave']),
    titulo: texto(a['titulo']),
    detalle: texto(a['detalle']),
  }))
}

/** Un mail en la ficha del cliente: lo mínimo para reconocerlo y abrirlo. */
export interface MailDelCliente {
  id: string
  casilla: string
  asunto: string | null
  extracto: string | null
  ultimoMensajeEn: string | null
  ultimoRemitente: string | null
  /** `in`: lo último lo escribió el cliente; `out`: le escribimos nosotros. */
  ultimaDireccion: 'in' | 'out' | null
  cantidadMensajes: number
  tieneAdjuntos: boolean
  estado: EstadoTrabajo
  sinLeer: boolean
}

/**
 * Los mails vinculados a un cliente, del más reciente al más viejo.
 *
 * La RLS decide las casillas: la personal de otra persona nunca aparece.
 */
export async function emailsDelCliente(
  clienteId: string,
  opciones: { limite: number; desplazamiento: number },
): Promise<{ filas: MailDelCliente[]; total: number }> {
  const { data, error } = await supabase.rpc('emails_del_cliente', {
    p_customer: clienteId,
    p_limite: opciones.limite,
    p_offset: opciones.desplazamiento,
  })
  if (error) fallo('No se pudieron leer los mails del cliente', error)
  const filas = data ?? []
  return {
    filas: filas.map((r) => ({
      id: r.id,
      casilla: r.casilla,
      asunto: r.subject,
      extracto: r.snippet,
      ultimoMensajeEn: r.last_message_at,
      ultimoRemitente: r.last_message_from,
      ultimaDireccion: r.last_message_dir === 'in' || r.last_message_dir === 'out' ? r.last_message_dir : null,
      cantidadMensajes: r.message_count,
      tieneAdjuntos: r.has_attachments,
      estado: (r.workflow_status ?? 'pendiente') as EstadoTrabajo,
      sinLeer: r.sin_leer,
    })),
    total: Number(filas[0]?.total ?? 0),
  }
}
