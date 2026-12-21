// ============================================================
// Rumbo a la U — local change (see RUMBO.md). Not part of upstream.
//
// What the website saw on a visit (fbc, fbp, IP, browser), asked to the
// store's platform by visit code: POST {RUMBO_PLATFORM_URL}/api/crm/meta-visita
// with the shared secret RUMBO_CHECKOUT_SECRET (= the platform's CHECKOUT_SECRETO).
// Added to the website events of the Conversions API so Meta can tie a
// purchase to the ad click. Best-effort: without the secret, or if the
// platform does not answer, the event goes out as before.
// ============================================================

import { platformUrl } from '@/lib/ai/payment-alerts'
import type { VisitData } from './capi'

const VISIT_RE = /^[a-z0-9]{10}$/
/** Ad piece (utm_content of the ad link, e.g. «prope-reel»): same format the platform accepts. */
export const AD_PIECE_RE = /^[a-z0-9-]{2,40}$/

/** The platform's answer for a visit code, or null. Never throws. */
async function askPlatform(visitCode: string, fetcher: typeof fetch, timeoutMs: number): Promise<Record<string, unknown> | null> {
  const key = process.env.RUMBO_CHECKOUT_SECRET?.trim()
  if (!key || key.length < 32 || !VISIT_RE.test(visitCode)) return null
  try {
    const res = await fetcher(`${platformUrl()}/api/crm/meta-visita`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ visita: visitCode }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    return (await res.json().catch(() => null)) as Record<string, unknown> | null
  } catch {
    return null
  }
}

export async function fetchVisitData(visitCode: string, fetcher: typeof fetch = fetch): Promise<VisitData | null> {
  const d = await askPlatform(visitCode, fetcher, 5000)
  const str = (x: unknown, max: number) => (typeof x === 'string' && x.length > 0 && x.length <= max ? x : null)
  const visit: VisitData = { fbc: str(d?.fbc, 600), fbp: str(d?.fbp, 80), ip: str(d?.ip, 64), userAgent: str(d?.agente, 400) }
  return Object.values(visit).some(Boolean) ? visit : null
}

/**
 * The ad piece the visit came from (4-dic-2026), or null. Asked when the first message arrives, so it waits at
 * most 2 s: the origin is bookkeeping and must not hold the reply.
 */
export async function fetchVisitPiece(visitCode: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const piece = (await askPlatform(visitCode, fetcher, 2000))?.pieza
  return typeof piece === 'string' && AD_PIECE_RE.test(piece) ? piece : null
}

/** Rumbo (RUMBO.md, cambio 33): the website visit behind an ad message that lost its invisible mark. */
export interface VisitTouch {
  visit: string
  piece: string | null
  method: 'espacios' | 'saludo' | 'hora'
}

/**
 * Some phones strip zero-width characters, so «(vi la web por un anuncio)» can arrive without the visit code. The
 * platform keeps each WhatsApp tap with its space pattern and greeting (POST /api/crm/meta-toque, same shared secret)
 * and answers only when one tap fits. Waits 2 s at most; never throws.
 */
export async function fetchVisitByTouch(text: string, fetcher: typeof fetch = fetch, at: Date = new Date()): Promise<VisitTouch | null> {
  const key = process.env.RUMBO_CHECKOUT_SECRET?.trim()
  if (!key || key.length < 32 || !text || text.length > 2000) return null
  try {
    const res = await fetcher(`${platformUrl()}/api/crm/meta-toque`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ texto: text, hora: at.toISOString() }),
      signal: AbortSignal.timeout(2000),
    })
    if (!res.ok) return null
    const d = (await res.json().catch(() => null)) as Record<string, unknown> | null
    const visit = typeof d?.visita === 'string' && VISIT_RE.test(d.visita) ? d.visita : null
    const method = d?.metodo === 'espacios' || d?.metodo === 'saludo' || d?.metodo === 'hora' ? d.metodo : null
    if (!visit || !method) return null
    const piece = typeof d?.pieza === 'string' && AD_PIECE_RE.test(d.pieza) ? d.pieza : null
    return { visit, piece, method }
  } catch {
    return null
  }
}
