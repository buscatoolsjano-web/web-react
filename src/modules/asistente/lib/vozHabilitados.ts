/**
 * Quiénes ven el botón de la llamada mientras la voz se prueba (2026-12-29).
 *
 * Antes se le preguntaba al servidor y el botón tardaba hasta 16 s en aparecer.
 * Esto sólo dibuja el botón: quién puede hablar lo decide el servidor, en
 * `supabase/functions/asistente-voz/logica.ts`. Un test cuida que coincidan.
 */
export const VOZ_HABILITADOS: readonly string[] = ['ef829295-3992-40c8-b85b-49a6d1713d5a']

export const veLaLlamada = (userId: string | undefined): boolean =>
  userId !== undefined && VOZ_HABILITADOS.includes(userId)
