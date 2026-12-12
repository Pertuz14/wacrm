// ============================================================
// Rumbo a la U — local change (see RUMBO.md, cambio 30). Not part of upstream.
//
// GET /api/v1/rumbo/interesados?desde=AAAA-MM-DD&hasta=AAAA-MM-DD
//   (scope: sales:write, the key the platform already uses for /rumbo/origin)
//
// New contacts per day (Venezuela time), per source and per piece, for the
// platform's reports. Only counts: never ids, names, phones or messages.
// Both dates included, at most 120 days. The key's account only.
//   → { data: { desde, hasta, zona_horaria, total, anuncios, por_fuente,
//               por_pieza, fuentes, dias: [{ fecha, total, anuncios,
//               por_fuente, por_pieza }], incompleto } }
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context'
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond'
import { countInterested, parseInterestedRange } from '@/lib/rumbo/interesados'

export async function GET(request: Request) {
  try {
    // The key first: without it nobody learns anything about the parameters
    const ctx = await requireApiKey(request, 'sales:write')
    const params = new URL(request.url).searchParams
    const range = parseInterestedRange(params.get('desde'), params.get('hasta'))
    if ('error' in range) return fail('bad_request', range.error, 400)
    const res = ok(await countInterested(ctx.supabase, ctx.accountId, range))
    res.headers.set('Cache-Control', 'no-store')
    return res
  } catch (err) {
    return toApiErrorResponse(err)
  }
}
