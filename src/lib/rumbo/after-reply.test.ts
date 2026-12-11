// Rumbo a la U — local change (see RUMBO.md).
import { describe, expect, it } from 'vitest'
import { asksNoContact } from './after-reply'
import { parseBotOutput } from '@/lib/ai/bot-output'

describe('«No contactar»', () => {
  it('detects the control line and never shows it to the customer', () => {
    const raw = 'Entendemos perfectamente 😊 Le deseamos mucho éxito.\n[[NO_CONTACTAR]]'
    expect(asksNoContact(raw)).toBe(true)
    expect(asksNoContact('[[ no_contactar ]]')).toBe(true)
    expect(asksNoContact('Le escribimos luego')).toBe(false)
    expect(parseBotOutput(raw).messages.join('\n')).not.toContain('NO_CONTACTAR')
  })
})

describe('«Ya me inscribí» escrito en el chat (cambio 27)', () => {
  it('reads the program and never shows the line to the customer', async () => {
    const { inscritoDe } = await import('./after-reply')
    const raw = '¡Excelente! Ya lo anotamos: no le recordamos más la inscripción.\n[[INSCRITO|programa=simadi]]'
    expect(inscritoDe(raw)).toBe('simadi')
    expect(inscritoDe('[[ inscrito | programa = UCAB ]]')).toBe('ucab')
    expect(inscritoDe('[[INSCRITO|programa=otro]]')).toBe(null)
    expect(inscritoDe('Ya me inscribí')).toBe(null)
    expect(parseBotOutput(raw).messages.join('\n')).not.toContain('INSCRITO')
  })
})
