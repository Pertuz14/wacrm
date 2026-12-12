// ============================================================
// Rumbo a la U — local change (see RUMBO.md, cambio 30). Not part of upstream.
//
// The piece (and network) of a post's short link (rumbouni.com/r/<code>).
// A link that goes straight to WhatsApp writes the code + 1 letter of the
// network as an invisible mark (start «3 1», invisible-mark.ts) before
// «(vi una publicación)»; the web does the same before «(vi la web por una
// publicación)». The CRM asks the platform what it is, server to server:
//
//   POST {RUMBO_PLATFORM_URL}/api/crm/enlace-corto
//   Authorization: Bearer RUMBO_CHECKOUT_SECRET   (= the platform's CHECKOUT_SECRETO)
//   body { codigo: "k7p2ma" }  →  { pieza: "reel-1612-analogias", red: "instagram" }
//
// Same pattern, secret and short wait (2 s) as the ad piece of a web visit
// (src/lib/meta/visit-data.ts). Bookkeeping only: if the platform does not
// answer, the arrival stays «publicacion» without a piece.
// ============================================================

import { platformUrl } from '@/lib/ai/payment-alerts'
import { AD_PIECE_RE } from '@/lib/meta/visit-data'
import { MARK_ALPHABET } from '@/lib/leads/invisible-mark'

const CODE_RE = new RegExp(`^[${MARK_ALPHABET}]{4,12}$`)

/** Networks the platform recognises when the link is opened («sin-red» = no sign of one). */
export const POST_NETWORKS = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  'sin-red': 'redes, sin red',
} as const

export type PostNetwork = keyof typeof POST_NETWORKS

export interface PostPiece {
  piece: string | null
  network: PostNetwork | null
}

const isNetwork = (x: unknown): x is PostNetwork =>
  typeof x === 'string' && Object.prototype.hasOwnProperty.call(POST_NETWORKS, x)

/** Piece and network of a post's short-link code, or null. Never throws; waits 2 s at most. */
export async function fetchPublicationPiece(code: string, fetcher: typeof fetch = fetch): Promise<PostPiece | null> {
  const key = process.env.RUMBO_CHECKOUT_SECRET?.trim()
  if (!key || key.length < 32 || !CODE_RE.test(code)) return null
  try {
    const res = await fetcher(`${platformUrl()}/api/crm/enlace-corto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ codigo: code }),
      signal: AbortSignal.timeout(2000),
    })
    if (!res.ok) return null
    const d = (await res.json().catch(() => null)) as Record<string, unknown> | null
    const piece = typeof d?.pieza === 'string' && AD_PIECE_RE.test(d.pieza) ? d.pieza : null
    const network = isNetwork(d?.red) ? d.red : null
    return piece || network ? { piece, network } : null
  } catch {
    return null
  }
}
