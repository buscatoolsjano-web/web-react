import { beforeEach, expect, it, vi } from 'vitest'

const estado = vi.hoisted(() => ({ llamadas: [] as string[], falla: false }))
const DOC = { document_id: 'd1', doc_type: 'quote', numero: 'COTI1', fecha: '2026-12-01', active_reasons: ['x'], unverifiable_reasons: [] }

vi.mock('@/services/supabase/client', () => {
  const cadena: Record<string, unknown> = {}
  for (const m of ['select', 'eq']) cadena[m] = () => cadena
  cadena['order'] = () => Promise.resolve({ data: [DOC], error: null })
  return {
    supabase: {
      from: (t: string) => { estado.llamadas.push(t); return cadena },
      rpc: (n: string) => {
        estado.llamadas.push(n)
        if (n === 'inicio_operativo')
          return Promise.resolve(estado.falla ? { data: null, error: { message: 'x' } } : { data: { actividad: [{ periodo: 'mes' }], atencion: [DOC] }, error: null })
        return Promise.resolve({ data: null, error: { message: 'sin_permiso' } })
      },
    },
  }
})

const { documentosEnAtencion } = await import('./atencion')
const { actividadDelInicio } = await import('./actividadDelInicio')

beforeEach(() => { estado.llamadas = []; estado.falla = false })

it('la actividad y la atención viajan juntas', async () => {
  const [a, d] = await Promise.all([actividadDelInicio('c1', null), documentosEnAtencion('c1')])
  expect(estado.llamadas).toEqual(['inicio_operativo'])
  expect(a).toHaveLength(1)
  expect(d.documentos[0]).toMatchObject({ id: 'd1', tipo: 'cotizacion' })
})

it('si falla, cada bloque pide lo suyo y uno no voltea al otro', async () => {
  estado.falla = true
  const [a, d] = await Promise.allSettled([actividadDelInicio('c1', null), documentosEnAtencion('c1')])
  expect(a.status).toBe('rejected')
  expect(a.status === 'rejected' && (a.reason as { codigo: string }).codigo).toBe('sin_permiso')
  expect(d.status === 'fulfilled' && d.value.total).toBe(1)
})
