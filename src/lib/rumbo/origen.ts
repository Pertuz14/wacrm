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
// Same rule as the bot's registrations (saleOrigin). Only { source, label,
// detail } travel: never the phone, the name or the ad id.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'
import { saleOrigin, type SaleOrigin } from '@/lib/leads/sale-origin'
import { findExistingContact } from '@/lib/contacts/dedupe'

export interface PlatformOrigin {
  source: string
  label: string
  detail: string | null
}

const MAX = 120
const PHONE_RE = /^\d{8,15}$/

/** The part of a sale origin the platform gets: source, label and detail, trimmed. */
export function originForPlatform(o: SaleOrigin | null | undefined): PlatformOrigin | null {
  if (!o || typeof o.source !== 'string' || !o.source) return null
  const detail = typeof o.detail === 'string' ? o.detail.trim().slice(0, MAX) : ''
  return {
    source: o.source.slice(0, 40),
    label: String(o.label ?? '').trim().slice(0, MAX),
    detail: detail || null,
  }
}

/** The contact's origin for the platform; null when there is none or anything fails (never breaks the caller). */
export async function contactOrigin(
  db: SupabaseClient,
  accountId: string,
  contactId: string | null | undefined,
): Promise<PlatformOrigin | null> {
  try {
    return originForPlatform(await saleOrigin(db, accountId, contactId))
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
