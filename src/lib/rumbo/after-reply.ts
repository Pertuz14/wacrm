// ============================================================
// Rumbo a la U — local change (see RUMBO.md). Not part of upstream.
//
// What runs after the bot's reply was sent:
//   - `[[ENVIAR:clave]]` → the platform sends the clip / fixed voice note.
//   - `[[NO_CONTACTAR]]` → the customer said they don't want to go on
//     (or asked not to be written to): the contact gets the tag
//     «No contactar». The platform never sends an automatic message
//     (rescue, diagnosis) to a contact with that tag. The owner can also
//     add or remove it by hand.
// Best-effort: never throws.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveAuditUserId } from '@/lib/api/v1/contacts'
import { addContactTagIfAbsent } from '@/lib/contacts/tag-write'
import { sendRequestedMedia } from './checkout-link'
import { platformUrl } from '@/lib/ai/payment-alerts'

export const NO_CONTACT_TAG = 'No contactar'
const NO_CONTACT_RE = /\[\[\s*NO_CONTACTAR\s*\]\]/i

interface Target {
  accountId: string
  conversationId: string
  contactId: string
}

export const asksNoContact = (raw: string): boolean => NO_CONTACT_RE.test(raw ?? '')

// Rumbo (RUMBO.md, cambio 27): «Ya me inscribí» written in the chat → `[[INSCRITO|programa=simadi]]`; the platform
// marks it like its own button (the bot already wrote the confirmation). And «No contactar» also stops the platform's
// WhatsApp date reminders for this phone.
const INSCRITO_RE = /\[\[\s*INSCRITO\s*\|\s*programa\s*=\s*(simadi|ucab)\s*\]\]/i
export const inscritoDe = (raw: string): 'simadi' | 'ucab' | null => ((raw ?? '').match(INSCRITO_RE)?.[1]?.toLowerCase() as 'simadi' | 'ucab' | undefined) ?? null

async function phoneOf(db: SupabaseClient, target: Target): Promise<string | null> {
  const { data } = await db.from('contacts').select('phone').eq('id', target.contactId).eq('account_id', target.accountId).maybeSingle()
  const digits = String((data as { phone: string | null } | null)?.phone ?? '').replace(/\D/g, '')
  return digits.length >= 8 ? `+${digits}` : null
}

export async function tellPlatform(path: '/api/crm/inscrito' | '/api/crm/whatsapp-baja', body: Record<string, string>): Promise<boolean> {
  const key = process.env.RUMBO_CHECKOUT_SECRET?.trim()
  if (!key) return false
  try {
    const res = await fetch(`${platformUrl()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    })
    return res.ok
  } catch (err) {
    console.warn(`[rumbo] ${path} failed:`, err)
    return false
  }
}

/** Find (or create) the account's «No contactar» tag and put it on the contact. */
export async function tagNoContact(db: SupabaseClient, target: Target): Promise<boolean> {
  try {
    const { data: found } = await db
      .from('tags')
      .select('id')
      .eq('account_id', target.accountId)
      .ilike('name', NO_CONTACT_TAG)
      .limit(1)
    let tagId = (found as { id: string }[] | null)?.[0]?.id ?? null
    if (!tagId) {
      const userId = await resolveAuditUserId(db, target.accountId)
      const { data: created, error } = await db
        .from('tags')
        .insert({ account_id: target.accountId, user_id: userId, name: NO_CONTACT_TAG, color: '#64748b' })
        .select('id')
        .single()
      if (error || !created) return false
      tagId = (created as { id: string }).id
    }
    await addContactTagIfAbsent(db, { accountId: target.accountId, contactId: target.contactId, tagId })
    return true
  } catch (err) {
    console.warn('[rumbo] no-contact tag failed:', err)
    return false
  }
}

export async function rumboAfterReply(db: SupabaseClient, target: Target, raw: string, channel: string | null): Promise<void> {
  const inscrito = inscritoDe(raw)
  if (asksNoContact(raw) || inscrito) {
    const phone = channel === 'instagram' ? null : await phoneOf(db, target).catch(() => null)
    if (asksNoContact(raw)) {
      await tagNoContact(db, target)
      if (phone) await tellPlatform('/api/crm/whatsapp-baja', { telefono: phone })
    }
    if (inscrito && phone) await tellPlatform('/api/crm/inscrito', { telefono: phone, programa: inscrito })
  }
  await sendRequestedMedia(db, target, raw, channel)
}
