// Rumbo a la U — local change (see RUMBO.md, cambio 30).
import { describe, expect, it } from 'vitest'
import { countInterested, countRows, MAX_DAYS, parseInterestedRange, type InterestedRange } from './interesados'

const range = (desde: string, hasta: string) => parseInterestedRange(desde, hasta) as InterestedRange

describe('the range of dates', () => {
  it('both days included, in Caracas time (UTC−4)', () => {
    const r = range('2026-12-01', '2026-12-07')
    expect(r.from.toISOString()).toBe('2026-12-01T04:00:00.000Z')
    expect(r.to.toISOString()).toBe('2026-12-08T04:00:00.000Z')
  })

  it('rejects anything that is not a real date, a reversed range or more than 120 days', () => {
    for (const [a, b] of [
      ['2026-12-1', '2026-12-07'], ['2026-02-30', '2026-03-01'], ['hoy', '2026-12-07'], [null, '2026-12-07'],
      ['2026-12-01', null], ["2026-12-01' or 1=1", '2026-12-07'], ['2026-12-08', '2026-12-07'], ['+2026-12-01', '2026-12-07'],
    ] as [string | null, string | null][]) {
      expect(parseInterestedRange(a, b)).toHaveProperty('error')
    }
    expect(parseInterestedRange('2026-08-15', '2026-12-12')).not.toHaveProperty('error') // 120 days
    expect(parseInterestedRange('2026-08-14', '2026-12-12')).toHaveProperty('error') // 121
    expect(MAX_DAYS).toBe(120)
  })
})

describe('counting new contacts', () => {
  const r = range('2026-12-10', '2026-12-11')
  const rows = [
    { source: 'anuncio_instagram', ad_piece: null, created_at: '2026-12-10T05:00:00Z' },
    { source: 'anuncio_meta', ad_piece: 'prope-reel', created_at: '2026-12-10T15:00:00Z' },
    { source: 'publicacion', ad_piece: 'reel-1612-analogias', created_at: '2026-12-11T03:59:00Z' }, // still the 10th in Caracas
    { source: 'diagnostico', ad_piece: null, created_at: '2026-12-11T04:00:00Z' }, // the 11th
    { source: 'colegio', ad_piece: null, created_at: '2026-12-11T12:00:00Z' },
    { source: 'rara', ad_piece: '<b>', created_at: '2026-12-11T13:00:00Z' },
  ]

  it('per day, per source, per piece, and how many from ads; schools outside the total', () => {
    const out = countRows(r, rows)
    expect(out).toMatchObject({ total: 5, anuncios: 2, por_pieza: { 'prope-reel': 1, 'reel-1612-analogias': 1 } })
    expect(out.por_fuente).toEqual({ anuncio_instagram: 1, anuncio_meta: 1, publicacion: 1, diagnostico: 1, colegio: 1, otro: 1 })
    expect(out.fuentes.diagnostico).toBe('Diagnóstico gratis (web)')
    expect(out.dias.map((d) => [d.fecha, d.total, d.anuncios])).toEqual([['2026-12-10', 3, 2], ['2026-12-11', 2, 0]])
  })

  it('every day of the range appears, with zeros', () => {
    const out = countRows(range('2026-12-01', '2026-12-03'), [])
    expect(out.dias.map((d) => d.fecha)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03'])
    expect(out.total).toBe(0)
  })

  it('reads only counting columns of new, non-backfilled contacts of the account, page by page', async () => {
    const calls: { select: string; filters: string[] }[] = []
    const page = Array.from({ length: 1000 }, () => ({ source: 'web', ad_piece: null, created_at: '2026-12-10T12:00:00Z' }))
    let n = 0
    const db = {
      from: () => {
        const c = { select: '', filters: [] as string[] }
        calls.push(c)
        const q: Record<string, unknown> = {}
        q.select = (cols: string) => { c.select = cols; return q }
        for (const m of ['eq', 'gte', 'lt', 'order']) q[m] = (col: string, v: unknown) => { c.filters.push(`${m}:${col}:${String(v)}`); return q }
        q.range = async () => ({ data: n++ === 0 ? page : rows.slice(0, 2), error: null })
        return q
      },
    }
    const out = await countInterested(db as never, 'acc', r)
    expect(out.total).toBe(1002)
    expect(calls).toHaveLength(2)
    expect(calls[0].select).toBe('source, ad_piece, created_at')
    expect(calls[0].filters).toEqual(expect.arrayContaining(['eq:account_id:acc', 'eq:is_first_touch:true', 'eq:backfilled:false']))
  })
})
