import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HERRAMIENTAS } from '../asistente/herramientas.ts'
import { SENSIBLES } from '../asistente/aprobaciones.ts'
import { tocaCorreo } from '../asistente/conversacion.ts'
import { crearPantalla, SECCIONES } from '../../../src/modules/asistente/lib/enPantalla.ts'
import { VOZ_HABILITADOS } from '../../../src/modules/asistente/lib/vozHabilitados.ts'
import { configuracion, cuerpoDelPase, DE_PANTALLA, declaracion, esDeConsulta, herramientasDeVoz, PANTALLAS, paraDecir, puedeHablar, uuidDe } from './logica.ts'

const quien = { hoy: 'martes 29 de diciembre de 2026', quien: 'Jano' }

describe('La voz del Asistente', () => {
  it('sólo tiene consultas: nada que escriba, frene para aprobar ni lea correo', () => {
    const ids = herramientasDeVoz().map((h) => h.id)
    expect(ids).toHaveLength(12)
    expect(ids.filter((id) => id in SENSIBLES || tocaCorreo(id))).toEqual([])
    expect(ids.filter((id) => /^(crear|editar|cambiar|convertir|registrar|actualizar|ajustar|enviar|responder|asignar|mandar|agregar|quitar|preparar)_/.test(id))).toEqual([])
    expect(esDeConsulta('crear_cotizacion')).toBe(false)
  })

  it('una herramienta nueva no entra sola', () => {
    expect(herramientasDeVoz().length).toBeLessThan(HERRAMIENTAS.length)
  })

  it('las de pantalla llegan al modelo, pero el servidor no las corre', () => {
    const texto = JSON.stringify(configuracion(quien))
    for (const h of DE_PANTALLA) {
      expect(texto).toContain(`"${h.name}"`)
      expect(esDeConsulta(h.name)).toBe(false)
      expect(HERRAMIENTAS.some((x) => x.id === h.name)).toBe(false)
    }
  })

  it('el navegador conoce las mismas pantallas y acciones', () => {
    expect(Object.keys(SECCIONES).sort()).toEqual([...PANTALLAS].sort())
    // Alcanza con ver los nombres: sin navegador no se pueden ejecutar.
    const fuente = crearPantalla.toString()
    for (const h of DE_PANTALLA) expect(fuente).toContain(h.name)
  })

  it('declara los parámetros con los tipos de Gemini', () => {
    const d = declaracion(herramientasDeVoz().find((h) => h.id === 'buscar_documentos')!) as {
      parameters: { type: string; properties: Record<string, { type: string; enum?: string[] }>; required: string[] }
    }
    expect(d.parameters.type).toBe('OBJECT')
    expect(d.parameters.properties['limite']!.type).toBe('INTEGER')
    expect(d.parameters.properties['tipo']!.enum).toContain('pedido')
    expect(d.parameters.required).toEqual(['tipo'])
  })

  it('el pase es de un solo uso, vence y lleva toda la configuración', () => {
    const p = cuerpoDelPase({ ahora: new Date('2026-12-29T12:00:00Z'), ...quien })
    expect(p).toMatchObject({ uses: 1, expireTime: '2026-12-29T12:15:00.000Z', newSessionExpireTime: '2026-12-29T12:01:00.000Z' })
    expect(p['bidiGenerateContentSetup']).toEqual(configuracion(quien))
    // Con una máscara, el navegador podría pisar el resto.
    expect(p).not.toHaveProperty('fieldMask')
  })

  it('sólo habla quien está habilitado', () => {
    expect(puedeHablar('ef829295-3992-40c8-b85b-49a6d1713d5a')).toBe(true)
    expect(puedeHablar('520c906e-df47-449d-9bc1-5ad9b484ea21')).toBe(false)
    expect(puedeHablar('')).toBe(false)
  })

  it('la pantalla le muestra la llamada a los mismos que el servidor deja hablar', () => {
    const fuente = readFileSync(new URL('./logica.ts', import.meta.url), 'utf8')
    const lista = /HABILITADOS[^=]*= new Set\(\[([^\]]*)\]/.exec(fuente)?.[1] ?? ''
    expect([...lista.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()).toEqual([...VOZ_HABILITADOS].sort())
  })

  it('recorta lo largo y rechaza ids sin forma', () => {
    expect(paraDecir('x'.repeat(7000))).toContain('[…cortado')
    expect(paraDecir('corto')).toBe('corto')
    expect(uuidDe('no')).toBe('')
    expect(uuidDe(7)).toBe('')
  })
})
