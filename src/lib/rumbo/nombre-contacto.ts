// Rumbo a la U — local change (see RUMBO.md, cambio 31).
// The WhatsApp profile name may only fill a blank/placeholder contact name. Once the contact
// has a real name (the student's, set when the sale is confirmed, or one an agent typed) every
// new inbound message used to overwrite it with the profile name or nickname.

/** True when the stored name is empty or just a phone number (the placeholder given on create). */
export function isPlaceholderName(name: unknown): boolean {
  if (typeof name !== 'string') return true
  const t = name.trim()
  return t === '' || /^[+\d\s().-]+$/.test(t)
}
