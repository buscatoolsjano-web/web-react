/**
 * Los primeros pasos de una empresa nueva (2026-12-15). PURO.
 *
 * Quien entra a una empresa recién creada ve un ERP vacío y no sabe por dónde
 * empezar. Esta lista se lo dice, en orden, y se tacha SOLA con lo que ya hay
 * cargado: no hay que marcar nada a mano, ni puede quedar tildado algo que no
 * se hizo.
 *
 * El orden importa: los datos de la empresa van primero porque salen en cada
 * documento impreso, y no se puede cotizar sin clientes ni productos.
 */

export interface EstadoEmpresa {
  datosCompletos: boolean
  hayProductos: boolean
  hayClientes: boolean
  hayCotizaciones: boolean
  hayProveedores: boolean
  hayEquipo: boolean
}

export interface PasoInicial {
  clave: keyof EstadoEmpresa
  titulo: string
  ayuda: string
  ruta: string
  boton: string
  hecho: boolean
}

export function primerosPasos(e: EstadoEmpresa, opciones: { conCompras: boolean }): PasoInicial[] {
  const pasos: Omit<PasoInicial, 'hecho'>[] = [
    {
      clave: 'datosCompletos',
      titulo: 'Completá los datos de la empresa',
      ayuda: 'El CUIT, la dirección y el logo salen en cada cotización y nota de entrega que imprimas.',
      ruta: '/configuracion/empresa',
      boton: 'Ir a los datos',
    },
    {
      clave: 'hayProductos',
      titulo: 'Cargá tus productos',
      ayuda: 'De a uno con «Nuevo», o muchos de una vez con «Importar» desde un Excel.',
      ruta: '/catalogo',
      boton: 'Ir al catálogo',
    },
    {
      clave: 'hayClientes',
      titulo: 'Cargá tu primer cliente',
      ayuda: 'Con la razón social alcanza; el resto se completa después.',
      ruta: '/clientes/nuevo',
      boton: 'Nuevo cliente',
    },
    {
      clave: 'hayCotizaciones',
      titulo: 'Hacé tu primera cotización',
      ayuda: 'Elegís el cliente, sumás productos y la mandás en PDF. De ahí salen el pedido, la nota de entrega y la factura.',
      ruta: '/ventas/cotizaciones/nueva',
      boton: 'Nueva cotización',
    },
    ...(opciones.conCompras
      ? [
          {
            clave: 'hayProveedores' as const,
            titulo: 'Cargá un proveedor',
            ayuda: 'Para pedirle mercadería y que el stock entre al recibirla.',
            ruta: '/compras/proveedores/nuevo',
            boton: 'Nuevo proveedor',
          },
        ]
      : []),
    {
      clave: 'hayEquipo',
      titulo: 'Sumá a tu equipo',
      ayuda: 'Invitá a cada persona con su email y elegí qué puede hacer.',
      ruta: '/configuracion/usuarios',
      boton: 'Ir a usuarios',
    },
  ]
  return pasos.map((p) => ({ ...p, hecho: e[p.clave] }))
}
