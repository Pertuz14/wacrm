// Rumbo (RUMBO.md, cambio 22): what the CRM asks the platform about a web visit.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fetchVisitByTouch, fetchVisitData, fetchVisitPiece } from './visit-data'

const answer = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('visit data from the platform', () => {
  const before = process.env.RUMBO_CHECKOUT_SECRET
  beforeEach(() => { process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40) })
  afterEach(() => { process.env.RUMBO_CHECKOUT_SECRET = before })

  it('reads the ad piece and rejects anything that is not a plain slug', async () => {
    expect(await fetchVisitPiece('abcdefgh23', answer({ pieza: 'prope-reel' }))).toBe('prope-reel')
    expect(await fetchVisitPiece('abcdefgh23', answer({ pieza: '<b>x</b>' }))).toBeNull()
    expect(await fetchVisitPiece('abcdefgh23', answer({}))).toBeNull()
    expect(await fetchVisitPiece('abcdefgh23', answer({ pieza: 'prope-reel' }, 500))).toBeNull()
  })

  it('never asks without the secret or with a malformed visit code', async () => {
    let calls = 0
    const spy = (async () => { calls++; return new Response('{}') }) as unknown as typeof fetch
    expect(await fetchVisitPiece('NOT-A-CODE', spy)).toBeNull()
    process.env.RUMBO_CHECKOUT_SECRET = ''
    expect(await fetchVisitPiece('abcdefgh23', spy)).toBeNull()
    expect(calls).toBe(0)
  })

  it('a failing platform never throws', async () => {
    const boom = (async () => { throw new Error('down') }) as unknown as typeof fetch
    expect(await fetchVisitPiece('abcdefgh23', boom)).toBeNull()
    expect(await fetchVisitData('abcdefgh23', boom)).toBeNull()
  })

  it('the Conversions API data is unchanged by the piece', async () => {
    const d = await fetchVisitData('abcdefgh23', answer({ fbc: 'fb.1.1.abc', fbp: 'fb.1.1.2', ip: '1.2.3.4', agente: 'A', pieza: 'prope-reel' }))
    expect(d).toEqual({ fbc: 'fb.1.1.abc', fbp: 'fb.1.1.2', ip: '1.2.3.4', userAgent: 'A' })
  })

  it('the tap lookup sends the text and accepts only a well-formed answer', async () => {
    const sent: string[] = []
    const spy = (async (_u: string, init: RequestInit) => { sent.push(String(init.body)); return new Response(JSON.stringify({ visita: 'abcdefgh23', pieza: 'ucab-reel', metodo: 'saludo' })) }) as unknown as typeof fetch
    expect(await fetchVisitByTouch('Hola! Quiero (vi la web por un anuncio)', spy)).toEqual({ visit: 'abcdefgh23', piece: 'ucab-reel', method: 'saludo' })
    expect(JSON.parse(sent[0]).texto).toBe('Hola! Quiero (vi la web por un anuncio)')
    expect(await fetchVisitByTouch('x', answer({}))).toBeNull()
    expect(await fetchVisitByTouch('x', answer({ visita: 'NOPE', metodo: 'hora' }))).toBeNull()
    expect(await fetchVisitByTouch('x', answer({ visita: 'abcdefgh23', metodo: 'adivinado' }))).toBeNull()
    expect(await fetchVisitByTouch('x', (async () => { throw new Error('down') }) as unknown as typeof fetch)).toBeNull()
  })
})
