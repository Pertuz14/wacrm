// Rumbo a la U — local change (see RUMBO.md, cambio 31).
import { describe, expect, it } from 'vitest'
import { isPlaceholderName } from './nombre-contacto'

describe('profile name only fills placeholders (cambio 31)', () => {
  it('blank, missing or phone-like names can be replaced by the profile name', () => {
    for (const n of [null, undefined, '', '   ', '584121234567', '+58 412-123 4567', '(0412) 1234567']) {
      expect(isPlaceholderName(n)).toBe(true)
    }
  })
  it('a real name (student, agent or earlier profile) is kept', () => {
    for (const n of ['Ana Pérez', 'eh', 'Genesis', 'Ana 2']) expect(isPlaceholderName(n)).toBe(false)
  })
})
