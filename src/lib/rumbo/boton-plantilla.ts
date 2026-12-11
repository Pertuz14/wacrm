// ============================================================
// Rumbo a la U — local change (see RUMBO.md, cambio 27). Not part of upstream.
//
// A quick-reply button of a Rumbo template (for example «Ya me inscribí»
// in the inscription reminder) arrives as a `button` message whose payload
// the platform chose when it sent the template: `rumbo_<action>:<program>`.
// The AI never answers taps (the webhook skips them), so the tap is
// forwarded to the platform (`POST {platform}/api/crm/boton`), which does
// what the same button does inside the platform and sends the reply.
// Only payloads that start with `rumbo_` leave the CRM; anything else
// (Flows, other templates) is untouched. Best-effort: never throws.
// ============================================================

import { platformUrl } from '@/lib/ai/payment-alerts'

const PAYLOAD_RE = /^rumbo_[a-z_]{3,30}:[a-z]{3,20}$/

/** Is this tap one the platform owns? */
export const isRumboButton = (payload: string | null | undefined): boolean => PAYLOAD_RE.test(String(payload ?? ''))

export async function forwardRumboButton(phone: string | null | undefined, payload: string | null | undefined): Promise<boolean> {
  if (!isRumboButton(payload)) return false
  const key = process.env.RUMBO_CHECKOUT_SECRET?.trim()
  const digits = String(phone ?? '').replace(/\D/g, '')
  if (!key || digits.length < 8) return false
  try {
    const res = await fetch(`${platformUrl()}/api/crm/boton`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ telefono: `+${digits}`, payload }),
      signal: AbortSignal.timeout(10_000),
    })
    return res.ok
  } catch (err) {
    console.warn('[rumbo] template button failed:', err)
    return false
  }
}
