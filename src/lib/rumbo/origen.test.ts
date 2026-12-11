// Rumbo a la U — local change (see RUMBO.md, cambio 29).
import { describe, expect, it } from 'vitest'
import { contactOrigin, originByPhone, originForPlatform, parseOriginPhone } from './origen'

/** A tiny Supabase stand-in: contacts and lead_sources, every filter recorded. */
function fakeDb(rows: { contacts?: Record<string, unknown>[]; lead_sources?: Record<string, unknown>[] }, filters: [string, string, unknown][] = []) {
  return {
    from(table: string) {
      const conds: [string, unknown][] = []
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, value: unknown) => { conds.push([col, value]); filters.push([table, col, value]); return builder },
        in: (col: string, values: unknown[]) => { conds.push([`${col}:in`, values]); filters.push([table, `${col}:in`, values]); return builder },
        order: () => builder,
        limit: () => builder,
        then: (resolve: (v: { data: unknown[]; error: null }) => void) => {
          const data = ((rows as Record<string, Record<string, unknown>[] | undefined>)[table] ?? []).filter((r) =>
            conds.every(([col, value]) => (col.endsWith(':in') ? (value as unknown[]).includes(r[col.slice(0, -3)]) : r[col] === value)))
          resolve({ data, error: null })
        },
      }
      return builder
    },
  }
}

const CONTACT = { id: 'k1', account_id: 'acc', phone: '584121234567', phone_normalized: '584121234567', name: 'Ana Pérez' }
const AD = { account_id: 'acc', contact_id: 'k1', source: 'anuncio_meta', detail: 'Vas al Propedéutico', ad_id: '120000111', created_at: '2026-12-01T10:00:00Z' }

describe('Rumbo origin for the payment link (cambio 29)', () => {
  it('only source, label and detail travel (no ad id), trimmed', () => {
    const o = originForPlatform({ source: 'anuncio_meta', label: 'Anuncio de Meta', detail: `  ${'x'.repeat(300)} `, adId: '123' })
    expect(Object.keys(o ?? {}).sort()).toEqual(['detail', 'label', 'source'])
    expect(o?.detail).toHaveLength(120)
    expect(originForPlatform({ source: 'web', label: 'Página web', detail: '  ', adId: null })).toEqual({ source: 'web', label: 'Página web', detail: null })
    expect(originForPlatform(null)).toBeNull()
  })

  it('the phone must be 8 to 15 digits, nothing else', () => {
    expect(parseOriginPhone('584121234567')).toBe('584121234567')
    expect(parseOriginPhone(' 584121234567 ')).toBe('584121234567')
    for (const bad of ['+584121234567', '1234567', '1'.repeat(16), '58412-1234567', "58412' or 1=1", '', null, 584121234567, ['584121234567']]) {
      expect(parseOriginPhone(bad)).toBeNull()
    }
  })

  it('finds the contact of THIS account by phone and returns its latest real origin', async () => {
    const filters: [string, string, unknown][] = []
    const db = fakeDb({
      contacts: [CONTACT, { ...CONTACT, id: 'otra', account_id: 'otra-cuenta' }],
      lead_sources: [AD, { ...AD, source: 'whatsapp', detail: null, ad_id: null, created_at: '2026-12-05T10:00:00Z' }],
    }, filters)
    expect(await originByPhone(db as never, 'acc', '584121234567')).toEqual({ source: 'anuncio_meta', label: 'Anuncio de Meta', detail: 'Vas al Propedéutico' })
    expect(filters).toContainEqual(['contacts', 'account_id', 'acc'])
    expect(filters).toContainEqual(['lead_sources', 'account_id', 'acc'])
    // Another account's contact is never read
    expect(await originByPhone(db as never, 'nadie', '584121234567')).toBeNull()
  })

  it('unknown phone, no arrivals or a failing database → null (never throws)', async () => {
    expect(await originByPhone(fakeDb({ contacts: [CONTACT] }) as never, 'acc', '584129999999')).toBeNull()
    expect(await originByPhone(fakeDb({ contacts: [CONTACT] }) as never, 'acc', '584121234567')).toBeNull()
    const broken = { from: () => { throw new Error('db down') } }
    expect(await contactOrigin(broken as never, 'acc', 'k1')).toBeNull()
    expect(await contactOrigin(fakeDb({}) as never, 'acc', null)).toBeNull()
  })
})
