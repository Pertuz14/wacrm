// Rumbo a la U — local change (see RUMBO.md).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ensureLinkSlot, fillLink, LINK_BLOCK, LINK_BLOCK_CUOTA, LINK_FALLBACK, parsePedido, parseSegundoPago, requestedMedia, withCheckoutLink } from './checkout-link'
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
})
