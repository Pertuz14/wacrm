// Rumbo a la U — local change (see RUMBO.md, cambio 31).
// When a sale is confirmed the contact takes the STUDENT's name (the one typed in the
// payment link), not the WhatsApp profile name or a nickname. Only called from
// POST /api/v1/sales, which the platform fires after confirming the payment.
import type { SupabaseClient } from '@supabase/supabase-js'

/** Clean name for the contact: single spaces, max 120 chars, at least 2 letters; otherwise null. */
export function cleanStudentName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, 120)
  return /\p{L}.*\p{L}/u.test(name) ? name : null
}

/** Renames the contact (of that account) to the student's name. Returns true if it changed. */
export async function renameContactForSale(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
  name: unknown
): Promise<boolean> {
  const clean = cleanStudentName(name)
  if (!clean) return false
  const { data, error } = await db
    .from('contacts')
    .update({ name: clean })
    .eq('account_id', accountId)
    .eq('id', contactId)
    .neq('name', clean)
    .select('id')
  if (error) {
    console.error('[rumbo] could not rename the contact for the sale:', error.message)
    return false
  }
  return (data?.length ?? 0) > 0
}
