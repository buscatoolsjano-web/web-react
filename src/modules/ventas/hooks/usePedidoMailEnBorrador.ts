import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useSearchParams } from 'react-router-dom'
import { obtenerPedidoMail, type PedidoMail } from '@/modules/emails/services/pedidos'
import { ultimosPrecios } from '@/modules/clientes/services/precios'
import { agregarLinea, cambiarCampo, type Borrador } from '../lib/borrador'
import { lineasDelPedido } from '../lib/pedidoMail'
import { porProductoEnMoneda } from '../lib/ultimoPrecio'
import { defaultsDeCliente } from '../services/clientes'
import { productosPorId } from '../services/productosParaLinea'
import type { AvisoConsulta } from './useConsultaEnBorrador'

/**
 * Un pedido que llegó por mail, puesto en la cotización nueva (2026-12-28).
 *
 * Con `?pedido_mail=<id>` carga UNA vez los renglones que leyó Claude. El
 * precio se resuelve acá, como en cualquier línea nueva: el último que se le
 * cobró a este cliente o, si no hay, el de la tarifa. Lo que no se reconoció
 * entra como línea libre en 0, con el texto del mail. No crea nada.
 *
 * El cliente viene aparte, en `?cliente=`, y lo carga la pantalla.
 */
export function usePedidoMailEnBorrador(
  companyId: string | null,
  setB: Dispatch<SetStateAction<Borrador>>,
): { aviso: AvisoConsulta | null; pedido: PedidoMail | null } {
  const [parametros] = useSearchParams()
  const id = parametros.get('pedido_mail')
  const clienteId = parametros.get('cliente')
  const cargado = useRef(false)
  const [estado, setEstado] = useState<{ aviso: AvisoConsulta | null; pedido: PedidoMail | null }>({
    aviso: null,
    pedido: null,
  })

  useEffect(() => {
    if (!id || !companyId || cargado.current) return
    cargado.current = true
    void (async () => {
      try {
        const [pedido, defaults, historial] = await Promise.all([
          obtenerPedidoMail(id),
          clienteId ? defaultsDeCliente(companyId, clienteId) : null,
          clienteId ? ultimosPrecios(clienteId) : [],
        ])
        if (!pedido) {
          setEstado({ aviso: { tono: 'danger', texto: 'No se encontró el pedido del mail.' }, pedido: null })
          return
        }
        if (pedido.estado === 'cotizado') {
          setEstado({ aviso: { tono: 'warning', texto: 'Este mail ya tiene una cotización: no se cargó de nuevo.' }, pedido: null })
          return
        }
        const ids = [...new Set(pedido.renglones.flatMap((r) => (r.productId ? [r.productId] : [])))]
        const productos = await productosPorId(companyId, ids, { listaPrecioId: defaults?.tarifaId ?? null })
        // La moneda del cliente o, si no tiene, la de la tarifa. Queda puesta
        // junto con los precios: un precio en dólares nunca entra en pesos.
        const moneda = defaults?.moneda ?? productos[0]?.monedaPrecio ?? null
        const r = lineasDelPedido(pedido, productos, porProductoEnMoneda(historial, moneda), moneda)

        setB((x) => {
          let b = moneda ? cambiarCampo(x, 'moneda', moneda) : x
          if (b.cabecera.notas === '') b = cambiarCampo(b, 'notas', r.notas)
          return r.lineas.reduce((acc, l) => agregarLinea(acc, l), b)
        })
        setEstado({
          aviso: {
            tono: !clienteId || r.paraRevisar ? 'warning' : 'info',
            texto: [clienteId ? null : 'Elegí el cliente: el mail no está vinculado a ninguno.', ...r.avisos].filter(Boolean).join(' '),
          },
          pedido,
        })
      } catch (e) {
        cargado.current = false
        setEstado({ aviso: { tono: 'danger', texto: e instanceof Error ? e.message : String(e) }, pedido: null })
      }
    })()
    // Una sola vez por pedido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, companyId])

  return estado
}
