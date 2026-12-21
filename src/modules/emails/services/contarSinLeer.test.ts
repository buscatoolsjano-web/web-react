import { describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/services/supabase/client', () => ({ supabase: { rpc } }))

const { contarSinLeer } = await import('./bandeja')

describe('contarSinLeer', () => {
  it('cuenta sólo Recibidos, como el número de Gmail', async () => {
    rpc.mockResolvedValue({ data: [{ total_sin_leer: 57 }], error: null })
    await expect(contarSinLeer('c1')).resolves.toBe(57)
    expect(rpc).toHaveBeenCalledWith(
      'listar_bandeja_email',
      expect.objectContaining({ p_company: 'c1', p_carpeta: 'recibidos', p_sin_leer: true, p_limite: 1 }),
    )
  })

  it('sin filas, cero', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await expect(contarSinLeer('c1')).resolves.toBe(0)
  })
})
