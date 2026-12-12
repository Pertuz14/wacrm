// ============================================================
// Rumbo a la U — local change (see RUMBO.md, cambio 30). Not part of upstream.
//
// How many NEW contacts arrived, per day (Venezuela time), per source and
// per piece — for the platform's reports («El día», «La semana», «El mes»).
// Only counts: no ids, names, phones, messages or details ever leave here.
//
// «New contact» = the contact's first arrival ever (lead_sources with
// is_first_touch, not backfilled). A known contact that comes back through
// an ad is not new and is not counted. `total` and `anuncios` leave out the
// schools ('colegio', which still shows in por_fuente).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'
import { LEAD_SOURCE_LABELS, type LeadSource } from '@/lib/leads/source'
import { AD_PIECE_RE } from '@/lib/meta/visit-data'

export const MAX_DAYS = 120
/** Venezuela has no daylight saving: always UTC−4. */
const OFFSET_MS = 4 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const PAGE = 1000
const MAX_PAGES = 50

export interface InterestedRange {
  desde: string
  hasta: string
  /** UTC instant of 00:00 in Caracas of `desde`. */
  from: Date
  /** UTC instant of 00:00 in Caracas of the day after `hasta` (exclusive). */
  to: Date
}

/** A real calendar date «AAAA-MM-DD» → its UTC midnight in ms, or null. */
function dayMs(raw: string | null): number | null {
  const m = typeof raw === 'string' ? raw.match(DATE_RE) : null
  if (!m) return null
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(ms).toISOString().slice(0, 10) === raw ? ms : null
}

/** `?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` (both included, at most MAX_DAYS days) → the range, or an error text. */
export function parseInterestedRange(desde: string | null, hasta: string | null): InterestedRange | { error: string } {
  const a = dayMs(desde)
  const b = dayMs(hasta)
  if (a === null || b === null) return { error: "'desde' and 'hasta' must be dates AAAA-MM-DD" }
  if (b < a) return { error: "'hasta' must not be before 'desde'" }
  if ((b - a) / DAY_MS + 1 > MAX_DAYS) return { error: `the range must be at most ${MAX_DAYS} days` }
  return { desde: desde as string, hasta: hasta as string, from: new Date(a + OFFSET_MS), to: new Date(b + DAY_MS + OFFSET_MS) }
}

type Counts = Record<string, number>

export interface InterestedDay {
  fecha: string
  total: number
  anuncios: number
  por_fuente: Counts
  por_pieza: Counts
}

export interface InterestedReport {
  desde: string
  hasta: string
  zona_horaria: 'America/Caracas'
  total: number
  anuncios: number
  por_fuente: Counts
  por_pieza: Counts
  /** Label of every source that appears (same texts as the CRM tags). */
  fuentes: Record<string, string>
  dias: InterestedDay[]
  /** True only if the period had more rows than this route reads (it never happened; then ask a shorter range). */
  incompleto: boolean
}

interface Row {
  source: string
  ad_piece: string | null
  created_at: string
}

const add = (c: Counts, k: string) => { c[k] = (c[k] ?? 0) + 1 }
const known = (s: string): LeadSource => (Object.prototype.hasOwnProperty.call(LEAD_SOURCE_LABELS, s) ? s : 'otro') as LeadSource
/** «2026-12-12T03:30:00Z» → «2026-12-11» (Caracas). */
const caracasDay = (iso: string) => new Date(Date.parse(iso) - OFFSET_MS).toISOString().slice(0, 10)

/** Pure counting over the rows (exported for tests). */
export function countRows(range: InterestedRange, rows: Row[], incompleto = false): InterestedReport {
  const days = new Map<string, InterestedDay>()
  for (let t = range.from.getTime() - OFFSET_MS; t < range.to.getTime() - OFFSET_MS; t += DAY_MS) {
    const fecha = new Date(t).toISOString().slice(0, 10)
    days.set(fecha, { fecha, total: 0, anuncios: 0, por_fuente: {}, por_pieza: {} })
  }
  const report: InterestedReport = {
    desde: range.desde,
    hasta: range.hasta,
    zona_horaria: 'America/Caracas',
    total: 0,
    anuncios: 0,
    por_fuente: {},
    por_pieza: {},
    fuentes: {},
    dias: [],
    incompleto,
  }
  for (const r of rows) {
    const day = days.get(caracasDay(r.created_at))
    if (!day) continue
    const source = known(String(r.source ?? ''))
    const ad = source.startsWith('anuncio_')
    const piece = typeof r.ad_piece === 'string' && AD_PIECE_RE.test(r.ad_piece) ? r.ad_piece : null
    for (const c of [report, day]) {
      add(c.por_fuente, source)
      // A school asking for the diagnostic (rumbouni.com/colegios) is not a student: in por_fuente, not in the total
      if (source === 'colegio') continue
      c.total++
      if (ad) c.anuncios++
      if (piece) add(c.por_pieza, piece)
    }
    report.fuentes[source] = LEAD_SOURCE_LABELS[source]
  }
  report.dias = [...days.values()]
  return report
}

/** New contacts of THIS account in the range, counted. Throws on a database error (the route answers 500). */
export async function countInterested(db: SupabaseClient, accountId: string, range: InterestedRange): Promise<InterestedReport> {
  const rows: Row[] = []
  let incompleto = false
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) { incompleto = true; break }
    const { data, error } = await db
      .from('lead_sources')
      .select('source, ad_piece, created_at')
      .eq('account_id', accountId)
      .eq('is_first_touch', true)
      .eq('backfilled', false)
      .gte('created_at', range.from.toISOString())
      .lt('created_at', range.to.toISOString())
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) throw new Error(`lead_sources: ${error.message}`)
    const got = (data ?? []) as Row[]
    rows.push(...got)
    if (got.length < PAGE) break
  }
  return countRows(range, rows, incompleto)
}
