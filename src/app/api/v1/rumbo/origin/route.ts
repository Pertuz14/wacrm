// ============================================================
// Rumbo a la U — local change (see RUMBO.md, cambio 29). Not part of upstream.
//
// POST /api/v1/rumbo/origin — where a contact came from (scope: sales:write,
// the key the platform already uses for /sales and /payment-alerts).
//
//   body { phone: "584121234567" }   (digits only, 8–15)
//   → { data: { origin: { source, label, detail } } } or { data: { origin: null } }
//
// The platform asks it once, when a payment-link sale is confirmed and the
// link was created without an origin. POST (not GET ?phone=…) so the phone
// never ends up in URLs or access logs. Always filtered by the key's account;
// it only answers source / label / detail (never the contact's data).
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context'
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond'
import { originByPhone, parseOriginPhone } from '@/lib/rumbo/origen'

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'sales:write')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const phone = parseOriginPhone(body && typeof body === 'object' ? body.phone : null)
    if (!phone) return fail('bad_request', "'phone' must be 8 to 15 digits", 400)
    return ok({ origin: await originByPhone(ctx.supabase, ctx.accountId, phone) })
  } catch (err) {
    return toApiErrorResponse(err)
  }
}
