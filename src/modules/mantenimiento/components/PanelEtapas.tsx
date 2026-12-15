import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import {
  ETAPAS,
  etapaSiguiente,
  etapasAnteriores,
  etapasRequeridas,
  etiquetaDeEtapa,
  etiquetaDeMotivoPausa,
  MOTIVOS_PAUSA,
  pasoDeEtapa,
  situacionDeEtapa,
} from '../lib/estados'
import type { CambioEspera } from '../services/ordenes'
import { Icon } from '@/components/icons/Icon'
import { ChipSituacion } from './ChipEstado'
import type { EtapaOrden, MotivoPausa, OrdenDetalle } from '../types'
import styles from './PanelEtapas.module.css'

export interface PanelEtapasProps {
  orden: OrdenDetalle
  puedeEditar: boolean
  moviendo: boolean
  guardando: boolean
  error: string | null
  onMover: (etapa: EtapaOrden) => void
  onRequisitos: (cambios: { requiereReparacion?: boolean; requiereTorque?: boolean }) => void
  onEspera: (cambio: CambioEspera) => void
  onDiagnostico: (d: { notas?: string | null; completadoEn?: string | null }) => void
  onReparacion: (d: { notas?: string | null; completadaEn?: string | null }) => void
}

/**
 * El circuito de la orden.
 *
 * Tres reglas, y las tres las impone el servidor:
 *
 *   1. **Adelante se avanza de a una etapa**, salteando sólo las marcadas como
 *      no requeridas. El botón ofrece exactamente la que
 *      `app.validar_etapa_mantenimiento()` va a aceptar; si igual se colara un
 *      salto, el servidor lo rechaza.
 *   2. **Atrás se puede volver a cualquier etapa anterior**, y queda auditado
 *      como `stage_reverted`. Una vuelta atrás es un hecho del taller, no un
 *      error que haya que esconder.
 *   3. **La espera es ortogonal**: pausa el trabajo sin moverlo de etapa.
 *
 * Las etapas salteables se muestran con las tres situaciones distinguidas:
 * pendiente, completada y no requerida. «No requerida» no es «pendiente», y
 * confundirlas era justo lo que había que evitar.
 */
export function PanelEtapas({
  orden,
  puedeEditar,
  moviendo,
  guardando,
  error,
  onMover,
  onRequisitos,
  onEspera,
  onDiagnostico,
  onReparacion,
}: PanelEtapasProps) {
  const [volverA, setVolverA] = useState('')
  const [confirmandoVuelta, setConfirmandoVuelta] = useState(false)
  const [notasDiag, setNotasDiag] = useState(orden.notasDiagnostico ?? '')
  const [notasRep, setNotasRep] = useState(orden.notasReparacion ?? '')
  const [pausando, setPausando] = useState(false)
  const [motivo, setMotivo] = useState<MotivoPausa | ''>('')
  const [nota, setNota] = useState('')

  // Si las notas cambian desde afuera se reflejan. Se ajusta DURANTE el render
  // y no en un efecto: llamar a setState dentro de un efecto provoca un render
  // en cascada.
  const claveNotas = `${orden.notasDiagnostico}|${orden.notasReparacion}`
  const [clavePrevia, setClavePrevia] = useState(claveNotas)
  if (clavePrevia !== claveNotas) {
    setClavePrevia(claveNotas)
    setNotasDiag(orden.notasDiagnostico ?? '')
    setNotasRep(orden.notasReparacion ?? '')
  }

  const HOY = new Date().toISOString().slice(0, 10)

  const secuencia = etapasRequeridas(orden.requiereReparacion, orden.requiereTorque)
  const siguiente = etapaSiguiente(orden.etapa, orden.requiereReparacion, orden.requiereTorque)
  const anteriores = etapasAnteriores(orden.etapa, orden.requiereReparacion, orden.requiereTorque)
  const indiceActual = secuencia.indexOf(orden.etapa)

  const situacionReparacion = situacionDeEtapa(orden.requiereReparacion, orden.reparadaEn)
  const situacionTorque = situacionDeEtapa(orden.requiereTorque, orden.torqueEn)

  const abierta = orden.estado === 'open'

  return (
    <div className={styles.panel}>
      <ol className={styles.pasos}>
        {ETAPAS.map((e) => {
          const requerida = secuencia.includes(e.valor)
          const posicion = secuencia.indexOf(e.valor)
          const clase = !requerida
            ? styles.pasoSalteado
            : e.valor === orden.etapa
              ? styles.pasoActual
              : styles.paso
          return (
            <li key={e.valor} className={clase}>
              {/* Completada, pendiente o no requerida. El símbolo nunca va
                  solo: cada uno lleva su palabra al lado, porque un tilde y un
                  guion son indistinguibles para quien no conoce la convención. */}
              <Icon
                name={
                  !requerida
                    ? 'minus'
                    : posicion < indiceActual
                      ? 'check-circle'
                      : e.valor === orden.etapa
                        ? 'arrow-right'
                        : 'circle'
                }
                size={16}
                className={styles.icono}
                aria-hidden="true"
              />
              {e.etiqueta}
              {!requerida ? (
                <span className={styles.orden}>{e.femenina ? 'no requerida' : 'no requerido'}</span>
              ) : posicion < indiceActual ? (
                <span className={styles.orden}>{e.femenina ? 'completada' : 'completado'}</span>
              ) : e.valor === orden.etapa ? (
                <span className={styles.orden}>en curso</span>
              ) : (
                <span className={styles.orden}>pendiente</span>
              )}
            </li>
          )
        })}
      </ol>

      <div className={styles.requisitos}>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={orden.requiereReparacion}
            disabled={!puedeEditar || !abierta || guardando}
            onChange={(ev) => onRequisitos({ requiereReparacion: ev.target.checked })}
          />
          Requiere reparación <ChipSituacion situacion={situacionReparacion} />
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={orden.requiereTorque}
            disabled={!puedeEditar || !abierta || guardando}
            onChange={(ev) => onRequisitos({ requiereTorque: ev.target.checked })}
          />
          Requiere torque <ChipSituacion situacion={situacionTorque} femenina={false} />
        </label>
      </div>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {!abierta ? (
        <p className={styles.nota}>
          La orden está {orden.estado === 'closed' ? 'cerrada' : 'cancelada'}: no cambia de etapa.
        </p>
      ) : !puedeEditar ? (
        <p className={styles.nota}>
          Tu rol no puede mover esta orden. Mantenimiento es de administradores y empleados.
        </p>
      ) : (
        <>
          {orden.enEspera ? null : (
            <p className={styles.nota}>
              <strong>Paso siguiente: </strong>
              {pasoDeEtapa(orden.etapa, siguiente)}
            </p>
          )}
          <div className={styles.acciones}>
            <Button
              disabled={siguiente === null || moviendo}
              onClick={() => siguiente && onMover(siguiente)}
            >
              {siguiente === null ? 'Última etapa' : `Avanzar a ${etiquetaDeEtapa(siguiente)}`}
            </Button>

            {anteriores.length > 0 ? (
              <>
                <select
                  className={styles.select}
                  value={volverA}
                  onChange={(ev) => setVolverA(ev.target.value)}
                  aria-label="Volver a una etapa anterior"
                >
                  <option value="">Volver a…</option>
                  {anteriores.map((e) => (
                    <option key={e} value={e}>
                      {etiquetaDeEtapa(e)}
                    </option>
                  ))}
                </select>
                {confirmandoVuelta ? (
                  <>
                    <Button
                      variant="secondary"
                      disabled={moviendo}
                      onClick={() => {
                        if (volverA !== '') onMover(volverA as EtapaOrden)
                        setVolverA('')
                        setConfirmandoVuelta(false)
                      }}
                    >
                      Sí, volver a {volverA === '' ? '' : etiquetaDeEtapa(volverA)}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={moviendo}
                      onClick={() => setConfirmandoVuelta(false)}
                    >
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={volverA === '' || moviendo}
                    onClick={() => setConfirmandoVuelta(true)}
                  >
                    Volver atrás
                  </Button>
                )}
              </>
            ) : null}

            {orden.enEspera ? (
              <Button
                variant="secondary"
                disabled={guardando}
                onClick={() => onEspera({ enEspera: false })}
              >
                Reanudar
              </Button>
            ) : !pausando ? (
              <Button variant="secondary" disabled={guardando} onClick={() => setPausando(true)}>
                Poner en espera
              </Button>
            ) : null}
          </div>
        </>
      )}

      {pausando && !orden.enEspera && abierta && puedeEditar ? (
        <div className={styles.panel}>
          <label className={styles.nota} htmlFor="motivo-pausa">
            ¿Por qué se pausa?
          </label>
          <select
            id="motivo-pausa"
            className={styles.select}
            value={motivo}
            onChange={(ev) => setMotivo(ev.target.value as MotivoPausa | '')}
          >
            <option value="">Elegí el motivo…</option>
            {MOTIVOS_PAUSA.map((m) => (
              <option key={m.valor} value={m.valor}>
                {m.etiqueta}
              </option>
            ))}
          </select>
          <label className={styles.nota} htmlFor="nota-pausa">
            Nota (opcional)
          </label>
          <textarea
            id="nota-pausa"
            className={styles.select}
            rows={2}
            value={nota}
            placeholder="Qué repuesto falta, a quién se espera…"
            onChange={(ev) => setNota(ev.target.value)}
          />
          <div className={styles.acciones}>
            <Button
              disabled={guardando || motivo === ''}
              onClick={() => {
                if (motivo === '') return
                onEspera({ enEspera: true, motivo, nota })
                setPausando(false)
                setMotivo('')
                setNota('')
              }}
            >
              Pausar
            </Button>
            <Button variant="secondary" disabled={guardando} onClick={() => setPausando(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}

      {abierta && puedeEditar && orden.etapa === 'diagnosis' ? (
        <div className={styles.panel}>
          <label className={styles.nota} htmlFor="notas-diagnostico">
            Notas de diagnóstico
          </label>
          <textarea
            id="notas-diagnostico"
            className={styles.select}
            rows={3}
            value={notasDiag}
            disabled={guardando}
            onChange={(ev) => setNotasDiag(ev.target.value)}
          />
          <div className={styles.acciones}>
            <Button
              variant="secondary"
              disabled={guardando}
              onClick={() => onDiagnostico({ notas: notasDiag })}
            >
              Guardar notas
            </Button>
            {orden.diagnosticadaEn === null ? (
              <Button
                disabled={guardando}
                onClick={() => onDiagnostico({ notas: notasDiag, completadoEn: HOY })}
              >
                Dar el diagnóstico por completado
              </Button>
            ) : (
              <span className={styles.nota}>
                Diagnóstico completado el {orden.diagnosticadaEn}.
              </span>
            )}
          </div>
        </div>
      ) : null}

      {abierta && puedeEditar && orden.etapa === 'repair' && orden.requiereReparacion ? (
        <div className={styles.panel}>
          <label className={styles.nota} htmlFor="notas-reparacion">
            Notas de reparación
          </label>
          <textarea
            id="notas-reparacion"
            className={styles.select}
            rows={3}
            value={notasRep}
            disabled={guardando}
            onChange={(ev) => setNotasRep(ev.target.value)}
          />
          <div className={styles.acciones}>
            <Button
              variant="secondary"
              disabled={guardando}
              onClick={() => onReparacion({ notas: notasRep })}
            >
              Guardar notas
            </Button>
            {orden.reparadaEn === null ? (
              <Button
                disabled={guardando}
                onClick={() => onReparacion({ notas: notasRep, completadaEn: HOY })}
              >
                Dar la reparación por completada
              </Button>
            ) : (
              <span className={styles.nota}>Reparación completada el {orden.reparadaEn}.</span>
            )}
          </div>
          <p className={styles.nota}>
            Dar la reparación por completada <strong>no consume ningún repuesto</strong>: lo que se
            usó y lo que se descuenta del depósito son dos cosas distintas, y el consumo se confirma
            en su propia pestaña.
          </p>
        </div>
      ) : null}

      {orden.enEspera ? (
        <p className={styles.nota}>
          En espera desde {orden.enEsperaDesde?.slice(0, 10) ?? '—'}
          {orden.motivoPausa ? (
            <>
              {' '}
              · <strong>{etiquetaDeMotivoPausa(orden.motivoPausa)}</strong>
            </>
          ) : null}
          {orden.notaPausa ? <> · {orden.notaPausa}</> : null}. La etapa no cambió: la espera es un
          estado aparte.
        </p>
      ) : null}

      {siguiente === null && abierta ? (
        <p className={styles.nota}>
          Está en la última etapa. La orden se cierra desde la pestaña «Cierre», que dice qué falta
          antes de dejar cerrarla.
        </p>
      ) : null}
    </div>
  )
}
