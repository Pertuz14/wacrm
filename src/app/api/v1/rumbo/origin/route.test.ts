// Rumbo a la U — local change (see RUMBO.md, cambio 29).
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ filters: [] as [string, string, unknown][], fromCalls: 0 }))

const ROWS: Record<string, Record<string, unknown>[]> = {
  contacts: [
    { id: 'k1', account_id: 'account-1', phone: '584121234567', phone_normalized: '584121234567', name: 'Ana' },
    { id: 'k2', account_id: 'otra-cuenta', phone: '584125550000', phone_normalized: '584125550000', name: 'Otra' },
  ],
  lead_sources: [
    { account_id: 'account-1', contact_id: 'k1', source: 'anuncio_meta', detail: 'Vas al Propedéutico', ad_id: '120000111', ad_piece: 'prope-reel', first_message: 'Hola, soy Ana', created_at: '2026-12-01T10:00:00Z' },
    { account_id: 'otra-cuenta', contact_id: 'k2', source: 'web', detail: null, ad_id: null, created_at: '2026-12-01T10:00:00Z' },
  ],
}

function fakeSupabase() {
  return {
    from(table: string) {
      mocks.fromCalls++
      const conds: [string, unknown][] = []
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, value: unknown) => { conds.push([col, value]); mocks.filters.push([table, col, value]); return builder },
        in: (col: string, values: unknown[]) => { conds.push([`${col}:in`, values]); return builder },
        order: () => builder,
        limit: () => builder,
        then: (resolve: (v: { data: unknown[]; error: null }) => void) => resolve({
          data: (ROWS[table] ?? []).filter((r) => conds.every(([c, v]) => (c.endsWith(':in') ? (v as unknown[]).includes(r[c.slice(0, -3)]) : r[c] === v))),
          error: null,
        }),
      }
      return builder
    },
  }
}

vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: vi.fn(async () => ({ supabase: fakeSupabase(), accountId: 'account-1' })),
}))

import { POST } from './route'

const call = (body: unknown) => POST(new Request('https://x.test/api/v1/rumbo/origin', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
}))

describe('POST /api/v1/rumbo/origin (cambio 29)', () => {
  it('returns only the origin (with its ad and piece, cambio 30) of the contact of the key’s account', async () => {
    const res = await call({ phone: '584121234567' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ data: { origin: {
      source: 'anuncio_meta', label: 'Anuncio de Meta', detail: 'Vas al Propedéutico',
      ad_id: '120000111', ad_title: 'Vas al Propedéutico', ad_piece: 'prope-reel',
    } } })
    // Nothing personal: not the name, the phone, the contact id or the first message
    expect(JSON.stringify(body)).not.toMatch(/Ana|584121234567|k1|Hola/)
    expect(mocks.filters).toContainEqual(['contacts', 'account_id', 'account-1'])
  })

  it('a phone of another account (or unknown) → origin null', async () => {
    expect(await (await call({ phone: '584125550000' })).json()).toEqual({ data: { origin: null } })
    expect(await (await call({ phone: '584129999999' })).json()).toEqual({ data: { origin: null } })
  })

  it('rejects anything that is not 8–15 digits before touching the database', async () => {
    const before = mocks.fromCalls
    for (const body of [{ phone: '+584121234567' }, { phone: '123' }, { phone: "58412' or '1'='1" }, { phone: 584121234567 }, {}, 'no-json', null]) {
      const res = await call(body)
      expect(res.status).toBe(400)
      expect((await res.json()).error.code).toBe('bad_request')
    }
    expect(mocks.fromCalls).toBe(before)
  })
})
