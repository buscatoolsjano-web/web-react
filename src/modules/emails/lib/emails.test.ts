import { describe, expect, it } from 'vitest'
import { FILTROS_INICIALES, type SugerenciaCliente } from '../types'
import { dependeDelTrabajo, escribirFiltros, hayFiltrosActivos, leerFiltros } from './filtros'
import { ErrorContenido, clasificarRespuesta, mensajeDeError } from './errores'
import {
  adjuntosVisibles,
  puedeSerOrdenDeCompra,
  fechaBandeja,
  presentarSugerencias,
  resumenParticipantes,
  tamanoLegible,
} from './formato'
import { puedeUsarEmails } from './permisos'

const UUID = '0b5c8a8e-6f0e-4d3c-9a57-1a2b3c4d5e6f'

describe('filtros en la URL', () => {
  it('ida y vuelta', () => {
    const f = {
      ...FILTROS_INICIALES,
      q: 'cotización',
      soloNoLeidos: true,
      estado: 'en_proceso' as const,
      asignado: UUID,
      cliente: 'sin' as const,
      soloConAdjuntos: true,
      pagina: 3,
      porPagina: 50,
    }
    expect(leerFiltros(escribirFiltros(f))).toEqual(f)
  })

  it('la URL por defecto está vacía', () => {
    expect(escribirFiltros(FILTROS_INICIALES).toString()).toBe('')
  })

  it('ignora valores inventados en vez de mandarlos al servidor', () => {
    const f = leerFiltros(
      new URLSearchParams('estado=spam&asignado=robert;drop&cliente=todos&cuenta=x&per=1000&page=-2'),
    )
    expect(f.estado).toBeNull()
    expect(f.asignado).toBeNull()
    expect(f.cliente).toBeNull()
    expect(f.cuenta).toBeNull()
    expect(f.porPagina).toBe(25)
    expect(f.pagina).toBe(1)
  })

  it('acepta yo y nadie', () => {
    expect(leerFiltros(new URLSearchParams('asignado=yo')).asignado).toBe('yo')
    expect(leerFiltros(new URLSearchParams('asignado=nadie')).asignado).toBe('nadie')
  })

  it('la carpeta viaja en la URL y lo inventado cae en Recibidos', () => {
    expect(leerFiltros(new URLSearchParams('carpeta=enviados')).carpeta).toBe('enviados')
    expect(leerFiltros(new URLSearchParams('carpeta=archivados')).carpeta).toBe('archivados')
    expect(leerFiltros(new URLSearchParams('carpeta=eliminados')).carpeta).toBe('eliminados')
    expect(leerFiltros(new URLSearchParams('carpeta=spam')).carpeta).toBe('recibidos')
    expect(escribirFiltros({ ...FILTROS_INICIALES, carpeta: 'enviados' }).get('carpeta')).toBe('enviados')
    // Recibidos es el valor por defecto: no ensucia la URL.
    expect(escribirFiltros(FILTROS_INICIALES).has('carpeta')).toBe(false)
  })

  /*
   * «Todos» era la carpeta por defecto hasta la Fase 40. Un favorito o un link
   * pegado en un chat con `carpeta=todos` no tiene que dar error: aterriza en
   * Recibidos, que es la que abre.
   */
  it('un link viejo con carpeta=todos aterriza en Recibidos', () => {
    expect(leerFiltros(new URLSearchParams('carpeta=todos')).carpeta).toBe('recibidos')
  })

  it('«sin responder» viaja en la URL y cuenta como filtro', () => {
    expect(leerFiltros(new URLSearchParams('sinresponder=1')).soloSinResponder).toBe(true)
    expect(leerFiltros(new URLSearchParams('')).soloSinResponder).toBe(false)
    expect(escribirFiltros({ ...FILTROS_INICIALES, soloSinResponder: true }).get('sinresponder')).toBe('1')
    expect(hayFiltrosActivos({ ...FILTROS_INICIALES, soloSinResponder: true })).toBe(true)
  })

  // La carpeta es dónde estás parado, no un recorte: si contara como filtro,
  // «Limpiar filtros» te sacaría de Enviados sin avisar.
  it('la casilla NO cuenta como filtro activo (es una pestaña)', () => {
    expect(hayFiltrosActivos({ ...FILTROS_INICIALES, cuenta: '11111111-1111-1111-1111-111111111111' })).toBe(false)
  })

  it('la carpeta NO cuenta como filtro activo', () => {
    expect(hayFiltrosActivos({ ...FILTROS_INICIALES, carpeta: 'eliminados' })).toBe(false)
  })

  it('sabe cuándo hay filtros y cuándo un cambio de trabajo puede sacar filas', () => {
    expect(hayFiltrosActivos(FILTROS_INICIALES)).toBe(false)
    expect(hayFiltrosActivos({ ...FILTROS_INICIALES, soloNoLeidos: true })).toBe(true)
    expect(dependeDelTrabajo({ ...FILTROS_INICIALES, soloNoLeidos: true })).toBe(false)
    expect(dependeDelTrabajo({ ...FILTROS_INICIALES, estado: 'resuelto' })).toBe(true)
  })
})

describe('permisos: quién ve Emails', () => {
  it.each([
    ['admin', true],
    ['employee', true],
    ['salesperson', false],
    ['technician', false],
    ['customer', false],
    ['distributor', false],
    ['', false],
    [null, false],
  ])('%s → %s', (rol, esperado) => {
    expect(puedeUsarEmails(rol)).toBe(esperado)
  })
})

describe('errores del servicio de contenido', () => {
  it('usa el código del cuerpo si es conocido', () => {
    expect(clasificarRespuesta(502, { error: 'gmail_no_autorizado' })).toBe('gmail_no_autorizado')
  })
  it('cae al status si el cuerpo no sirve', () => {
    expect(clasificarRespuesta(401, null)).toBe('sesion_invalida')
    expect(clasificarRespuesta(429, { error: 'otra cosa' })).toBe('gmail_ocupado')
    expect(clasificarRespuesta(503, '<html>')).toBe('gmail_no_disponible')
  })
  it('nunca muestra texto crudo: todo código tiene un mensaje propio', () => {
    for (const c of ['sesion_invalida', 'hilo_no_disponible', 'gmail_ocupado', 'gmail_no_autorizado', 'desconocido'] as const) {
      expect(mensajeDeError(c)).not.toMatch(/google|stack|error:/i)
    }
  })
  it('ofrece reintentar sólo lo que puede cambiar', () => {
    expect(new ErrorContenido('gmail_ocupado').reintentable).toBe(true)
    expect(new ErrorContenido('hilo_no_disponible').reintentable).toBe(false)
    expect(new ErrorContenido('sesion_invalida').reintentable).toBe(false)
  })
})

describe('formato', () => {
  it('tamaños', () => {
    expect(tamanoLegible(0)).toBe('—')
    expect(tamanoLegible(512)).toBe('512 B')
    expect(tamanoLegible(20480)).toBe('20 KB')
    expect(tamanoLegible(3 * 1024 * 1024 + 200000)).toBe('3,2 MB')
  })

  it('la fecha de hoy muestra la hora', () => {
    const ahora = new Date('2026-09-12T15:00:00-03:00')
    expect(fechaBandeja('2026-09-12T09:05:00-03:00', ahora)).toMatch(/09:05/)
    expect(fechaBandeja(null, ahora)).toBe('—')
  })

  it('los adjuntos listados no incluyen las imágenes inline del cuerpo', () => {
    const a = [
      { partId: '1', nombre: 'logo', mime: 'image/png', tamano: 1, contentId: 'x', inline: true },
      { partId: '2', nombre: 'factura.pdf', mime: 'application/pdf', tamano: 1, contentId: null, inline: false },
    ]
    expect(adjuntosVisibles(a).map((x) => x.nombre)).toEqual(['factura.pdf'])
  })

  /*
   * Fase 40: qué adjunto se ofrece mandar al importador de OC. Es sólo el
   * tipo —PDF, lo único que el importador sabe leer—; si ADEMÁS es una orden
   * lo decide la IA al leerla y la persona confirmando el documento.
   */
  it('sólo un PDF se ofrece como orden de compra', () => {
    expect(puedeSerOrdenDeCompra('application/pdf')).toBe(true)
    // Gmail manda el mime con parámetros a veces.
    expect(puedeSerOrdenDeCompra('application/pdf; charset=binary')).toBe(true)
    expect(puedeSerOrdenDeCompra('APPLICATION/PDF')).toBe(true)
    expect(puedeSerOrdenDeCompra(' application/pdf ')).toBe(true)
  })

  it('una planilla o una imagen no se ofrecen: seria ofrecer un error', () => {
    expect(puedeSerOrdenDeCompra('application/vnd.ms-excel')).toBe(false)
    expect(puedeSerOrdenDeCompra('image/png')).toBe(false)
    expect(puedeSerOrdenDeCompra('application/octet-stream')).toBe(false)
    expect(puedeSerOrdenDeCompra('')).toBe(false)
  })

  it('los participantes excluyen el propio buzón', () => {
    expect(resumenParticipantes(['info@bt.com', 'a@x.com', 'b@y.com', 'c@z.com'], 'INFO@bt.com')).toBe(
      'a@x.com, b@y.com y 1 más',
    )
  })
})

describe('sugerencias de CRM', () => {
  const s = (p: Partial<SugerenciaCliente>): SugerenciaCliente => ({
    clienteId: 'c1',
    clienteNombre: 'Cliente',
    contactoId: null,
    contactoNombre: null,
    direccion: 'a@x.com',
    clase: 'exacto',
    ...p,
  })

  it('el exacto único es el único recomendado', () => {
    const r = presentarSugerencias([
      s({ clienteId: 'c2', clienteNombre: 'Dominio SA', clase: 'sugerido_dominio' }),
      s({ clienteId: 'c1', clienteNombre: 'Exacto SA' }),
    ])
    expect(r.map((x) => [x.clienteNombre, x.recomendada])).toEqual([
      ['Exacto SA', true],
      ['Dominio SA', false],
    ])
  })

  it('dos exactos distintos: ninguno recomendado', () => {
    const r = presentarSugerencias([s({ clienteId: 'c1' }), s({ clienteId: 'c2' })])
    expect(r.every((x) => !x.recomendada)).toBe(true)
  })

  it('un ambiguo nunca es recomendado', () => {
    expect(presentarSugerencias([s({ clase: 'ambiguo' })])[0]?.recomendada).toBe(false)
  })
})
