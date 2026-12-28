import { beforeEach, describe, expect, it, vi } from 'vitest'

const estado = vi.hoisted(
  (): { portada: unknown; error: unknown; filas: unknown[]; llamadas: string[] } => ({
  llamadas: [] as string[],
  portada: null,
  error: null as { message: string } | null,
  filas: [] as unknown[],
}),
)

vi.mock('@/features/empresa/catalogoCompartido', () => ({ usaCatalogoCompartido: () => false }))
vi.mock('./pvp', () => ({ pedirPvp: () => Promise.resolve(new Map()) }))
vi.mock('@/services/supabase/client', () => {
  const cadena: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in']) cadena[m] = () => cadena
  cadena['then'] = (ok: (v: unknown) => unknown) => Promise.resolve({ data: estado.filas, error: null }).then(ok)
  return {
    supabase: {
      from: () => cadena,
      rpc: (nombre: string) => {
        estado.llamadas.push(nombre)
        if (nombre === 'catalogo_portada') return Promise.resolve({ data: estado.portada, error: estado.error })
        if (nombre === 'search_products') return Promise.resolve({ data: [{ id: 'b', rank_position: 1, total_count: 7 }], error: null })
        return Promise.resolve({ data: { total: 7, total_catalogo: 7 }, error: null })
      },
    },
  }
})

const { construirPlanDeConsulta } = await import('../lib/planDeConsulta')
const { FILTROS_INICIALES } = await import('../types')
const { entraEnLaPortada } = await import('./portada')
const { consultarProductos } = await import('./productos')
const { obtenerFacetas } = await import('./facetas')

const plan = (cambios = {}) => construirPlanDeConsulta({ ...FILTROS_INICIALES, ...cambios }, 'c1')
const fila = (id: string) => ({ id, sku: id, name: id, attributes: {}, product_prices: [], product_images: [], brands: null, product_categories: null })

beforeEach(() => {
  estado.llamadas = []
  estado.error = null
  estado.portada = { ids: ['a', 'b'], total: 21936, facetas: { total: 21936, total_catalogo: 21936 } }
  estado.filas = [fila('b'), fila('a')]
})

describe('la portada del catálogo', () => {
  it('sirve sólo para el catálogo sin filtros y los primeros 100', () => {
    expect(entraEnLaPortada(plan())).toBe(true)
    expect(entraEnLaPortada(plan({ pagina: 2 }))).toBe(true)
    expect(entraEnLaPortada(plan({ pagina: 3 }))).toBe(false)
    for (const f of [{ q: 'torx' }, { marca: 'm' }, { categoria: 'x' }, { serie: 's' }, { subtipos: ['t'] },
      { atributos: { medida: ['T25'] } }, { rangos: { largo: { min: 1, max: null } } }, { orden: 'sku' }])
      expect(entraEnLaPortada(plan(f))).toBe(false)
  })

  it('lista y conteos salen de un solo pedido, en el orden guardado', async () => {
    const [pagina, facetas] = await Promise.all([consultarProductos(plan(), null, true), obtenerFacetas(plan())])
    expect(estado.llamadas).toEqual(['catalogo_portada'])
    expect(pagina.productos.map((p) => p.id)).toEqual(['a', 'b'])
    expect(pagina.total).toBe(21936)
    expect(facetas.total).toBe(21936)
  })

  it('después de editar algo no usa lo guardado', async () => {
    await consultarProductos(plan(), null, true, false)
    await obtenerFacetas(plan(), false)
    expect(estado.llamadas).toEqual(['search_products', 'catalog_facets'])
  })

  it('quien no es interno busca con sus permisos', async () => {
    await consultarProductos(plan(), null, false)
    expect(estado.llamadas).toEqual(['search_products'])
  })

  it('si la base no la da, hace la consulta de siempre', async () => {
    estado.portada = null
    expect((await consultarProductos(plan(), null, true)).total).toBe(7)
    estado.error = { message: 'no existe' }
    expect((await obtenerFacetas(plan())).total).toBe(7)
  })
})
