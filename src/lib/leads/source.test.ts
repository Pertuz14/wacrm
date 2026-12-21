import { describe, it, expect } from 'vitest'
import {
  classifyInbound,
  classifyMessageMarker,
  classifyWhatsAppReferral,
  originNote,
  recordLeadSource,
} from './source'
import { furthest, stageKinds } from './report'
import { encodeMark } from './invisible-mark'

describe('classifyWhatsAppReferral', () => {
  it('tells Instagram ads from Facebook ads and keeps the ad id and click id', () => {
    expect(
      classifyWhatsAppReferral({
        source_type: 'ad',
        source_id: '120200001',
        source_url: 'https://www.instagram.com/p/abc/',
        headline: 'Prepárate para el SIMADI',
        ctwa_clid: 'clid-1',
      }),
    ).toEqual({
      source: 'anuncio_instagram',
      detail: 'Prepárate para el SIMADI',
      adId: '120200001',
      sourceUrl: 'https://www.instagram.com/p/abc/',
      clickId: 'clid-1',
    })
    expect(classifyWhatsAppReferral({ source_type: 'ad', source_url: 'https://fb.me/xyz', body: 'Guía' })?.source).toBe(
      'anuncio_facebook',
    )
    expect(classifyWhatsAppReferral({ source_type: 'ad', source_id: '9' })?.source).toBe('anuncio_meta')
    expect(classifyWhatsAppReferral({ source_type: 'post', source_url: 'https://fb.com/p' })?.source).toBe('publicacion')
    expect(classifyWhatsAppReferral(undefined)).toBeNull()
  })
})

describe('classifyMessageMarker', () => {
  it('reads "(vi la web)" and keeps what the person asked for', () => {
    expect(classifyMessageMarker('Hola, quiero el paquete completo (vi la web)')).toMatchObject({
      source: 'web',
      detail: 'Hola, quiero el paquete completo',
    })
  })

  it('reads a web visit that came from a Meta ad', () => {
    expect(classifyMessageMarker('Hola, quiero el Programa UCAB (vi la web por un anuncio)')).toMatchObject({
      source: 'anuncio_meta',
      detail: 'Hola, quiero el Programa UCAB',
    })
  })

  it('reads TikTok, Instagram and unknown "(vi X)" markers', () => {
    expect(classifyMessageMarker('Hola, quiero información (vi TikTok)')?.source).toBe('tiktok')
    expect(classifyMessageMarker('Hola (vi en Instagram).')?.source).toBe('instagram')
    expect(classifyMessageMarker('Hola (vi un volante)')).toMatchObject({ source: 'otro', detail: 'un volante' })
    expect(classifyMessageMarker('Los vi en tiktok y quiero info')?.source).toBe('tiktok')
  })

  it('tells a school asking for the diagnostic from a student who saw the web', () => {
    expect(classifyMessageMarker('Hola, escribo de un colegio y quiero información sobre el diagnóstico para 5.º año (vi la web)')).toMatchObject({
      source: 'colegio',
      detail: 'Hola, escribo de un colegio y quiero información sobre el diagnóstico para 5.º año',
    })
    // A student who only mentions their school stays a web lead
    expect(classifyMessageMarker('Hola, quiero el paquete completo, soy del colegio San José (vi la web)')?.source).toBe('web')
  })

  // Rumbo (RUMBO.md, cambio 30): the post short links and the free mini diagnostic are sources of their own
  it('reads «(vi una publicación)» and «(vi la web por una publicación)» as a post', () => {
    expect(classifyMessageMarker('Hola, quiero el paquete completo de preparación para el SIMADI (vi una publicación)')).toMatchObject({
      source: 'publicacion',
      detail: 'Hola, quiero el paquete completo de preparación para el SIMADI',
    })
    expect(classifyMessageMarker('Hola, quiero el Programa UCAB (vi la web por una publicación)')?.source).toBe('publicacion')
    expect(classifyMessageMarker('Hola (vi una publicacion)')?.source).toBe('publicacion')
  })

  const MINI = 'Hola, hice el mini diagnóstico del SIMADI (área Ciencias de la Salud): Razonamiento verbal 3 de 5, Área 2 de 5. ¿Cómo me preparo?'
  it('the free mini diagnostic is «diagnostico», with the area and never the results', () => {
    const c = classifyMessageMarker(`${MINI} (vi la web)`)
    expect(c).toMatchObject({ source: 'diagnostico', detail: 'Mini diagnóstico del SIMADI (área Ciencias de la Salud)' })
    expect(c?.detail).not.toMatch(/de 5/)
    expect(classifyMessageMarker('Hola, hice el mini diagnostico del SIMADI: 3 de 5 (vi la web)')?.detail).toBe('Mini diagnóstico del SIMADI')
  })

  it('the mini diagnostic from an ad or a post keeps that origin', () => {
    expect(classifyMessageMarker(`${MINI} (vi la web por un anuncio)`)?.source).toBe('anuncio_meta')
    expect(classifyMessageMarker(`${MINI} (vi la web por una publicación)`)?.source).toBe('publicacion')
    expect(classifyInbound({ channel: 'whatsapp', isFirstInbound: true, text: `${MINI} (vi la web)`, waReferral: { source_type: 'ad', source_id: '9' } })?.source).toBe('anuncio_meta')
  })

  it('ignores normal messages', () => {
    expect(classifyMessageMarker('Hola, quiero información')).toBeNull()
    expect(classifyMessageMarker('')).toBeNull()
  })
})

describe('classifyInbound', () => {
  const base = { channel: 'whatsapp' as const, isFirstInbound: true, text: 'Hola' }

  it('counts a plain first message as direct WhatsApp, and later ones as nothing', () => {
    expect(classifyInbound(base)?.source).toBe('whatsapp')
    expect(classifyInbound({ ...base, isFirstInbound: false })).toBeNull()
  })

  it('records an ad click even on a later message', () => {
    expect(
      classifyInbound({ ...base, isFirstInbound: false, waReferral: { source_type: 'ad', source_id: '1' } })?.source,
    ).toBe('anuncio_meta')
  })

  it('Instagram: ad, comment-to-DM, or plain DM', () => {
    const ig = { channel: 'instagram' as const, isFirstInbound: true, text: 'Hola' }
    expect(classifyInbound({ ...ig, igReferral: { ad_id: '5', ads_context_data: { ad_title: 'Guía' } } })).toMatchObject({
      source: 'anuncio_instagram',
      adId: '5',
      detail: 'Guía',
    })
    expect(classifyInbound({ ...ig, commentKeyword: 'GUIA' })).toMatchObject({ source: 'comentario_instagram', detail: 'GUIA' })
    expect(classifyInbound(ig)?.source).toBe('instagram')
  })

  it('writes a readable contact note', () => {
    expect(
      originNote({ source: 'anuncio_instagram', detail: 'Guía SIMADI', adId: '77', sourceUrl: null, clickId: null }),
    ).toBe('📍 Origen: Anuncio de Instagram «Guía SIMADI» (ID del anuncio 77)')
  })
})

describe('recordLeadSource', () => {
  function fakeDb(prior: unknown[]) {
    const inserts: { table: string; row: Record<string, unknown> }[] = []
    const from = (table: string) => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'order']) q[m] = () => q
      q.limit = async () => ({ data: prior, error: null })
      q.insert = async (row: Record<string, unknown>) => {
        inserts.push({ table, row })
        return { error: null }
      }
      return q
    }
    return { db: { from } as unknown as Parameters<typeof recordLeadSource>[0], inserts }
  }
  const args = {
    accountId: 'a',
    contactId: 'c',
    conversationId: 'v',
    userId: 'u',
    channel: 'whatsapp' as const,
    isFirstInbound: true,
    text: 'Quiero la guía (vi la web)',
  }

  it('stores the first touch and a contact note', async () => {
    const { db, inserts } = fakeDb([])
    await recordLeadSource(db, args)
    expect(inserts[0]).toMatchObject({ table: 'lead_sources', row: { source: 'web', is_first_touch: true } })
    expect(inserts[1]).toMatchObject({ table: 'contact_notes' })
  })

  // Rumbo (RUMBO.md, cambio 22): the ad piece of a web visit from a Meta ad
  it('a web visit from a Meta ad stores its piece and shows it in the note', async () => {
    const { db, inserts } = fakeDb([])
    const asked: string[] = []
    const text = `Quiero la preparación${encodeMark('abcdefgh23', 'visit')} (vi la web por un anuncio)`
    await recordLeadSource(db, { ...args, text }, { visitPiece: async (code) => { asked.push(code); return 'prope-reel' } })
    expect(asked).toEqual(['abcdefgh23'])
    expect(inserts[0]).toMatchObject({ table: 'lead_sources', row: { source: 'anuncio_meta', visit_code: 'abcdefgh23', ad_piece: 'prope-reel' } })
    expect(String(inserts[1].row.note_text)).toContain('· pieza prope-reel')
  })

  // Rumbo (RUMBO.md, cambio 30): a post's short link straight to WhatsApp
  it('a post short link stores its piece and shows piece and network in the note', async () => {
    const { db, inserts } = fakeDb([])
    const asked: string[] = []
    const text = `Quiero la preparación${encodeMark('k7p2ma', 'publication')} (vi una publicación)`
    await recordLeadSource(db, { ...args, text }, {
      publicationPiece: async (code) => { asked.push(code); return { piece: 'reel-1612-analogias', network: 'instagram' } },
      visitPiece: async () => { throw new Error('must not ask the visit') },
    })
    expect(asked).toEqual(['k7p2ma'])
    expect(inserts[0]).toMatchObject({ table: 'lead_sources', row: { source: 'publicacion', ad_piece: 'reel-1612-analogias' } })
    expect(inserts[0].row).not.toHaveProperty('visit_code')
    expect(String(inserts[1].row.note_text)).toContain('· pieza reel-1612-analogias · Instagram')
  })

  it('a post without an answer from the platform (or without the mark) stays «publicacion» without a piece', async () => {
    for (const text of [`Quiero la guía${encodeMark('k7p2ma', 'publication')} (vi una publicación)`, 'Quiero la guía (vi una publicación)']) {
      const { db, inserts } = fakeDb([])
      await recordLeadSource(db, { ...args, text }, { publicationPiece: async () => null })
      expect(inserts[0]).toMatchObject({ row: { source: 'publicacion' } })
      expect(inserts[0].row).not.toHaveProperty('ad_piece')
    }
  })

  // Rumbo (RUMBO.md, cambio 33): the phone stripped the invisible mark → the platform finds the tap
  it('an ad message without the mark recovers the visit from its WhatsApp tap', async () => {
    const { db, inserts } = fakeDb([])
    const asked: string[] = []
    const text = 'Buenas, quiero\u00a0la preparación (vi la web por un anuncio)'
    await recordLeadSource(db, { ...args, text }, {
      visitByTouch: async (t) => { asked.push(t); return { visit: 'abcdefgh23', piece: 'ucab-reel', method: 'espacios' } },
      visitPiece: async () => { throw new Error('must not ask the piece again') },
    })
    expect(asked).toEqual([text])
    expect(inserts[0]).toMatchObject({ row: { source: 'anuncio_meta', visit_code: 'abcdefgh23', ad_piece: 'ucab-reel' } })
  })

  it('a marked ad message never asks for the tap; no tap found keeps the origin without a code', async () => {
    let asked = 0
    const marked = fakeDb([])
    await recordLeadSource(marked.db, { ...args, text: `Quiero${encodeMark('abcdefgh23', 'visit')} (vi la web por un anuncio)` }, {
      visitByTouch: async () => { asked++; return null }, visitPiece: async () => 'prope-reel',
    })
    expect(asked).toBe(0)
    const lost = fakeDb([])
    await recordLeadSource(lost.db, { ...args, text: 'Quiero algo (vi la web por un anuncio)' }, { visitByTouch: async () => null })
    expect(lost.inserts[0].row).toMatchObject({ source: 'anuncio_meta' })
    expect(lost.inserts[0].row).not.toHaveProperty('visit_code')
  })

  it('a Click-to-WhatsApp ad keeps its ad id as the piece (ready for direct ads)', async () => {
    const { db, inserts } = fakeDb([])
    await recordLeadSource(db, { ...args, text: '¿Cuánto cuesta?', waReferral: { source_type: 'ad', source_id: '120254530774950248', source_url: 'https://www.instagram.com/p/x', ctwa_clid: 'clid-1' } as never })
    expect(inserts[0]).toMatchObject({ row: { source: 'anuncio_instagram', ad_id: '120254530774950248', ad_piece: '120254530774950248', click_id: 'clid-1' } })
  })

  it('a plain web visit does not ask for a piece', async () => {
    const { db, inserts } = fakeDb([])
    let asked = 0
    await recordLeadSource(db, args, { visitPiece: async () => { asked++; return 'x' } })
    expect(asked).toBe(0)
    expect(inserts[0].row).not.toHaveProperty('ad_piece')
  })

  it('skips the same origin repeated within hours', async () => {
    const { db, inserts } = fakeDb([{ source: 'web', detail: 'x', ad_id: null, created_at: new Date().toISOString() }])
    await recordLeadSource(db, args)
    expect(inserts).toHaveLength(0)
  })

  /** A fake database that answers each query by its table and filters. */
  function igDb(answer: (table: string, filters: string[]) => unknown[]) {
    const inserts: { table: string; row: Record<string, unknown> }[] = []
    const from = (table: string) => {
      const filters: string[] = []
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'order']) q[m] = () => q
      for (const m of ['eq', 'not', 'in', 'like', 'ilike']) q[m] = (c: string, v: unknown, w?: unknown) => { filters.push(`${m}:${c}:${String(w ?? v)}`); return q }
      q.limit = async () => ({ data: answer(table, filters), error: null })
      q.insert = async (row: Record<string, unknown>) => { inserts.push({ table, row }); return { error: null } }
      return q
    }
    return { db: { from } as unknown as Parameters<typeof recordLeadSource>[0], inserts }
  }
  const POST = 'https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=18132752353882978'
  const AD = { source: 'anuncio_instagram', detail: 'SIMADI A · Reel', ad_id: '1202540' }
  const igArgs = { ...args, channel: 'instagram' as const, text: '[Compartió una publicación de Instagram]' }

  it('Instagram: the ad post without a referral takes the ad of an earlier arrival with that post', async () => {
    const { db, inserts } = igDb((t, f) => (t === 'lead_sources' && f.includes(`eq:source_url:${POST}`) ? [AD] : []))
    await recordLeadSource(db, { ...igArgs, igSharedAssetId: '18132752353882978' })
    expect(inserts[0]).toMatchObject({ table: 'lead_sources', row: { ...AD, source_url: POST } })
  })

  it('Instagram: before 18-nov the post was only in the messages of the earlier conversation', async () => {
    const { db, inserts } = igDb((t, f) =>
      t === 'messages' ? [{ conversation_id: 'conv-genesis' }] : t === 'lead_sources' && f.some((x) => x.startsWith('in:conversation_id')) ? [AD] : [],
    )
    await recordLeadSource(db, { ...igArgs, igSharedAssetId: '18132752353882978' })
    expect(inserts[0]).toMatchObject({ row: { ...AD, source_url: POST } })
  })

  it('Instagram: a post of an unknown ad is a plain arrival that keeps the post for later', async () => {
    const { db, inserts } = igDb(() => [])
    await recordLeadSource(db, { ...igArgs, igSharedAssetId: '18132752353882978' })
    expect(inserts[0]).toMatchObject({ row: { source: 'instagram', ad_id: null, source_url: POST } })
  })

  it('Instagram: the ad referral (on the question) takes the post of its conversation', async () => {
    const { db, inserts } = igDb((t, f) => (f.some((x) => x.startsWith('like:source_url')) ? [{ source_url: POST }] : []))
    await recordLeadSource(db, {
      ...igArgs, text: '¿Cómo funciona?', isFirstInbound: false,
      igReferral: { ad_id: '1202540', source: 'ADS', ads_context_data: { ad_title: 'SIMADI A' } },
    })
    expect(inserts[0]).toMatchObject({ row: { source: 'anuncio_instagram', ad_id: '1202540', source_url: POST } })
  })

  it('keeps a new origin of a known contact as a later touch', async () => {
    const { db, inserts } = fakeDb([{ source: 'whatsapp', detail: null, ad_id: null, created_at: '2026-01-01T00:00:00Z' }])
    await recordLeadSource(db, { ...args, isFirstInbound: false })
    expect(inserts[0]).toMatchObject({ row: { source: 'web', is_first_touch: false } })
  })
})

describe('report helpers', () => {
  const kinds = stageKinds(
    { pipelineId: 'p', stageNewId: 'n', stageInterestedId: 'i', stageVerifyId: 'v', stageLostId: 'l', stageWonId: null },
    'w',
  )
  it('takes the furthest stage a deal went through, ignoring lost', () => {
    expect(furthest(['n', 'i', 'v', 'l'], kinds)).toBe('verificar')
    expect(furthest(['n', 'w'], kinds)).toBe('venta')
    expect(furthest(['l', 'other'], kinds)).toBeNull()
  })
})
