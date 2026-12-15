/**
 * Los errores técnicos, dichos en castellano (2026-12-15). PURO.
 *
 * Muchos servicios arman su error como «No se pudo leer el pedido: <lo que
 * dijo la base>». La primera mitad está bien; la segunda llegaba cruda a la
 * pantalla: «permission denied for table products», «JWT expired»,
 * «duplicate key value violates unique constraint…». Quien no sabe nada del
 * sistema no puede hacer nada con eso.
 *
 * Esto reconoce las colas técnicas conocidas y las cambia por qué pasó y qué
 * hacer. Lo que no reconoce lo deja como está: un mensaje ya escrito para
 * personas —los de las RPC, los de validación— no se toca.
 */

const TRADUCCIONES: readonly { patron: RegExp; llano: string }[] = [
  {
    patron: /failed to fetch|networkerror|load failed|fetch failed|network request failed/i,
    llano: 'no hay conexión con el servidor. Revisá internet y probá de nuevo.',
  },
  {
    patron: /jwt expired|invalid jwt|refresh token|session (?:not found|expired)|auth session missing/i,
    llano: 'tu sesión venció. Volvé a entrar.',
  },
  {
    patron: /permission denied|row-level security|\b42501\b/i,
    llano: 'no tenés permiso para hacer esto. Si te hace falta, pedíselo a un administrador.',
  },
  {
    patron: /statement timeout|canceling statement|\b57014\b/i,
    llano: 'el servidor tardó demasiado en contestar. Probá de nuevo en un momento.',
  },
  {
    patron: /duplicate key value|\b23505\b/i,
    llano: 'ya existe uno igual.',
  },
  {
    patron: /violates foreign key|\b23503\b/i,
    llano: 'está usado en otro documento o registro, así que no se puede.',
  },
  {
    patron: /violates not-null|null value in column|\b23502\b/i,
    llano: 'falta completar un dato obligatorio.',
  },
  {
    patron: /violates check constraint|\b23514\b/i,
    llano: 'hay un dato con un valor que no se acepta.',
  },
  {
    patron: /invalid input syntax|\b22P02\b/i,
    llano: 'hay un dato con un formato que no corresponde (por ejemplo, letras donde va un número).',
  },
  {
    patron: /edge function returned a non-2xx|functionsfetcherror|functionshttperror/i,
    llano: 'el servicio no respondió bien. Probá de nuevo en un momento.',
  },
  {
    patron: /\bPGRST\d{3}\b|could not find the function|schema cache/i,
    llano: 'hubo un problema interno. Si se repite, avisale al administrador.',
  },
]

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function errorLlano(mensaje: string): string {
  const t = TRADUCCIONES.find((x) => x.patron.test(mensaje))
  if (!t) return mensaje
  // «No se pudo leer el pedido: permission denied…» → se conserva el qué.
  const corte = mensaje.indexOf(': ')
  if (corte > 0) {
    const que = mensaje.slice(0, corte)
    // «TypeError: …» no es un qué: es el nombre técnico del error.
    if (!t.patron.test(que) && !/^\w*Error$/.test(que)) return `${que}: ${t.llano}`
  }
  return mayuscula(t.llano)
}

/**
 * Reescribe el mensaje del error en el lugar. Se llama desde la caché de
 * TanStack Query, antes de que el error llegue a cualquier pantalla o
 * `catch`: así cubre las ~270 llamadas sin tocar cada una.
 */
export function suavizarError(error: unknown): void {
  if (!(error instanceof Error)) return
  const llano = errorLlano(error.message)
  if (llano === error.message) return
  try {
    error.message = llano
  } catch {
    // Un error congelado se queda como está; no vale la pena romper por esto.
  }
}
