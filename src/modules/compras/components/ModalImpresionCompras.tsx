import { useId, useRef, useState } from 'react'
import { useModalAccesible } from '@/components/modals/useModalAccesible'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { Icon } from '@/components/icons/Icon'
import { useQuery } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { OPCIONES_INICIALES, type DocumentoImprimible, type OpcionesImpresion } from '../lib/impresion'
// La hoja y los datos de empresa de VENTAS (Fase 237): mismo formato y el
// logo de la empresa, que la hoja propia de Compras no ponía.
import { datosDeEmpresa } from '@/modules/ventas/services/empresa'
import type { EmpresaImpresion } from '@/modules/ventas/lib/impresion'
import { VistaImpresion } from '@/modules/ventas/components/VistaImpresion'
import { HojaImpresa } from '@/modules/ventas/components/HojaImpresa'
import { aHojaDeVentas, opcionesDeHoja } from '../lib/hojaVentas'
import { useFotosDeDocumento } from '../hooks/useFotosDeDocumento'
import styles from './ModalImpresionCompras.module.css'

export interface ModalImpresionComprasProps {
  doc: DocumentoImprimible
  onCerrar: () => void
}

/**
 * Vista previa e impresión de un documento de Compras.
 *
 * Un solo camino para las dos cosas: lo que se ve en el panel es el mismo
 * componente que el navegador manda a la impresora.
 *
 * **Lo único que se elige es el papel.** No hay selector de formato: cada
 * documento de Compras tiene el suyo y el porqué está en `lib/impresion.ts`.
 *
 * Al imprimir se marca el `<body>`: la hoja de estilos global esconde todo lo
 * demás y deja sólo el documento.
 */
export function ModalImpresionCompras({ doc, onCerrar }: ModalImpresionComprasProps) {
  const { activa } = useEmpresa()
  const [opciones, setOpciones] = useState<OpcionesImpresion>(OPCIONES_INICIALES)
  const fotos = useFotosDeDocumento(doc, opciones.conFotos)
  const hoja = aHojaDeVentas(doc, fotos)

  const { data: empresaDb } = useQuery({
    queryKey: ['ventas', activa?.companyId, 'empresa-impresion'],
    queryFn: () => datosDeEmpresa(activa!.companyId),
    enabled: !!activa,
    staleTime: 10 * 60_000,
  })

  const empresa: EmpresaImpresion = empresaDb ?? {
    nombre: activa?.companyName ?? '',
    razonSocial: null, cuit: null, direccion: null,
    telefono: null, email: null, web: null, color: '#f37021',
  }

  // La hoja que va al papel la dibuja `HojaImpresa`, sola, en el beforeprint.
  const imprimir = () => window.print()

  const caja = useRef<HTMLDivElement>(null)
  const idTitulo = useId()
  // Fase 13: foco adentro, Escape y retorno del foco, sin cambiar la estructura
  // (la hoja de impresión depende de ella).
  useModalAccesible(caja, { onClose: onCerrar })

  return (
    <div className={styles.fondo}>
      {/* Igual que Ventas (Fase 239): papel elegido y margen CERO, para que el
          navegador no imprima su encabezado y pie con la URL; el margen lo
          pone la hoja. */}
      <HojaImpresa prioridad="modal" papel={opciones.papel}>
        {() => (
          <VistaImpresion doc={hoja} empresa={empresa} opciones={opcionesDeHoja(doc, opciones.papel, opciones.conFotos)} />
        )}
      </HojaImpresa>
      <div ref={caja} className={styles.caja} role="dialog" aria-modal="true" aria-labelledby={idTitulo} tabIndex={-1}>
        <header className={styles.cabecera}>
          <h2 id={idTitulo} className={styles.titulo}>
            Vista previa <span className={styles.ref}>{doc.numero}</span>
          </h2>
          <IconButton icon="x" aria-label="Cerrar" onClick={onCerrar} />
        </header>

        <div className={styles.cuerpo}>
          <aside className={styles.opciones}>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={opciones.conFotos}
                onChange={(e) => setOpciones((o) => ({ ...o, conFotos: e.target.checked }))}
              />
              Con foto del producto
            </label>

            <label className={styles.campo}>
              <span>Papel</span>
              <select
                className={styles.control}
                value={opciones.papel}
                onChange={(e) => setOpciones((o) => ({ ...o, papel: e.target.value as 'A4' | 'carta' }))}
              >
                <option value="A4">A4 (210 × 297 mm)</option>
                <option value="carta">Carta (216 × 279 mm)</option>
              </select>
            </label>

            <Button icon={<Icon name="printer" size={16} />} onClick={imprimir}>
              Imprimir
            </Button>
            <p className={styles.ayuda}>
              Se imprime exactamente lo que se ve. Para guardar un PDF, elegí «Guardar como PDF»
              en el diálogo del navegador.
            </p>
          </aside>

          <div className={styles.previa}>
            <VistaImpresion doc={hoja} empresa={empresa} opciones={opcionesDeHoja(doc, opciones.papel, opciones.conFotos)} />
          </div>
        </div>
      </div>
    </div>
  )
}
