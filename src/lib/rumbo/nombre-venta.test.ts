// Rumbo a la U — local change (see RUMBO.md, cambio 31).
import { describe, expect, it } from 'vitest'
import { cleanStudentName, renameContactForSale } from './nombre-venta'

function fakeDb(result: { data: unknown[] | null; error: { message: string } | null } = { data: [{ id: 'k1' }], error: null }) {
  const calls: { table?: string; patch?: unknown; filters: [string, string, unknown][] } = { filters: [] }
  const builder: Record<string, unknown> = {
    update: (patch: unknown) => { calls.patch = patch; return builder },
    eq: (c: string, v: unknown) => { calls.filters.push(['eq', c, v]); return builder },
    neq: (c: string, v: unknown) => { calls.filters.push(['neq', c, v]); return builder },
    select: () => Promise.resolve(result),
  }
  return { db: { from: (t: string) => { calls.table = t; return builder } } as never, calls }
}

describe('student name on a confirmed sale (cambio 31)', () => {
  it('cleans spaces, caps at 120 and rejects empty or non-letter names', () => {
    expect(cleanStudentName('  María   Pérez ')).toBe('María Pérez')
    expect(cleanStudentName('x'.repeat(300))).toHaveLength(120)
    expect(cleanStudentName('')).toBeNull()
    expect(cleanStudentName('A')).toBeNull()
    expect(cleanStudentName('1234')).toBeNull()
    expect(cleanStudentName(null)).toBeNull()
  })

  it('renames the contact filtered by account and id, and reports the change', async () => {
    const { db, calls } = fakeDb()
    expect(await renameContactForSale(db, 'acc', 'k1', ' Ana  Pérez ')).toBe(true)
    expect(calls.table).toBe('contacts')
    expect(calls.patch).toEqual({ name: 'Ana Pérez' })
    expect(calls.filters).toEqual([['eq', 'account_id', 'acc'], ['eq', 'id', 'k1'], ['neq', 'name', 'Ana Pérez']])
  })

  it('does nothing without a usable name (no query at all)', async () => {
    const { db, calls } = fakeDb()
    expect(await renameContactForSale(db, 'acc', 'k1', undefined)).toBe(false)
    expect(calls.table).toBeUndefined()
  })

  it('returns false when the name was already that one, and never throws on a DB error', async () => {
    expect(await renameContactForSale(fakeDb({ data: [], error: null }).db, 'acc', 'k1', 'Ana Pérez')).toBe(false)
    expect(await renameContactForSale(fakeDb({ data: null, error: { message: 'boom' } }).db, 'acc', 'k1', 'Ana Pérez')).toBe(false)
  })
})
