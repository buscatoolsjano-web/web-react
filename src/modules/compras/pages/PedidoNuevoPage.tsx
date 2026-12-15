import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { cruzaDeLado, leerParaCopiar, leerParametroCopia } from '@/services/copiarDocumento'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { PageHeader } from '@/components/layout/PageHeader'
import { ActionBar } from '@/components/document/ActionBar'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/icons/Icon'
import { Alert } from '@/components/feedback/Alert'
import docUi from '@/components/document/Document.module.css'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import editor from '@/modules/ventas/pages/EditorCotizacion.module.css'
import { FormularioPedido } from '../components/FormularioPedido'
import { VistaPreviaPedidoCompra } from '../components/VistaPreviaPedidoCompra'
import { permisosDe } from '../lib/permisos'
import { lineaDeProducto, lineasDesdeCopia, problemasDeLinea } from '../lib/lineas'
import { abastecimientoDeVenta } from '@/modules/ventas/services/abastecimiento'
import { pendienteDeCompra, sugeridoComprar } from '@/modules/ventas/lib/abastecimiento'
import {
  pedidoVacio,
  sumarDiasCompra,
  validarPedido,
  type DatosPedidoCompra,
  type ErrorDePedido,
} from '../lib/validacion'
import { useCrearPedido } from '../hooks/usePedidos'
import {
  costosDeProductos,
  obtenerProveedorBreve,
  ultimosPreciosDeCompra,
  type ProveedorBuscado,
} from '../services/catalogo'
import type { LineaPedidoCompra } from '../types'
import styles from './ProveedorDetallePage.module.css'

const hoy = () => new Date().toISOString().slice(0, 10)

/**
 * Alta de pedido de compra.
 *
 * El número lo asigna el servidor al guardar con
 * `next_document_number(company, 'purchase_order')`. La serie arranca en 2:
 * el `PC00001` del legacy era un pedido de prueba y no se migró, así que ese
 * número no se reutiliza.
 *
 * El pedido nace en **borrador**. Confirmarlo es otra acción, desde la ficha.
 */
export function PedidoNuevoPage() {
  const { activa } = useEmpresa()
  const permisos = permisosDe(activa)
  const crear = useCrearPedido()
  const navegar = useNavigate()

  const [datos, setDatos] = useState<DatosPedidoCompra>(pedidoVacio(hoy()))
  const [proveedor, setProveedor] = useState<ProveedorBuscado | null>(null)
  const [lineas, setLineas] = useState<LineaPedidoCompra[]>([])
  // La hoja al costado (Fase 236), con la misma regla que Ventas: con 1280 px
  // o más se muestra sola; si la persona la cierra o la abre, gana lo suyo.
  const pantallaAncha = useMediaQuery('(min-width: 1280px)')
  const [previaPedida, setPreviaPedida] = useState<boolean | null>(null)
  const verPrevia = previaPedida ?? pantallaAncha
  const [errores, setErrores] = useState<ErrorDePedido[]>([])
  const [intentado, setIntentado] = useState(false)

  /**
   * «Duplicar como…» (Fase 233): `?copiar=<tipo>:<id>` trae las líneas de
   * otro documento —una cotización, un pedido de venta u otra compra—. Se
   * carga una sola vez; el proveedor lo elige la persona.
   */
  const [parametros] = useSearchParams()
  const copia = leerParametroCopia(parametros.get('copiar'))
  const companyId = activa?.companyId ?? null
  const copiaCargada = useRef(false)
  const [avisoCopia, setAvisoCopia] = useState<{ tono: 'info' | 'danger'; texto: string } | null>(
    null,
  )
  useEffect(() => {
    if (!copia || !companyId || copiaCargada.current) return
    copiaCargada.current = true
    void leerParaCopiar(companyId, copia.tipo, copia.id)
      .then((d) => {
        const conPrecio = !cruzaDeLado(d.origen, 'pedido_compra')
        setLineas(lineasDesdeCopia(d.lineas, conPrecio))
        setDatos((x) => ({
          ...x,
          moneda: x.moneda || (d.moneda ?? ''),
          notas: x.notas || (d.notas ?? ''),
        }))
        setAvisoCopia({
          tono: 'info',
          texto: conPrecio
            ? `Copia de ${d.numero ?? 'otro pedido'}: elegí el proveedor y revisá antes de crear.`
            : `Copia de ${d.numero ?? 'una venta'}: elegí el proveedor y escribí los precios de compra (los de venta no se copian; al lado de cada línea ves el último precio pagado).`,
        })
      })
      .catch((e: unknown) => {
        copiaCargada.current = false
        setAvisoCopia({ tono: 'danger', texto: e instanceof Error ? e.message : String(e) })
      })
  }, [copia, companyId])

  /**
   * «Generar pedido a proveedor» desde una venta (Fase 240):
   * `?venta=<cotizacion|pedido>:<id>&numero=<COT…>` abre ESTA pantalla con lo
   * pendiente de esa venta ya cargado y vinculado; el proveedor se elige acá.
   * La cantidad propuesta es lo que el stock no cubre; cada línea queda
   * vinculada por lo pendiente, y lo que se compre de más se marca para stock.
   */
  const ventaOrigen = ((): { tipo: 'cotizacion' | 'pedido'; id: string } | null => {
    const v = parametros.get('venta')
    const i = v?.indexOf(':') ?? -1
    if (!v || i <= 0) return null
    const tipo = v.slice(0, i)
    const id = v.slice(i + 1)
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null
    return tipo === 'cotizacion' || tipo === 'pedido' ? { tipo, id } : null
  })()
  const numeroVenta = parametros.get('numero')
  const ventaCargada = useRef(false)
  useEffect(() => {
    if (!ventaOrigen || !companyId || ventaCargada.current) return
    ventaCargada.current = true
    void abastecimientoDeVenta(ventaOrigen.tipo, ventaOrigen.id)
      .then((lineasVenta) => {
        const conProducto = lineasVenta.filter(
          (l) => l.productoId !== null && pendienteDeCompra(l) > 0,
        )
        const faltan = conProducto.filter((l) => sugeridoComprar(l) > 0)
        // Si el stock cubre todo, igual se cargan las pendientes: la persona
        // pidió generar la compra; el aviso dice que hay stock.
        const elegidas = faltan.length > 0 ? faltan : conProducto
        setLineas(
          elegidas.map((l, i) => ({
            ...lineaDeProducto(
              { id: l.productoId!, sku: l.sku ?? '', nombre: l.nombre ?? '' },
              i + 1,
            ),
            cantidad: faltan.length > 0 ? sugeridoComprar(l) : pendienteDeCompra(l),
            venta: {
              cotizacionLineaId: ventaOrigen.tipo === 'cotizacion' ? l.lineaId : null,
              pedidoLineaId: ventaOrigen.tipo === 'pedido' ? l.lineaId : null,
              cantidad: pendienteDeCompra(l),
              documento: numeroVenta,
            },
          })),
        )
        // Para qué venta es lo dice el dato «Para venta» de la cabecera
        // (Fase 242); el cartel queda sólo para lo que hay que advertir.
        if (elegidas.length === 0)
          setAvisoCopia({
            tono: 'info',
            texto: `${numeroVenta ?? 'La venta'} no tiene nada pendiente de comprar.`,
          })
        else if (faltan.length === 0)
          setAvisoCopia({ tono: 'info', texto: 'El stock ya cubre lo pendiente.' })
      })
      .catch((e: unknown) => {
        ventaCargada.current = false
        setAvisoCopia({ tono: 'danger', texto: e instanceof Error ? e.message : String(e) })
      })
    // Una sola vez por pantalla abierta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ventaOrigen?.tipo, ventaOrigen?.id, companyId])

  /**
   * Las líneas en 0 se completan con lo que se sabe del costo: el último
   * precio de compra en esa moneda (a ese proveedor si lo hay) y, si no hay,
   * el costo cargado en el producto en la misma moneda. Sólo pisa ceros: lo
   * que alguien escribió se respeta. Antes toda línea nacía en 0 aunque el
   * producto tuviera costo, y se podía confirmar así.
   */
  const completarPrecios = (moneda: string, proveedorId: string | null, base: readonly LineaPedidoCompra[] = lineas) => {
    if (!companyId || moneda === '') return
    const enCero = base.filter((l) => l.productId && (l.precioUnitario ?? 0) === 0)
    if (enCero.length === 0) return
    const ids = enCero.map((l) => l.productId!)
    void Promise.all([
      ultimosPreciosDeCompra(companyId, ids, moneda, proveedorId).catch(() => new Map<string, { precio: number }>()),
      costosDeProductos(companyId, ids).catch(() => new Map<string, { monto: number; moneda: string | null }>()),
    ]).then(([ultimos, costos]) => {
      setLineas((actuales) =>
        actuales.map((l) => {
          if (!l.productId || (l.precioUnitario ?? 0) !== 0) return l
          const u = ultimos.get(l.productId)
          if (u && u.precio > 0) return { ...l, precioUnitario: u.precio }
          const c = costos.get(l.productId)
          if (c && (c.moneda === null || c.moneda === moneda)) return { ...l, precioUnitario: c.monto }
          return l
        }),
      )
    })
  }

  const cambiar = (cambios: Partial<DatosPedidoCompra>) => {
    const siguiente = { ...datos, ...cambios }
    setDatos(siguiente)
    if (intentado) setErrores(validarPedido(siguiente))
    if (cambios.moneda !== undefined && cambios.moneda !== datos.moneda) {
      completarPrecios(cambios.moneda, siguiente.proveedorId || null)
    }
  }

  // Una línea de producto que entra en 0 se completa con el costo conocido.
  const cambiarLineas = (ls: LineaPedidoCompra[]) => {
    setLineas(ls)
    const nuevas = ls.filter((l) => !lineas.some((x) => x.id === l.id))
    if (nuevas.length > 0) completarPrecios(datos.moneda, datos.proveedorId || null, nuevas)
  }

  // Aviso antes de crear con líneas en 0: se puede seguir, pero que se vea.
  const [confirmaCeros, setConfirmaCeros] = useState(false)
  const lineasEnCero = lineas.filter((l) => l.tipoLinea === 'product' && (l.precioUnitario ?? 0) === 0)

  /**
   * Al elegir el proveedor se precompletan la condición de pago y la moneda.
   *
   * Es una sugerencia inicial y sólo si el campo está vacío: lo que se guarda
   * es una copia en el pedido, no una referencia. Si mañana cambia la
   * condición del proveedor, este pedido no cambia.
   */
  const elegirProveedor = (p: ProveedorBuscado | null) => {
    setProveedor(p)
    if (!p) {
      cambiar({ proveedorId: '' })
      return
    }
    cambiar({
      proveedorId: p.id,
      formaPago: datos.formaPago.trim() === '' ? (p.formaPago ?? '') : datos.formaPago,
      moneda: datos.moneda === '' ? (p.moneda ?? '') : datos.moneda,
      // La llegada estimada (2026-11): fecha del pedido + los días habituales
      // del proveedor, sólo si todavía no se cargó una a mano.
      fechaEstimada:
        datos.fechaEstimada === '' && typeof p.diasEntrega === 'number' && datos.fecha !== ''
          ? sumarDiasCompra(datos.fecha, p.diasEntrega)
          : datos.fechaEstimada,
    })
  }

  /**
   * `?proveedor=<id>` (2026-12-14): «Nuevo pedido a este proveedor» desde su
   * ficha abre esta pantalla con el proveedor ya elegido —y su moneda, forma
   * de pago y llegada estimada—, igual que «Nueva cotización» desde un cliente.
   */
  const proveedorPedido = parametros.get('proveedor')
  const proveedorCargado = useRef(false)
  const alLlegarProveedor = useEffectEvent((p: ProveedorBuscado) => elegirProveedor(p))
  useEffect(() => {
    if (!proveedorPedido || !companyId || proveedorCargado.current) return
    proveedorCargado.current = true
    void obtenerProveedorBreve(companyId, proveedorPedido)
      .then((p) => {
        if (p) alLlegarProveedor(p)
      })
      .catch(() => {
        // Sin proveedor precargado se elige a mano, como siempre.
      })
  }, [proveedorPedido, companyId])

  const problemasDeLineas = lineas.flatMap((l) => problemasDeLinea(l))

  const guardar = () => {
    const encontrados = validarPedido(datos)
    setErrores(encontrados)
    setIntentado(true)
    if (encontrados.length > 0 || problemasDeLineas.length > 0) return
    if (lineasEnCero.length > 0 && !confirmaCeros) {
      setConfirmaCeros(true)
      return
    }
    crear.mutate(
      { datos, lineas },
      { onSuccess: ({ id }) => void navegar(`/compras/pedidos/${id}`) },
    )
  }

  if (!permisos.crearProveedor) {
    return (
      <div className={docUi.pagina}>
        <PageHeader
          back={{ to: '/compras/pedidos', label: 'Pedidos de compra' }}
          title="Nuevo pedido de compra"
        />
        <Alert tone="neutral">
          <p>Tu rol no puede dar de alta pedidos de compra.</p>
        </Alert>
      </div>
    )
  }

  /*
   * El armado de Ventas (Fase 235): la barra de acciones arriba y pegada —con
   * «Crear pedido» siempre a la vista, no al pie de un formulario largo— y
   * debajo las tarjetas. El número lo asigna el servidor y el pedido nace en
   * borrador; eso lo dice la barra en una línea, no un subtítulo de tres.
   */
  return (
    <div className={docUi.pagina}>
      <ActionBar
        pegajosa
        volver={{ to: '/compras/pedidos', label: 'Pedidos de compra' }}
        titulo="Nuevo pedido de compra"
        label="Crear pedido de compra"
        primary={
          <Button
            icon={<Icon name="check" size={16} />}
            loading={crear.isPending}
            onClick={guardar}
          >
            {crear.isPending ? 'Creando…' : 'Crear pedido'}
          </Button>
        }
        secondary={
          <>
            {/* Mostrar u ocultar la hoja, como en Ventas (Fase 236). */}
            <Button
              variant="secondary"
              icon={<Icon name={verPrevia ? 'eye-off' : 'eye'} size={16} />}
              onClick={() => setPreviaPedida(!verPrevia)}
              aria-expanded={verPrevia}
              aria-label={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
              title={verPrevia ? 'Ocultar vista previa' : 'Vista previa'}
            />
            <Button
              variant="ghost"
              disabled={crear.isPending}
              onClick={() => void navegar('/compras/pedidos')}
            >
              Cancelar
            </Button>
          </>
        }
        note={<p>Nace en borrador; el número lo asigna el servidor al guardar.</p>}
      />

      <div className={verPrevia && pantallaAncha ? editor.conPrevia : undefined}>
        <section className={`${styles.bloque} ${editor.columnaEditor}`}>
          {avisoCopia ? (
            <Alert tone={avisoCopia.tono} role={avisoCopia.tono === 'danger' ? 'alert' : 'status'}>
              <p>{avisoCopia.texto}</p>
            </Alert>
          ) : null}
          {crear.error ? (
            <Alert tone="danger" role="alert">
              <p>{crear.error.message}</p>
            </Alert>
          ) : null}
          {confirmaCeros && lineasEnCero.length > 0 ? (
            <Alert tone="warning" role="alert" title="Hay líneas con precio de compra 0">
              <p>
                {lineasEnCero.map((l) => l.sku || l.nombre || `línea ${l.numeroLinea}`).join(', ')}. Si es a propósito,
                tocá «Crear pedido» otra vez; si no, cargales el precio.
              </p>
            </Alert>
          ) : null}
          <FormularioPedido
            datos={datos}
            errores={errores}
            lineas={lineas}
            proveedor={proveedor}
            moneda={datos.moneda}
            editaIdentidad
            editaLogistica
            editaLineas
            totalesServidor={null}
            sinGuardar
            onCambiarCabecera={cambiar}
            onProveedor={elegirProveedor}
            onCambiarLineas={cambiarLineas}
          />
        </section>

        {verPrevia ? (
          <div className={editor.columnaPrevia}>
            <VistaPreviaPedidoCompra
              datos={datos}
              proveedor={proveedor}
              lineas={lineas}
              /* La hoja completa EL MISMO pedido que el formulario (Fase 241). */
              edicion={{
                identidad: true,
                logistica: true,
                lineas: true,
                onCabecera: cambiar,
                onProveedor: elegirProveedor,
                onLineas: cambiarLineas,
              }}
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}
