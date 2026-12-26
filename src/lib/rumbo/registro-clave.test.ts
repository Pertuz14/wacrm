import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestRegistration } from '@/lib/ai/payment-alerts'

// RUMBO.md, cambio 34: la plataforma exige la clave compartida para registrar un aviso aprobado en Telegram
describe('requestRegistration', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('manda la clave compartida a la plataforma', async () => {
    vi.stubEnv('RUMBO_CHECKOUT_SECRET', 'secreto-de-prueba-0123456789abcdef-x')
    vi.stubEnv('RUMBO_PLATFORM_URL', 'https://plataforma.test')
    const fetcher = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetcher)
    const id = '11111111-2222-4333-8444-555555555555'
    await requestRegistration(id)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      `https://plataforma.test/api/crm/alertas-pago/${id}/registrar`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer secreto-de-prueba-0123456789abcdef-x' }),
      }),
    )
  })
})
