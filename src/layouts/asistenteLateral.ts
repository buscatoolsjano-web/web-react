import { createContext, useContext } from 'react'

/**
 * El Asistente al costado, como la extensión de Claude (2026-12-17).
 *
 * Antes era un cajón modal: tapaba la pantalla con un velo, dejaba el fondo
 * inerte y se cerraba al navegar. Servía para preguntar algo suelto; no para
 * trabajar con él al lado. Ahora es una columna del layout: la pantalla se
 * achica, se puede seguir usando, y la charla sigue aunque se cambie de
 * pantalla —el layout no se desmonta al navegar—.
 *
 * El estado vive en `AppLayout`, que es quien dibuja la columna; el botón del
 * header sólo lo pide. Por eso es un contexto y no estado del botón.
 */
export interface AsistenteLateral {
  abierto: boolean
  abrir: () => void
  cerrar: () => void
  alternar: () => void
}

export const AsistenteLateralContexto = createContext<AsistenteLateral | null>(null)

/** `null` fuera del layout (en un test del header suelto): ahí no hay columna. */
export function useAsistenteLateral(): AsistenteLateral | null {
  return useContext(AsistenteLateralContexto)
}
