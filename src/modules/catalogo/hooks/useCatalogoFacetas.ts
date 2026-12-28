import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEmpresa } from '@/features/empresa/useEmpresa'
import { categorias as categoriasPublicas } from '@/modules/publico/services/catalogoPublico'
import { construirPlanDeConsulta } from '../lib/planDeConsulta'
import {
  obtenerFacetas,
  listaPorDefecto,
  listarCategorias,
  listarDefinicionesDeAtributos,
  listarMarcas,
  listarAtributosPorCategoria,
  crearMarca,
  crearCategoriaDelCatalogo,
} from '../services/facetas'
import type { CategoriaResumen, Facetas, FiltrosCatalogo, ListaDePrecios, MarcaDelCatalogo } from '../types'

/**
 * Datos de apoyo del catálogo: marcas, categorías, atributos y listas.
 *
 * Cambian muy poco (25, 8, 26 y 4 filas), así que van con staleTime de 5
 * minutos. Se piden una vez por sesión y por empresa.
 *
 * `companyId` es la primera parte de cada clave: al cambiar de empresa,
 * TanStack Query no puede confundir una caché con otra ni por accidente.
 */
const CINCO_MINUTOS = 5 * 60_000

export function useMarcas(companyId: string | null, { alAbrir = false }: { alAbrir?: boolean } = {}) {
  return useQuery({
    queryKey: ['catalogo', companyId, 'marcas'],
    queryFn: () => listarMarcas(companyId!),
    enabled: companyId !== null,
    staleTime: CINCO_MINUTOS,
    ...(alAbrir ? { refetchOnMount: 'always' as const, refetchOnWindowFocus: 'always' as const } : {}),
  })
}

/**
 * Crear una marca desde el alta de producto (Fase 223).
 *
 * Al terminar invalida la lista de marcas de la empresa activa, para que la
 * marca recién creada aparezca en el desplegable. Quien la crea la selecciona
 * en el acto con lo que devuelve la mutación, sin esperar esa relectura.
 */
export function useCrearMarca() {
  const qc = useQueryClient()
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  return useMutation<MarcaDelCatalogo, Error, string>({
    mutationFn: (nombre) => crearMarca(companyId!, nombre),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['catalogo', companyId, 'marcas'] })
    },
  })
}

/**
 * `alAbrir`: relee al montar aunque la caché sea reciente. Lo usa el alta de
 * producto: una categoría creada recién en Configuración (otra pestaña) tiene
 * que aparecer sin esperar los 5 minutos ni recargar la página.
 */
export function useCategorias(companyId: string | null, { alAbrir = false }: { alAbrir?: boolean } = {}) {
  return useQuery({
    queryKey: ['catalogo', companyId, 'categorias'],
    queryFn: () => listarCategorias(companyId!),
    enabled: companyId !== null,
    staleTime: CINCO_MINUTOS,
    ...(alAbrir ? { refetchOnMount: 'always' as const, refetchOnWindowFocus: 'always' as const } : {}),
  })
}

/** Crear una categoría desde el alta de producto; la deja en la lista al instante. */
export function useCrearCategoria() {
  const qc = useQueryClient()
  const { activa } = useEmpresa()
  const companyId = activa?.companyId ?? null
  return useMutation<CategoriaResumen, Error, string>({
    mutationFn: (nombre) => crearCategoriaDelCatalogo(companyId!, nombre),
    onSuccess: async (c) => {
      qc.setQueryData<CategoriaResumen[]>(['catalogo', companyId, 'categorias'], (xs) => [...(xs ?? []), c])
      await qc.invalidateQueries({ queryKey: ['catalogo', companyId, 'categorias'] })
    },
  })
}

/**
 * Las portadas del catálogo público (la foto que un admin eligió por categoría),
 * para que la guía con fotos del ERP muestre las MISMAS fotos que la web
 * (Fase 174). Devuelve el catálogo público de Buscatools; el que lo consume lo
 * matchea por slug público. Misma clave que la web: comparte caché si ya se
 * visitó el sitio. `staleTime` de una hora porque cambian casi nunca.
 */
export function usePortadasPublicas() {
  return useQuery({
    queryKey: ['catalogo-publico', 'categorias'],
    queryFn: categoriasPublicas,
    staleTime: 60 * 60_000,
  })
}

export function useDefinicionesDeAtributos(companyId: string | null) {
  return useQuery({
    queryKey: ['catalogo', companyId, 'atributos'],
    queryFn: () => listarDefinicionesDeAtributos(companyId!),
    enabled: companyId !== null,
    staleTime: CINCO_MINUTOS,
  })
}

export interface EstadoListasDePrecios {
  listas: ListaDePrecios[]
  /** La lista que se usa si el usuario no eligió otra. */
  porDefecto: ListaDePrecios | null
  /** true cuando hay más de una: recién ahí tiene sentido mostrar el selector. */
  puedeElegir: boolean
  cargando: boolean
}

/**
 * Listas de precios visibles.
 *
 * RLS decide cuáles llegan. Un customer recibe exactamente una, así que
 * `puedeElegir` es false y no se dibuja ningún selector: no hay entre qué
 * elegir. Un interno recibe las tres de su empresa.
 */
export function useListasDePrecios(companyId: string | null): EstadoListasDePrecios {
  // Ya vienen con la membresía, en el mismo viaje que la empresa (Fase 39).
  // Antes eran una consulta aparte de ~119 ms que se metía en el medio de la
  // cadena del catálogo: ver el comentario de `ListaDePreciosDeEmpresa`.
  //
  // `cargando` queda en false apenas hay empresa activa, y eso es lo que
  // destraba `search_products` un viaje antes.
  const { activa, cargando } = useEmpresa()

  // El id se sigue recibiendo y se compara: si el que pide no es el de la
  // empresa activa, no se le devuelven listas que no son suyas.
  const listas = activa !== null && activa.companyId === companyId ? (activa.listasDePrecios ?? []) : []

  return {
    listas,
    porDefecto: listaPorDefecto(listas),
    puedeElegir: listas.length > 1,
    cargando: companyId !== null && cargando,
  }
}

/**
 * Relación atributo → categorías (70 filas). Cambia muy poco: staleTime largo.
 */
export function useAtributosPorCategoria(companyId: string | null) {
  return useQuery({
    queryKey: ['catalogo', companyId, 'atributosPorCategoria'],
    queryFn: () => listarAtributosPorCategoria(companyId!),
    enabled: companyId !== null,
    staleTime: CINCO_MINUTOS,
  })
}

/**
 * Opciones disponibles para cada filtro, dado el contexto actual.
 *
 * Depende de los filtros, así que la clave de caché los incluye. Sigue
 * llevando `companyId` primero: al cambiar de empresa, TanStack Query no
 * puede confundir una entrada con otra.
 *
 * `placeholderData` mantiene visibles las opciones anteriores mientras
 * llegan las nuevas, para que los conteos no parpadeen en cada click —
 * PERO SÓLO DENTRO DE LA MISMA EMPRESA, porque si no anularía el
 * removeQueries del cambio de empresa y se verían facetas de la anterior.
 */
export function useFacetas(companyId: string | null, filtros: FiltrosCatalogo) {
  const qc = useQueryClient()
  return useQuery<Facetas>({
    queryKey: ['catalogo', companyId, 'facetas', { ...filtros, pagina: 1, porPagina: 0 }],
    queryFn: ({ queryKey }) =>
      obtenerFacetas(
        construirPlanDeConsulta(filtros, companyId!),
        qc.getQueryState(queryKey)?.isInvalidated !== true,
      ),
    enabled: companyId !== null,
    placeholderData: (previa, consultaPrevia) => {
      const empresaPrevia = consultaPrevia?.queryKey[1]
      if (empresaPrevia !== companyId) return undefined
      // Al cambiar de CATEGORÍA no se mantiene el placeholder (Fase 206): las
      // facetas de la categoría anterior son de otro rubro, y mostrarlas
      // mientras cargan las nuevas hacía que al tocar «Atornilladores» se
      // vieran ~1,5 s los filtros de «Puntas y tubos». Sin placeholder, la guía
      // muestra «cargando» por ese rato en vez de filtros equivocados. En los
      // refinamientos DENTRO de la misma categoría sí se mantiene, para que los
      // conteos no parpadeen.
      const catPrevia = (consultaPrevia?.queryKey[3] as FiltrosCatalogo | undefined)?.categoria
      return catPrevia === filtros.categoria ? previa : undefined
    },
    // Los conteos por categoría cambian poco; 5 min (antes 30 s) para que los
    // chips se vean al instante al volver y no se recalculen en cada visita.
    staleTime: CINCO_MINUTOS,
  })
}
