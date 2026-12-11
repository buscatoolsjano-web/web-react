import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/icons/Icon'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { PanelHoja } from '@/modules/ventas/components/PanelHoja'
import { VistaImpresion } from '@/modules/ventas/components/VistaImpresion'
import type { OpcionesImpresion as OpcionesVentas } from '@/modules/ventas/lib/impresion'
import editor from '@/modules/ventas/pages/EditorCotizacion.module.css'
import type { DocumentoImprimible } from '../lib/impresion'
import { aHojaDeVentas, opcionesDeHoja } from '../lib/hojaVentas'
import { useFotosDeDocumento } from '../hooks/useFotosDeDocumento'

/**
 * La hoja del documento al costado, en el detalle de una nota de entrega o
 * una factura de proveedor (2026-12-11).
 *
 * «Así como se ve el pedido al proveedor con la vista previa para imprimir,
 * quiero que se vea de la misma manera con la nota de entrega y con las
 * facturas del proveedor.» Es el mismo marco que el pedido
 * (`VistaPreviaPedidoCompra`): `PanelHoja` con la hoja de Ventas adentro, y
 * la misma regla para mostrarla: sola con 1280 px o más, salvo que la persona
 * la abra o la cierre. Lo que se ve es lo mismo que sale en «Imprimir».
 */
const OPCIONES_HOJA: OpcionesVentas = {
  formato: 'valorado',
  preciosConImpuestos: false,
  papel: 'A4',
  conFotos: false,
}

export function usePreviaAlCostado() {
  const pantallaAncha = useMediaQuery('(min-width: 1280px)')
  const [pedida, setPedida] = useState<boolean | null>(null)
  const ver = pedida ?? pantallaAncha
  return { ver, pantallaAncha, alternar: () => setPedida(!ver) }
}

export function BotonVistaPrevia({ ver, onClick }: { ver: boolean; onClick: () => void }) {
  return (
    <Button
      variant="secondary"
      icon={<Icon name={ver ? 'eye-off' : 'eye'} size={16} />}
      onClick={onClick}
      aria-expanded={ver}
      aria-label={ver ? 'Ocultar vista previa' : 'Vista previa'}
      title={ver ? 'Ocultar vista previa' : 'Vista previa'}
    />
  )
}

/** El contenido de la pantalla a la izquierda y la hoja a la derecha. */
export function ConHojaAlCostado({
  previa,
  doc,
  etiqueta,
  children,
}: {
  previa: ReturnType<typeof usePreviaAlCostado>
  doc: DocumentoImprimible
  etiqueta: string
  children: ReactNode
}) {
  const fotos = useFotosDeDocumento(doc, previa.ver)
  return (
    <div className={previa.ver && previa.pantallaAncha ? editor.conPrevia : undefined}>
      <div className={editor.columnaEditor}>{children}</div>
      {previa.ver ? (
        <div className={editor.columnaPrevia}>
          <PanelHoja etiqueta={etiqueta} aclaracion={null} ajustarAlAncho opciones={OPCIONES_HOJA}>
            {(opciones, empresa) => (
              <VistaImpresion
                doc={aHojaDeVentas(doc, fotos)}
                empresa={empresa}
                opciones={opcionesDeHoja(doc, opciones.papel === 'carta' ? 'carta' : 'A4', true)}
              />
            )}
          </PanelHoja>
        </div>
      ) : null}
    </div>
  )
}
