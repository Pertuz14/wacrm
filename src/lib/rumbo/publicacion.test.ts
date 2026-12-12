// Rumbo a la U — local change (see RUMBO.md, cambio 30).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fetchPublicationPiece } from './publicacion'
import { encodeMark, readPublicationCode, readVisitCode } from '@/lib/leads/invisible-mark'
import { readSchoolRef } from '@/lib/leads/school-ref'

const answer = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

/**
 * The exact mark the platform writes for the code «k7p2m» + network letter «a» (Instagram):
 * codificar('k7p2ma', 'publicacion') of web/simadi src/public/js/marca-ref.js, as code points.
 */
const PLATFORM_MARK = String.fromCodePoint(
  ...'2060 200c 200b 200d 200c 200c 2060 200b 200b 2060 200b 200c 200c 2060 200b 200d 200d 200b 200b 200b 2060'
    .split(' ')
    .map((h) => parseInt(h, 16)),
)

describe('the post short-link mark (start «3 1»)', () => {
  it('reads exactly what the platform writes, and only as a post', () => {
    const text = `Hola, quiero el paquete completo de preparación para el SIMADI${PLATFORM_MARK} (vi una publicación)`
    expect(PLATFORM_MARK).toHaveLength(21)
    expect(readPublicationCode(text)).toBe('k7p2ma')
    expect(encodeMark('k7p2ma', 'publication')).toBe(PLATFORM_MARK)
    expect(readVisitCode(text)).toBeNull()
    expect(readSchoolRef(text)).toBeNull()
  })

  it('lives next to a school mark without mixing them', () => {
    const text = `Quiero info${encodeMark('k7p2ma', 'publication')} (vi la web por una publicación)${encodeMark('abcd23', 'school')}`
    expect(readPublicationCode(text)).toBe('k7p2ma')
    expect(readSchoolRef(text)).toBe('abcd23')
  })
})

describe('piece and network of a post from the platform', () => {
  const before = process.env.RUMBO_CHECKOUT_SECRET
  beforeEach(() => { process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40) })
  afterEach(() => { process.env.RUMBO_CHECKOUT_SECRET = before })

  it('asks POST /api/crm/enlace-corto with the secret and keeps only a clean piece and a known network', async () => {
    const calls: [string, RequestInit][] = []
    const spy = (async (url: string, init: RequestInit) => {
      calls.push([url, init])
      return new Response(JSON.stringify({ pieza: 'reel-1612-analogias', red: 'instagram', otra: 'cosa' }))
    }) as unknown as typeof fetch
    expect(await fetchPublicationPiece('k7p2ma', spy)).toEqual({ piece: 'reel-1612-analogias', network: 'instagram' })
    expect(calls[0][0]).toMatch(/\/api\/crm\/enlace-corto$/)
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ codigo: 'k7p2ma' })
    expect((calls[0][1].headers as Record<string, string>).Authorization).toBe(`Bearer ${'x'.repeat(40)}`)

    expect(await fetchPublicationPiece('k7p2ma', answer({ pieza: '<b>x</b>', red: 'myspace' }))).toBeNull()
    expect(await fetchPublicationPiece('k7p2ma', answer({ pieza: 'reel-1', red: 'myspace' }))).toEqual({ piece: 'reel-1', network: null })
    expect(await fetchPublicationPiece('k7p2ma', answer({ red: 'sin-red' }))).toEqual({ piece: null, network: 'sin-red' })
    expect(await fetchPublicationPiece('k7p2ma', answer({ pieza: 'reel-1' }, 404))).toBeNull()
  })

  it('never asks without the secret or with a malformed code; a failing platform never throws', async () => {
    let calls = 0
    const spy = (async () => { calls++; return new Response('{}') }) as unknown as typeof fetch
    expect(await fetchPublicationPiece('NO-VALE', spy)).toBeNull()
    expect(await fetchPublicationPiece('k7p2m0', spy)).toBeNull() // 0 is not in the alphabet
    process.env.RUMBO_CHECKOUT_SECRET = 'corto'
    expect(await fetchPublicationPiece('k7p2ma', spy)).toBeNull()
    expect(calls).toBe(0)
    process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
    const boom = (async () => { throw new Error('down') }) as unknown as typeof fetch
    expect(await fetchPublicationPiece('k7p2ma', boom)).toBeNull()
  })
})
