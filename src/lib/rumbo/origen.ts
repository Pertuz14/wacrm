// ============================================================
// Rumbo a la U — local change (see RUMBO.md, cambio 29). Not part of upstream.
//
// Where a buyer came from, for the sales that come in through the PAYMENT
// LINK (rumbouni.com/pagar): until now the platform marked them all
// «WhatsApp directo» even when this CRM knew the person came from an ad or
// the web.
//   - checkout-link.ts sends `origin` with the link request.
//   - POST /api/v1/rumbo/origin { phone } is the fallback the platform asks
//     when a link has no origin (links created before this change).
// Same rule as the bot's registrations (saleOrigin). Never the phone or
// the name.
//
// Cambio 30 (12-dic-2026): the origin also carries the ad and the piece, so
// the platform can tell the cost per active student of each campaign
// (it maps ad_id → campaign with its own Meta spend table):
//   ad_id    — Meta's ad id of that arrival (digits), or null;
//   ad_title — the ad's headline Meta sent with it (only with ad_id), or null;
//   ad_piece — utm_content of the ad that led to the web, or the piece of a
//              post's short link (lead_sources.ad_piece), or null.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'
import { pickSaleRow, saleOrigin, type LeadSourceRow, type SaleOrigin } from '@/lib/leads/sale-origin'
import { LEAD_SOURCE_LABELS, type LeadSource } from '@/lib/leads/source'
import { AD_PIECE_RE } from '@/lib/meta/visit-data'
import { findExistingContact } from '@/lib/contacts/dedupe'

export interface PlatformOrigin {
  source: string
  label: string
  detail: string | null
  /** Cambio 30. */
  ad_id: string | null
  ad_title: string | null
  ad_piece: string | null
}

const MAX = 120
const PHONE_RE = /^\d{8,15}$/
const AD_ID_RE = /^\d{1,30}$/

/** Trimmed text without control characters, or '' . */
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX) : '')

/** The part of a sale origin the platform gets: source, label, detail and the ad (cambio 30), trimmed. */
export function originForPlatform(o: SaleOrigin | null | undefined, piece: string | null = null): PlatformOrigin | null {
  if (!o || typeof o.source !== 'string' || !o.source) return null
  const adId = typeof o.adId === 'string' && AD_ID_RE.test(o.adId.trim()) ? o.adId.trim() : null
  return {
    source: o.source.slice(0, 40),
    label: text(o.label),
    detail: text(o.detail) || null,
    ad_id: adId,
    ad_title: adId ? text(o.detail) || null : null,
    ad_piece: typeof piece === 'string' && AD_PIECE_RE.test(piece) ? piece : null,
  }
}

type Row = LeadSourceRow & { ad_piece: string | null }

/** The contact's origin for the platform; null when there is none or anything fails (never breaks the caller). */
export async function contactOrigin(
  db: SupabaseClient,
  accountId: string,
  contactId: string | null | undefined,
): Promise<PlatformOrigin | null> {
  if (!contactId) return null
  try {
    const { data, error } = await db
      .from('lead_sources')
      .select('source, detail, ad_id, ad_piece, created_at')
      .eq('account_id', accountId)
      .eq('contact_id', contactId)
      .order('created_at', { ascending: false })
      .limit(50)
    // Without migration 078 (no ad_piece) the origin still goes, without the piece
    if (error) return originForPlatform(await saleOrigin(db, accountId, contactId))
    const row = pickSaleRow((data ?? []) as Row[])
    if (!row) return null
    const source = (Object.prototype.hasOwnProperty.call(LEAD_SOURCE_LABELS, row.source) ? row.source : 'otro') as LeadSource
    return originForPlatform(
      { source, label: LEAD_SOURCE_LABELS[source], detail: row.detail ?? null, adId: row.ad_id ?? null },
      row.ad_piece ?? null,
    )
  } catch {
    return null
  }
}

/** «584121234567» → itself; anything that is not 8–15 digits → null. */
export function parseOriginPhone(raw: unknown): string | null {
  const phone = typeof raw === 'string' ? raw.trim() : ''
  return PHONE_RE.test(phone) ? phone : null
}

/** The origin of THIS account's contact with that phone (same fuzzy match as the rest of the CRM), or null. */
export async function originByPhone(db: SupabaseClient, accountId: string, phone: string): Promise<PlatformOrigin | null> {
  const contact = await findExistingContact(db, accountId, phone)
  if (!contact) return null
  return contactOrigin(db, accountId, contact.id)
}
