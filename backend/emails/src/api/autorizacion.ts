/**
 * Quién puede abrir un hilo: **lo decide la RLS de Supabase, con el JWT de la
 * persona**, no una copia de la regla escrita acá.
 *
 * El backend pregunta a PostgREST, en nombre del usuario, por la fila del hilo
 * y su cuenta. Si la RLS se la devuelve, puede verla; si no, no. Así la regla
 * «admin y employee de la empresa» vive en UN solo lugar —la policy— y un
 * cambio de roles no obliga a tocar el backend.
 *
 * - JWT inválido o vencido → PostgREST responde 401 → `NoAutenticado`.
 * - JWT válido de alguien sin acceso (vendedor, cliente, otra empresa, anon) →
 *   cero filas → `NoEncontrado`. 404 y no 403 a propósito: no se confirma que
 *   el hilo exista.
 * - Un `gmail_thread_id` que no está en el índice de ESA cuenta → 404. No se
 *   acepta un id arbitrario para ir a buscarlo a Gmail.
 *
 * Este backend público NO tiene la service key de Supabase: no la necesita.
 */

export class NoAutenticado extends Error {
  constructor(motivo: string) {
    super(motivo)
    this.name = 'NoAutenticado'
  }
}

export class NoEncontrado extends Error {
  constructor(motivo: string) {
    super(motivo)
    this.name = 'NoEncontrado'
  }
}

export class IndiceNoDisponible extends Error {
  constructor(motivo: string) {
    super(motivo)
    this.name = 'IndiceNoDisponible'
  }
}

/**
 * Este servicio y la base ya no comparten la clave que firma los envíos.
 *
 * Es su propio error y no un `IndiceNoDisponible` porque no tiene nada que ver
 * con que la base esté caída, y confundirlos cuesta caro: en octubre de 2026
 * esto estuvo roto 22 días y el cartel decía «La base no respondió. Probá de
 * nuevo en unos segundos». La base respondía perfecto —contestaba
 * `firma_invalida`—, así que «probá de nuevo» era un consejo inútil y la
 * búsqueda arrancó por el lado equivocado.
 *
 * No se reintenta y no lo arregla quien lo ve: lo arregla un administrador
 * alineando `EMAIL_API_HMAC` con `app.email_api_secretos`.
 */
export class ClaveDesalineada extends Error {
  constructor(motivo: string) {
    super(motivo)
    this.name = 'ClaveDesalineada'
  }
}

export interface HiloAutorizado {
  accountId: string
  companyId: string
  buzon: string
  gmailThreadId: string
  /** `sub` del JWT, sólo para acotar el ritmo por persona. Nunca se loguea. */
  usuario: string
  /** DWD u OAuth: decide si aplica el allowlist (opcional: los dobles lo omiten). */
  authMode?: 'dwd' | 'oauth_user'
}

export interface CuentaAutorizada {
  accountId: string
  companyId: string
  buzon: string
  /** display_name de la cuenta: el nombre del From. Nunca lo elige el cliente. */
  nombre: string | null
  usuario: string
  authMode?: 'dwd' | 'oauth_user'
}

export interface Autorizador {
  autorizarHilo(jwt: string, accountId: string, gmailThreadId: string): Promise<HiloAutorizado>
  /** Para redactar sin hilo: la cuenta tiene que ser visible por RLS y estar activa. */
  autorizarCuenta(jwt: string, accountId: string): Promise<CuentaAutorizada>
  /**
   * El uid VERIFICADO de quien llama SI es admin de la empresa, o `null`.
   * Para `/oauth/google/start`: valida admin y da el uid que va firmado en el
   * `state` (el callback de Google no trae JWT, así que esa identidad hay que
   * fijarla acá, donde el JWT sí está).
   *
   * Opcional en la interfaz para no obligar a los dobles de test que no lo usan;
   * `AutorizadorSupabase` sí lo implementa y la ruta de start lo exige.
   */
  uidSiAdmin?(jwt: string, companyId: string): Promise<string | null>
  /**
   * Como `uidSiAdmin`, pero para conectar una casilla: la de la empresa la
   * conecta un admin; la PROPIA (`propia`), cualquiera con acceso a Emails.
   */
  uidPuedeConectar?(jwt: string, companyId: string, propia: boolean): Promise<string | null>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Los ids de Gmail son hexadecimales. */
const ID_GMAIL = /^[0-9a-f]{6,40}$/i
const PART_ID = /^[0-9]{1,3}(\.[0-9]{1,3}){0,8}$/

export const validar = {
  uuid: (v: string | null): v is string => !!v && UUID.test(v),
  idGmail: (v: string | null): v is string => !!v && ID_GMAIL.test(v),
  partId: (v: string | null): v is string => !!v && PART_ID.test(v),
}

/** El `sub` del JWT, sin verificar la firma: la verificación ya la hizo PostgREST. */
export function subDelJwt(jwt: string): string {
  try {
    const cuerpo = jwt.split('.')[1] ?? ''
    const j = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8')) as { sub?: unknown }
    return typeof j.sub === 'string' ? j.sub : 'desconocido'
  } catch {
    return 'desconocido'
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export class AutorizadorSupabase implements Autorizador {
  constructor(
    private readonly url: string,
    private readonly clavePublica: string,
    private readonly pedir: Fetch = fetch,
  ) {}

  async autorizarHilo(jwt: string, accountId: string, gmailThreadId: string): Promise<HiloAutorizado> {
    const q = new URLSearchParams({
      select: 'account_id,company_id,gmail_thread_id,email_accounts(email_address,active,auth_mode)',
      account_id: `eq.${accountId}`,
      gmail_thread_id: `eq.${gmailThreadId}`,
      limit: '1',
    })
    let r: Response
    try {
      r = await this.pedir(`${this.url}/rest/v1/email_threads?${q}`, {
        headers: { apikey: this.clavePublica, Authorization: `Bearer ${jwt}` },
      })
    } catch (e) {
      throw new IndiceNoDisponible((e as Error).message)
    }
    if (r.status === 401 || r.status === 403) throw new NoAutenticado(`PostgREST ${r.status}`)
    if (!r.ok) throw new IndiceNoDisponible(`PostgREST ${r.status}`)

    const filas = (await r.json()) as Array<{
      account_id: string
      company_id: string
      gmail_thread_id: string
      email_accounts: { email_address: string; active: boolean; auth_mode: 'dwd' | 'oauth_user' } | null
    }>
    const f = filas[0]
    if (!f || !f.email_accounts || !f.email_accounts.active) {
      throw new NoEncontrado('hilo no visible para este usuario')
    }
    return {
      accountId: f.account_id,
      companyId: f.company_id,
      buzon: f.email_accounts.email_address,
      gmailThreadId: f.gmail_thread_id,
      usuario: subDelJwt(jwt),
      authMode: f.email_accounts.auth_mode,
    }
  }

  async autorizarCuenta(jwt: string, accountId: string): Promise<CuentaAutorizada> {
    const q = new URLSearchParams({
      select: 'id,company_id,email_address,display_name,active,auth_mode',
      id: `eq.${accountId}`,
      limit: '1',
    })
    let r: Response
    try {
      r = await this.pedir(`${this.url}/rest/v1/email_accounts?${q}`, {
        headers: { apikey: this.clavePublica, Authorization: `Bearer ${jwt}` },
      })
    } catch (e) {
      throw new IndiceNoDisponible((e as Error).message)
    }
    if (r.status === 401 || r.status === 403) throw new NoAutenticado(`PostgREST ${r.status}`)
    if (!r.ok) throw new IndiceNoDisponible(`PostgREST ${r.status}`)
    const filas = (await r.json()) as Array<{
      id: string
      company_id: string
      email_address: string
      display_name: string | null
      active: boolean
      auth_mode: 'dwd' | 'oauth_user'
    }>
    const f = filas[0]
    if (!f || !f.active) throw new NoEncontrado('cuenta no visible para este usuario')
    return {
      accountId: f.id,
      companyId: f.company_id,
      buzon: f.email_address,
      nombre: f.display_name,
      usuario: subDelJwt(jwt),
      authMode: f.auth_mode,
    }
  }

  async uidSiAdmin(jwt: string, companyId: string): Promise<string | null> {
    return this.uidPorRpc(jwt, 'email_uid_si_admin', { p_company: companyId })
  }

  async uidPuedeConectar(jwt: string, companyId: string, propia: boolean): Promise<string | null> {
    return this.uidPorRpc(jwt, 'email_uid_puede_conectar', { p_company: companyId, p_propia: propia })
  }

  private async uidPorRpc(jwt: string, rpc: string, cuerpo: Record<string, unknown>): Promise<string | null> {
    let r: Response
    try {
      r = await this.pedir(`${this.url}/rest/v1/rpc/${rpc}`, {
        method: 'POST',
        headers: { apikey: this.clavePublica, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      })
    } catch (e) {
      throw new IndiceNoDisponible((e as Error).message)
    }
    if (r.status === 401 || r.status === 403) throw new NoAutenticado(`PostgREST ${r.status}`)
    if (!r.ok) throw new IndiceNoDisponible(`PostgREST ${r.status}`)
    const txt = await r.text()
    const v = txt ? (JSON.parse(txt) as unknown) : null
    return typeof v === 'string' && v.length > 0 ? v : null
  }
}
