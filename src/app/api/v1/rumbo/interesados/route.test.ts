// Rumbo a la U — local change (see RUMBO.md, cambio 30).
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ dbCalls: 0, scopes: [] as unknown[] }))

/** Rows as the database has them, personal columns included: none of it may leave the route. */
const ROWS = [
  {
    id: 'ls-1', account_id: 'account-1', contact_id: 'contacto-ana', source: 'anuncio_meta', ad_piece: 'prope-reel',
    detail: 'Hola, soy Ana Pérez', first_message: 'Mi número es 584121234567', ad_id: '120000111', created_at: '2026-12-10T15:00:00Z',
  },
  {
    id: 'ls-2', account_id: 'account-1', contact_id: 'contacto-luis', source: 'diagnostico', ad_piece: null,
    detail: 'Mini diagnóstico del SIMADI', first_message: 'Luis, correo luis@example.com', ad_id: null, created_at: '2026-12-11T12:00:00Z',
  },
]

vi.mock('@/lib/auth/api-context', async () => {
  const { unauthorized } = await import('@/lib/api/v1/respond')
  return {
    requireApiKey: vi.fn(async (request: Request, scope: unknown) => {
      mocks.scopes.push(scope)
      if (request.headers.get('authorization') !== 'Bearer buena') throw unauthorized()
      return {
        accountId: 'account-1',
        supabase: {
          from() {
            mocks.dbCalls++
            const q: Record<string, unknown> = {}
            for (const m of ['select', 'eq', 'gte', 'lt', 'order']) q[m] = () => q
            q.range = async () => ({ data: ROWS, error: null })
            return q
          },
        },
      }
    }),
  }
})

import { GET } from './route'

const call = (query: string, key: string | null = 'buena') =>
  GET(new Request(`https://x.test/api/v1/rumbo/interesados${query}`, { headers: key ? { authorization: `Bearer ${key}` } : {} }))

describe('GET /api/v1/rumbo/interesados (cambio 30)', () => {
  it('answers only counts: no ids, names, phones, messages or details', async () => {
    const res = await call('?desde=2026-12-10&hasta=2026-12-11')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = await res.json()
    expect(body.data).toMatchObject({ total: 2, anuncios: 1, por_fuente: { anuncio_meta: 1, diagnostico: 1 }, por_pieza: { 'prope-reel': 1 } })
    expect(mocks.scopes).toContain('sales:write')
    const raw = JSON.stringify(body)
    for (const personal of ['Ana', 'Luis', '584121234567', 'luis@', 'contacto-', 'ls-1', '120000111', 'Hola', 'account-1']) {
      expect(raw).not.toContain(personal)
    }
  })

  it('without a valid key: the generic 401, before reading the parameters or the database', async () => {
    const before = mocks.dbCalls
    for (const [q, key] of [['?desde=2026-12-10&hasta=2026-12-11', null], ['?desde=x', 'mala'], ['', null]] as [string, string | null][]) {
      const res = await call(q, key)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: { code: 'unauthorized', message: 'Missing or invalid API key' } })
    }
    expect(mocks.dbCalls).toBe(before)
  })

  it('strict dates (and at most 120 days) before touching the database', async () => {
    const before = mocks.dbCalls
    for (const q of ['', '?desde=2026-12-10', '?desde=2026-13-01&hasta=2026-12-11', '?desde=2026-12-11&hasta=2026-12-10', '?desde=2026-01-01&hasta=2026-12-11', '?desde=2026-12-10T00:00&hasta=2026-12-11']) {
      const res = await call(q)
      expect(res.status).toBe(400)
      expect((await res.json()).error.code).toBe('bad_request')
    }
    expect(mocks.dbCalls).toBe(before)
  })
})
