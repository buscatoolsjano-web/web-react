import { useCallback, useEffect, useRef, useState } from 'react'
import { FalloAsistente, type Destino } from '../services/asistente'
import { abrirVoz, consultarPorVoz, guardarDicho } from '../services/voz'
import { abrirMicro, crearParlante, SinMicrofono } from '../lib/audioVoz'
import { empezarCharla, resumenDeCharla, type Charla, type CharlaEnVivo, type PiezasDeCharla, type TurnoDeVoz } from '../lib/charla'

/** La charla por voz, atada a la pantalla: si el panel se cierra, se corta. */
export function useCharla(p: {
  companyId: string | null
  conversacion: string
  alTurno: (t: TurnoDeVoz) => void
  alDestino: (d: Destino) => void
  enPantalla: NonNullable<PiezasDeCharla['enPantalla']>
}) {
  const { companyId, conversacion } = p
  const [enVivo, setEnVivo] = useState<CharlaEnVivo | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const charla = useRef<Charla | null>(null)
  const avisos = useRef(p)
  useEffect(() => {
    avisos.current = p
  })

  const colgar = useCallback(() => charla.current?.colgar(), [])
  // Al cerrar el panel o cambiar de empresa: el micrófono no queda abierto.
  useEffect(() => colgar, [colgar, companyId])

  const hablar = useCallback(() => {
    if (companyId === null || charla.current) return
    setAviso(null)
    try {
      charla.current = empezarCharla({
        companyId,
        conversacion,
        abrir: abrirVoz,
        consultar: consultarPorVoz,
        enPantalla: (nombre, argumentos) => avisos.current.enPantalla(nombre, argumentos),
        guardar: guardarDicho,
        micro: abrirMicro,
        parlante: crearParlante,
        conectar: (url) => new WebSocket(url),
        alCambiar: setEnVivo,
        alTurno: (t) => avisos.current.alTurno(t),
        alDestino: (d) => avisos.current.alDestino(d),
        explicar: (e) =>
          e instanceof FalloAsistente || e instanceof SinMicrofono ? e.message : 'No pude abrir la voz.',
        alFin: (f) => {
          charla.current = null
          setEnVivo(null)
          setAviso([f.motivo, f.segundos > 0 ? resumenDeCharla(f) : null].filter(Boolean).join(' ') || null)
        },
      })
    } catch {
      setAviso('No pude abrir el audio.')
    }
  }, [companyId, conversacion])

  return { enVivo, aviso, hablar, colgar }
}
