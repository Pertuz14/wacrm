// Rumbo a la U — local change (see RUMBO.md).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AMOUNT_FALLBACK, TEXTO_CUOTA_EN_VEZ_DE_COMPRA, ensureLinkSlot, fillAmount, fillLink, LINK_BLOCK, LINK_BLOCK_CUOTA, LINK_FALLBACK, needsAmount, parseBs, parsePedido, parseSegundoPago, requestedMedia, withCheckoutLink } from './checkout-link'
import { parseBotOutput } from '@/lib/ai/bot-output'
import { encodeMark } from '@/lib/leads/invisible-mark'

vi.mock('@/lib/notifications/telegram', () => ({
  isTelegramConfigured: () => false,
  sendTelegramText: vi.fn(),
}))

const RAW = [
  '🧾 *Resumen de su compra*',
  '[[NUEVO_MENSAJE]]',
  'Aquí tiene su enlace de pago privado: {{ENLACE_PAGO}}',
  'Vale hasta el {{ENLACE_PAGO_VENCE}}.',
  '[[PEDIDO|programa=SIMADI|producto=Paquete completo|plan=2 partes|area=Ciencias de la Salud]]',
  '[[ENVIAR:corto_simadi]]',
  '[[ETIQUETA:datos_pago_enviados]]',
].join('\n')

describe('Rumbo checkout link', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.RUMBO_CHECKOUT_SECRET
  })

  it('the control lines never reach the customer', () => {
    const { messages } = parseBotOutput(RAW)
    expect(messages.join('\n')).not.toMatch(/\[\[|PEDIDO|ENVIAR/)
    expect(messages.join('\n')).toContain('{{ENLACE_PAGO}}')
  })

  it('reads the order and the requested media', () => {
    expect(parsePedido(RAW)).toEqual({ programa: 'SIMADI', producto: 'Paquete completo', plan: '2 partes', area: 'Ciencias de la Salud' })
    expect(parsePedido('sin pedido')).toBeNull()
    expect(requestedMedia(RAW)).toEqual(['corto_simadi'])
    expect(requestedMedia('[[ENVIAR:a_b_c]] [[ENVIAR:a_b_c]] [[ENVIAR:x_y_z]] [[ENVIAR:q_q_q]]')).toEqual(['a_b_c', 'x_y_z'])
  })

  it('fills the link, or replaces its line with a polite fallback', () => {
    const parts = parseBotOutput(RAW).messages
    const filled = fillLink(parts, { url: 'https://rumbouni.com/pagar/abc', validUntil: 'viernes 20 de noviembre' })
    expect(filled[1]).toContain('https://rumbouni.com/pagar/abc')
    expect(filled[1]).toContain('viernes 20 de noviembre')
    const fallback = fillLink(parts, null)
    expect(fallback[1]).toContain(LINK_FALLBACK)
    expect(fallback.join('\n')).not.toContain('{{')
  })

  it('without the shared secret it never calls the platform and falls back', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: '584121234567', name: 'Ana' } }) }) }) }) }) }
    const out = await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, RAW, parseBotOutput(RAW).messages, 'whatsapp')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(out.join('\n')).toContain(LINK_FALLBACK)
  })

  it('safety net: an order without the link placeholder still gets the link, in a message of its own', async () => {
    const soloAnuncio = 'Perfecto 🙌 Le preparo su enlace de pago privado.\n[[PEDIDO|programa=simadi|producto=Paquete completo|plan=contado|area=Salud y Agro y Mar]]'
    const parts = parseBotOutput(soloAnuncio).messages
    expect(ensureLinkSlot(soloAnuncio, parts)).toEqual([...parts, LINK_BLOCK])
    expect(ensureLinkSlot('Hola, ¿en qué le ayudo?', ['Hola, ¿en qué le ayudo?'])).toEqual(['Hola, ¿en qué le ayudo?'])
    expect(ensureLinkSlot(RAW, parseBotOutput(RAW).messages)).toEqual(parseBotOutput(RAW).messages)

    process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ url: 'https://rumbouni.com/pagar/TOKEN', vence_texto: 'martes 24 de noviembre' }), { status: 201 })))
    const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: null, name: 'Lourdes' } }) }) }) }) }) }
    const out = await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, soloAnuncio, parts, 'instagram')
    expect(out).toHaveLength(2)
    expect(out[1]).toContain('https://rumbouni.com/pagar/TOKEN')
    expect(out[1]).toContain('martes 24 de noviembre')
  })

  it('with the secret it sends the order (not an amount) and uses the returned link', async () => {
    process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ url: 'https://rumbouni.com/pagar/TOKEN', vence_texto: 'viernes 20 de noviembre' }), { status: 201 }))
    vi.stubGlobal('fetch', fetchSpy)
    const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: '584121234567', name: 'Ana' } }) }) }) }) }) }
    const out = await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, RAW, parseBotOutput(RAW).messages, 'whatsapp')
    expect(out[1]).toContain('https://rumbouni.com/pagar/TOKEN')
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toMatch(/\/api\/crm\/checkout$/)
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${'x'.repeat(40)}`)
    const sent = JSON.parse(String(init.body))
    expect(sent).toMatchObject({ programa: 'SIMADI', plan: '2 partes', phone: '+584121234567', channel: 'whatsapp' })
    expect(sent).not.toHaveProperty('monto')
  })

  it('sends the allied-school code read from the first customer message (plan A, 23-nov)', async () => {
    process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ url: 'https://rumbouni.com/pagar/TOKEN', vence_texto: 'viernes 27 de noviembre' }), { status: 201 }))
    vi.stubGlobal('fetch', fetchSpy)
    const first = `Hola, quiero información (vi la web)${encodeMark('k7m2qx4', 'school')}`
    const contact = { maybeSingle: async () => ({ data: { phone: '584121234567', name: 'Ana' } }) }
    const messages = { order: () => ({ limit: async () => ({ data: [{ content_text: first }], error: null }) }) }
    const db = {
      from: (table: string) => ({ select: () => ({ eq: () => ({ eq: () => (table === 'messages' ? messages : contact) }) }) }),
    }
    await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, RAW, parseBotOutput(RAW).messages, 'whatsapp')
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toMatchObject({ programa: 'SIMADI', colegio: 'k7m2qx4' })
  })

  it("2nd installment (cambio 25): asks the platform for THIS customer's installment link, never an order", async () => {
    const raw = [
      'Aquí tiene el enlace de su segunda cuota 👇',
      '{{ENLACE_PAGO}}',
      'Vale hasta el {{ENLACE_PAGO_VENCE}}.',
      '[[SEGUNDO_PAGO|correo=Ana@Gmail.com|programa=propedeutico]]',
    ].join('\n')
    expect(parseSegundoPago(raw)).toEqual({ correo: 'Ana@Gmail.com', programa: 'propedeutico' })
    expect(parseSegundoPago('[[SEGUNDO_PAGO]]')).toEqual({})
    expect(parseSegundoPago('nada')).toBeNull()
    const { messages } = parseBotOutput(raw)
    expect(messages.join('\n')).not.toMatch(/\[\[|SEGUNDO_PAGO/)

    process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ url: 'https://rumbouni.com/pagar/CUOTA', vence_texto: 'viernes 11 de diciembre' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: '584145550001', name: 'Luisa' } }) }) }) }) }) }
    const out = await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, raw, messages, 'whatsapp')
    expect(out.join('\n')).toContain('https://rumbouni.com/pagar/CUOTA')
    expect(out.join('\n')).toContain('viernes 11 de diciembre')
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toMatch(/\/api\/crm\/cuota$/)
    expect(JSON.parse(String(init.body))).toMatchObject({ phone: '+584145550001', correo: 'Ana@Gmail.com', programa: 'propedeutico', channel: 'whatsapp' })
  })

  it('2nd installment: safety net without the placeholder; the platform text replaces the reply when it gives no link', async () => {
    const soloLinea = ['Con gusto 🙌', '[[SEGUNDO_PAGO|correo=otra@gmail.com]]'].join('\n')
    const parts = parseBotOutput(soloLinea).messages
    expect(ensureLinkSlot(soloLinea, parts)).toEqual([...parts, LINK_BLOCK_CUOTA])

    process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
    const texto = 'El enlace de su segunda cuota está en su cuenta 😊'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ texto, motivo: 'en_su_cuenta' }), { status: 200 })))
    const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: '584249999999', name: 'Otro' } }) }) }) }) }) }
    const out = await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, soloLinea, parts, 'whatsapp')
    expect(out).toEqual([texto])

    // The platform does not answer: the polite fallback, never a placeholder
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('timeout') }))
    const caida = await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, soloLinea, parts, 'whatsapp')
    expect(caida.join('\n')).toContain(LINK_FALLBACK)
    expect(caida.join('\n')).not.toContain('{{')
  })

  // RUMBO.md, cambio 32 (15-dic-2026): a new-purchase request from a chat that owes its 2nd installment
  it('a new-purchase request answered with the installment link (segundo_pago) gets the installment text, not the purchase summary', async () => {
    process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ url: 'https://rumbouni.com/pagar/CUOTA', vence_texto: 'viernes 18 de diciembre', segundo_pago: true, monto_bs_texto: 'Bs 3.500,00' }), { status: 201 }))
    vi.stubGlobal('fetch', fetchSpy)
    const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: '584145550001', name: 'Cecilia' } }) }) }) }) }) }
    const out = await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, RAW, parseBotOutput(RAW).messages, 'whatsapp')
    expect(out).toHaveLength(1)
    expect(out[0]).toContain('https://rumbouni.com/pagar/CUOTA')
    expect(out[0]).toContain('viernes 18 de diciembre')
    expect(out[0]).toContain('segunda cuota')
    expect(out[0]).not.toMatch(/Resumen de su compra|\{\{|\[\[/)
    expect(TEXTO_CUOTA_EN_VEZ_DE_COMPRA).toContain('otro estudiante')
    // `nueva=si` (the customer said it is another student's purchase) travels to the platform with the order
    const conNueva = RAW.replace('|area=', '|nueva=si|area=')
    await withCheckoutLink(db as never, { accountId: 'a', conversationId: 'c', contactId: 'k' }, conNueva, parseBotOutput(conNueva).messages, 'whatsapp')
    const [, init] = fetchSpy.mock.calls[1] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toMatchObject({ nueva: 'si' })
  })

  // RUMBO.md, cambio 29: the link carries where the contact came from, so the sale is not «WhatsApp directo»
  describe('origin of the contact with the link', () => {
    const target = { accountId: 'a', conversationId: 'c', contactId: 'k' }
    const contact = { maybeSingle: async () => ({ data: { phone: '584121234567', name: 'Ana' } }) }
    const noMessages = { order: () => ({ limit: async () => ({ data: [], error: null }) }) }
    const dbWith = (sources: () => Promise<{ data: unknown[] | null; error: unknown }>) => ({
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            eq: () => (table === 'lead_sources' ? { order: () => ({ limit: sources }) } : table === 'messages' ? noMessages : contact),
          }),
        }),
      }),
    })

    // Cambio 30: plus the ad id, its headline and the piece (never the phone or the name inside the origin)
    it('sends the latest real origin with its ad and piece (no phone or name inside it)', async () => {
      process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
      const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ url: 'https://rumbouni.com/pagar/TOKEN', vence_texto: 'viernes 20 de noviembre' }), { status: 201 }))
      vi.stubGlobal('fetch', fetchSpy)
      const db = dbWith(async () => ({
        data: [
          { source: 'whatsapp', detail: null, ad_id: null, created_at: '2026-12-09T10:00:00Z' },
          { source: 'anuncio_meta', detail: 'Vas al Propedéutico', ad_id: '120000111', ad_piece: 'prope-reel', created_at: '2026-12-03T10:00:00Z' },
        ],
        error: null,
      }))
      await withCheckoutLink(db as never, target, RAW, parseBotOutput(RAW).messages, 'whatsapp')
      const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
      const sent = JSON.parse(String(init.body))
      expect(sent.origin).toEqual({
        source: 'anuncio_meta', label: 'Anuncio de Meta', detail: 'Vas al Propedéutico',
        ad_id: '120000111', ad_title: 'Vas al Propedéutico', ad_piece: 'prope-reel',
      })
      expect(JSON.stringify(sent.origin)).not.toMatch(/584121234567|Ana/)
      expect(sent).toMatchObject({ programa: 'SIMADI', phone: '+584121234567' })
    })

    it('if the origin lookup fails, the link still goes, without origin', async () => {
      process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
      const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ url: 'https://rumbouni.com/pagar/TOKEN', vence_texto: 'viernes 20 de noviembre' }), { status: 201 }))
      vi.stubGlobal('fetch', fetchSpy)
      for (const sources of [async () => { throw new Error('db down') }, async () => ({ data: null, error: { message: 'x' } }), async () => ({ data: [], error: null })]) {
        fetchSpy.mockClear()
        const out = await withCheckoutLink(dbWith(sources) as never, target, RAW, parseBotOutput(RAW).messages, 'whatsapp')
        expect(out[1]).toContain('https://rumbouni.com/pagar/TOKEN')
        const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
        expect(JSON.parse(String(init.body))).not.toHaveProperty('origin')
      }
    })
  })

  // RUMBO.md, cambio 28: the exact amount of the active link, with its own cents
  describe('exact amount of the active link', () => {
    const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: '584121234567', name: 'Ana' } }) }) }) }) }) }
    const target = { accountId: 'a', conversationId: 'c', contactId: 'k' }

    it('fills {{MONTO_ENLACE}} and swaps a nearby figure for the exact one; other figures stay', () => {
      expect(parseBs('25.164,37')).toBe(25164.37)
      const out = fillAmount(['Hoy son {{MONTO_ENLACE}}.', 'A la tasa de hoy: Bs 25.120,00.', 'Las guías solas: Bs 9.300,00.'], 'Bs 25.164,37')
      expect(out).toEqual(['Hoy son Bs 25.164,37.', 'A la tasa de hoy: Bs 25.164,37.', 'Las guías solas: Bs 9.300,00.'])
      expect(fillAmount(['Son {{MONTO_ENLACE}}.'], null)).toEqual([`Son ${AMOUNT_FALLBACK}.`])
      expect(needsAmount(['Hola'])).toBe(false)
      expect(needsAmount(['Son Bs 25.120,00'])).toBe(true)
    })

    it('new link in this turn: the amount comes with it (one call, no extra one)', async () => {
      process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
      const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ url: 'https://rumbouni.com/pagar/TOKEN', vence_texto: 'viernes 20 de noviembre', monto_bs_texto: 'Bs 25.164,37' }), { status: 201 }))
      vi.stubGlobal('fetch', fetchSpy)
      const raw = ['Monto de hoy: {{MONTO_ENLACE}}', RAW].join('\n')
      const out = await withCheckoutLink(db as never, target, raw, parseBotOutput(raw).messages, 'whatsapp')
      expect(out.join('\n')).toContain('Monto de hoy: Bs 25.164,37')
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    })

    it('later turn: asks the platform for the active link amount; without one, the fallback', async () => {
      process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
      const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ programa: 'simadi', monto_usd: 30, monto_bs_texto: 'Bs 7.580,12' }), { status: 200 }))
      vi.stubGlobal('fetch', fetchSpy)
      const out = await withCheckoutLink(db as never, target, 'x', ['Su segunda cuota hoy es de {{MONTO_ENLACE}}.', 'Antes le dije Bs 7.550,00.'], 'whatsapp')
      expect(out).toEqual(['Su segunda cuota hoy es de Bs 7.580,12.', 'Antes le dije Bs 7.580,12.'])
      const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
      expect(url).toMatch(/\/api\/crm\/monto$/)
      expect(JSON.parse(String(init.body))).toMatchObject({ phone: '+584121234567', conversation_id: 'c' })
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ motivo: 'sin_enlace' }), { status: 200 })))
      const sin = await withCheckoutLink(db as never, target, 'x', ['Hoy es de {{MONTO_ENLACE}}.', 'El paquete: Bs 12.000,00.'], 'whatsapp')
      expect(sin).toEqual([`Hoy es de ${AMOUNT_FALLBACK}.`, 'El paquete: Bs 12.000,00.'])
    })

    it('a reply without amounts never calls the platform', async () => {
      process.env.RUMBO_CHECKOUT_SECRET = 'x'.repeat(40)
      const fetchSpy = vi.fn()
      vi.stubGlobal('fetch', fetchSpy)
      expect(await withCheckoutLink(db as never, target, 'Hola', ['Hola, ¿en qué le ayudo?'], 'whatsapp')).toEqual(['Hola, ¿en qué le ayudo?'])
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  })
})
