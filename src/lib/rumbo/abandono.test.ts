// Rumbo (RUMBO.md, cambios 18 y 19): el abandono del enlace y la marca de los envíos automáticos.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  sendTelegramText: vi.fn(async () => true),
  upsert: vi.fn(async () => ({ error: null })),
  from: vi.fn(),
}))

vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: vi.fn(async () => ({
    supabase: {
      from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: '11111111-1111-1111-1111-111111111111', contact_id: 'c1' } }) }) }) }) }),
    },
    accountId: 'account-1',
  })),
}))
vi.mock('@/lib/notifications/telegram', () => ({
  isTelegramConfigured: () => true,
  sendTelegramText: mocks.sendTelegramText,
  sendTelegramImage: vi.fn(),
}))
vi.mock('@/lib/ai/bot-alerts', () => ({ alertPaymentToVerify: vi.fn() }))
vi.mock('@/lib/ai/pipeline-sync', () => ({ syncDealForTurn: vi.fn() }))
vi.mock('@/lib/api/v1/contacts', () => ({ resolveAuditUserId: vi.fn() }))

import { POST } from '@/app/api/v1/rumbo/checkout/route'
import { debeAvisarAbandono } from './abandono'
import { marcarAutomatico } from './mensajes-automaticos'

const abandono = (extra: Record<string, unknown>) =>
  POST(new Request('https://x.test/api/v1/rumbo/checkout', {
    method: 'POST',
    body: JSON.stringify({ event: 'checkout_abandoned', conversation_id: '11111111-1111-1111-1111-111111111111', name: 'Ana', summary: 'SIMADI · Paquete', ...extra }),
  }))

beforeEach(() => mocks.sendTelegramText.mockClear())

describe('checkout_abandoned y el campo avisar', () => {
  it('sin el campo avisa como hoy', async () => {
    const res = await abandono({})
    expect(res.status).toBe(200)
    expect(mocks.sendTelegramText).toHaveBeenCalledTimes(1)
    expect((await res.json()).data).toEqual({ notified: true })
  })

  it('con avisar: true también avisa', async () => {
    await abandono({ avisar: true })
    expect(mocks.sendTelegramText).toHaveBeenCalledTimes(1)
  })

  it('con avisar: false no manda Telegram y el evento responde igual de bien', async () => {
    const res = await abandono({ avisar: false })
    expect(res.status).toBe(200)
    expect(mocks.sendTelegramText).not.toHaveBeenCalled()
    expect((await res.json()).data).toEqual({ notified: false })
  })

  it('solo un false de verdad lo apaga', () => {
    expect(debeAvisarAbandono({ avisar: 'false' })).toBe(true)
    expect(debeAvisarAbandono({ avisar: 0 })).toBe(true)
    expect(debeAvisarAbandono(null)).toBe(true)
    expect(debeAvisarAbandono({ avisar: false })).toBe(false)
  })
})

describe('marcarAutomatico', () => {
  it('anota el id del mensaje', async () => {
    const db = { from: vi.fn(() => ({ upsert: mocks.upsert })) }
    await marcarAutomatico(db as never, 'm1')
    expect(db.from).toHaveBeenCalledWith('rumbo_mensajes_automaticos')
    expect(mocks.upsert).toHaveBeenCalledWith({ message_id: 'm1' }, { onConflict: 'message_id', ignoreDuplicates: true })
  })

  it('nunca rompe el envío (sin id, o si la base falla)', async () => {
    await expect(marcarAutomatico({} as never, null)).resolves.toBeUndefined()
    await expect(marcarAutomatico({ from: () => { throw new Error('x') } } as never, 'm1')).resolves.toBeUndefined()
  })
})
