import type { SupabaseClient } from '@supabase/supabase-js'
import type { MetaReferral } from '@/lib/whatsapp/unsupported-message'
import { readSchoolRef, schoolRefNote, stripSchoolRef } from './school-ref'
import { readPublicationCode, readVisitCode } from './invisible-mark'
import { fetchVisitByTouch, fetchVisitPiece, type VisitTouch } from '@/lib/meta/visit-data'
// Rumbo (RUMBO.md, cambio 30): the piece and network of a post's short link
import { fetchPublicationPiece, POST_NETWORKS, type PostPiece, type PostNetwork } from '@/lib/rumbo/publicacion'

// ============================================================
// Where a customer came from (migration 055, table lead_sources).
//
// Recorded on the contact's first message ever, and again whenever a
// later message carries an origin of its own:
//   * WhatsApp: Meta's `referral` (Click-to-WhatsApp ad or post), or a
//     marker in the pre-filled text of our links — "(vi la web)",
//     "(vi TikTok)", "(vi Instagram)"… Any "(vi X)" at the end works.
//   * Instagram: an ad's referral, a DM that follows one of our
//     comment-to-DM replies, or a plain DM.
// Without any marker the first message counts as "WhatsApp directo" /
// "Instagram". Everything is best-effort — it must never break a reply.
// ============================================================

export type LeadSource =
  | 'anuncio_instagram'
  | 'anuncio_facebook'
  | 'anuncio_meta'
  | 'publicacion'
  | 'web'
  // Rumbo (RUMBO.md, cambio 30): the free SIMADI mini diagnostic of the web (migration 079 adds its tag label)
  | 'diagnostico'
  | 'colegio'
  | 'tiktok'
  | 'instagram'
  | 'comentario_instagram'
  | 'facebook'
  | 'youtube'
  | 'whatsapp'
  | 'otro'
  | 'sin_dato'

/** Same labels as lead_source_label() in migrations 055, 074 and 079. */
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  anuncio_instagram: 'Anuncio de Instagram',
  anuncio_facebook: 'Anuncio de Facebook',
  anuncio_meta: 'Anuncio de Meta',
  publicacion: 'Publicación de Facebook o Instagram',
  web: 'Página web',
  diagnostico: 'Diagnóstico gratis (web)',
  colegio: 'Colegio (diagnóstico)',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  comentario_instagram: 'Comentario en Instagram',
  facebook: 'Facebook',
  youtube: 'YouTube',
  whatsapp: 'WhatsApp directo',
  otro: 'Otro',
  sin_dato: 'Sin dato',
}

/** `messaging[].referral` (or `message.referral`) of an Instagram ad click. */
export interface IgReferral {
  ref?: string
  ad_id?: string
  source?: string
  type?: string
  ads_context_data?: { ad_title?: string; photo_url?: string; video_url?: string; post_id?: string }
}

export interface ClassifiedSource {
  source: LeadSource
  detail: string | null
  adId: string | null
  sourceUrl: string | null
  clickId: string | null
}

const clean = (s: string | null | undefined, max = 160): string | null => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

const result = (source: LeadSource, detail: string | null = null, extra: Partial<ClassifiedSource> = {}): ClassifiedSource => ({
  source,
  detail,
  adId: null,
  sourceUrl: null,
  clickId: null,
  ...extra,
})

/** Origin from Meta's WhatsApp referral, or null without one. */
export function classifyWhatsAppReferral(referral: MetaReferral | null | undefined): ClassifiedSource | null {
  if (!referral || (!referral.source_type && !referral.source_id && !referral.source_url)) return null
  const url = (referral.source_url ?? '').toLowerCase()
  const detail = clean(referral.headline) ?? clean(referral.body)
  const extra = {
    adId: referral.source_id ?? null,
    sourceUrl: referral.source_url ?? null,
    clickId: referral.ctwa_clid ?? null,
  }
  if (referral.source_type === 'post') return result('publicacion', detail, extra)
  const source: LeadSource = url.includes('instagram')
    ? 'anuncio_instagram'
    : /facebook|fb\.(me|com)/.test(url)
      ? 'anuncio_facebook'
      : 'anuncio_meta'
  return result(source, detail, extra)
}

/** Origin from an Instagram DM's ad referral, or null without one. */
export function classifyInstagramReferral(referral: IgReferral | null | undefined): ClassifiedSource | null {
  if (!referral || (!referral.ad_id && referral.source !== 'ADS')) return null
  return result('anuncio_instagram', clean(referral.ads_context_data?.ad_title), { adId: referral.ad_id ?? null })
}

/**
 * A school asking for the diagnostic from rumbouni.com/colegios: «Hola, escribo de un colegio y quiero
 * información sobre el diagnóstico para 5.º año (vi la web)». It is not a student lead (migration 074).
 */
const SCHOOL_ASK = /\bescribo de(sde)? (un|el) colegio\b|\bdiagnostico para (5|quinto|colegios)\b/

/**
 * Rumbo (RUMBO.md, cambio 30): the free SIMADI mini diagnostic of the web writes «Hola, hice el mini diagnóstico del
 * SIMADI (área X): … (vi la web)». Only with the plain «(vi la web)»: a visit from an ad keeps its ad origin.
 */
const MINI_DIAGNOSTIC = /\bhice el mini diagnostico\b/
const DIAGNOSTIC_AREA = /\(\s*[áa]rea\s+([^():]{2,60}?)\s*\)/i

/** «Mini diagnóstico del SIMADI (área Ciencias de la Salud)»: the area only, never the person's results. */
function diagnosticDetail(asked: string | null): string {
  const area = clean((asked ?? '').match(DIAGNOSTIC_AREA)?.[1], 60)
  return area ? `Mini diagnóstico del SIMADI (área ${area})` : 'Mini diagnóstico del SIMADI'
}

/** Known "(vi X)" names → origin. */
const MARKERS: [RegExp, LeadSource][] = [
  // rumbouni.com opened from a Meta ad (?utm_source=meta or fbclid): «(vi la web por un anuncio)»
  [/^(la )?web (por|desde) (un|el) anuncio$/, 'anuncio_meta'],
  // Rumbo (RUMBO.md, cambio 30): a post's short link, straight to WhatsApp or through the web
  [/^(una )?publicacion$/, 'publicacion'],
  [/^(la )?web (por|desde) (una|la) publicacion$/, 'publicacion'],
  [/^(la )?(web|pagina( web)?|sitio( web)?|rumbouni(\.com)?)$/, 'web'],
  [/^(en )?tik ?tok$/, 'tiktok'],
  [/^(en )?(instagram|ig|insta)$/, 'instagram'],
  [/^(en )?(facebook|fb)$/, 'facebook'],
  [/^(en )?youtube$/, 'youtube'],
]

/**
 * Origin written in the message by one of our links: "(vi la web)",
 * "(vi TikTok)"… at the end of the text, or a plain TikTok mention.
 * The detail is what the person asked for (the text without the marker).
 */
export function classifyMessageMarker(text: string | null | undefined): ClassifiedSource | null {
  // The allied-school mark (zero-width characters) sits after "(vi la web)": drop it first
  const raw = (stripSchoolRef(text) ?? '').trim()
  if (!raw) return null
  const match = raw.match(/\(\s*vi\s+([^()]{2,40}?)\s*\)\s*[.!]*\s*$/i)
  if (match) {
    const name = normalize(match[1]).trim()
    const asked = clean(raw.slice(0, match.index), 120)
    for (const [re, source] of MARKERS) {
      if (!re.test(name)) continue
      if (source === 'web' && SCHOOL_ASK.test(normalize(asked ?? ''))) return result('colegio', asked)
      if (source === 'web' && MINI_DIAGNOSTIC.test(normalize(asked ?? ''))) return result('diagnostico', diagnosticDetail(asked))
      return result(source, asked)
    }
    return result('otro', clean(match[1], 60))
  }
  if (/\btik ?tok\b/.test(normalize(raw))) return result('tiktok', clean(raw, 120))
  return null
}

export interface RecordLeadSourceArgs {
  accountId: string
  contactId: string
  conversationId: string
  /** Sender-of-record for the contact note (NOT NULL user_id). */
  userId: string
  channel: 'whatsapp' | 'instagram'
  /** The contact's first customer message in this conversation. */
  isFirstInbound: boolean
  text: string | null
  waReferral?: MetaReferral | null
  igReferral?: IgReferral | null
  /** Post or reel shared in the DM (webhook-parse sharedAssetId). */
  igSharedAssetId?: string | null
  /** Keyword of the comment-to-DM reply this DM answers, if any. */
  commentKeyword?: string | null
}

/** The origin of one inbound message, or null when it says nothing new. */
export function classifyInbound(args: Omit<RecordLeadSourceArgs, 'accountId' | 'contactId' | 'conversationId' | 'userId'>): ClassifiedSource | null {
  const explicit =
    (args.channel === 'whatsapp' ? classifyWhatsAppReferral(args.waReferral) : classifyInstagramReferral(args.igReferral)) ??
    (args.channel === 'instagram' && args.isFirstInbound && args.commentKeyword
      ? result('comentario_instagram', clean(args.commentKeyword, 60))
      : null) ??
    (args.channel === 'whatsapp' ? classifyMessageMarker(args.text) : null)
  if (explicit) return explicit
  if (!args.isFirstInbound) return null
  return result(args.channel === 'instagram' ? 'instagram' : 'whatsapp')
}

/**
 * Contact note shown in the CRM, e.g. "📍 Origen: Anuncio de Instagram «…» (ID del anuncio 123)".
 * Rumbo (RUMBO.md, cambio 22): a web visit from a Meta ad adds its piece, "· pieza prope-reel".
 * Rumbo (RUMBO.md, cambio 30): a post's short link adds its network too, "· pieza reel-1 · Instagram".
 */
export function originNote(c: ClassifiedSource, piece: string | null = null, network: PostNetwork | null = null): string {
  const parts = [`📍 Origen: ${LEAD_SOURCE_LABELS[c.source]}`]
  if (c.detail) parts.push(`«${c.detail}»`)
  if (c.adId) parts.push(`(ID del anuncio ${c.adId})`)
  if (piece) parts.push(`· pieza ${piece}`)
  if (network) parts.push(`· ${POST_NETWORKS[network]}`)
  return parts.join(' ')
}

/**
 * Allied-school link: when a message carries the invisible mark, leave a
 * contact note once ("🏫 Llegó por el enlace de un colegio aliado"). The bot
 * reads the code from the conversation itself (see conversationSchoolRef).
 */
async function recordSchoolRef(db: SupabaseClient, args: RecordLeadSourceArgs): Promise<void> {
  try {
    if (args.channel !== 'whatsapp') return
    const code = readSchoolRef(args.text)
    if (!code) return
    const note = schoolRefNote(code)
    const { data: existing } = await db
      .from('contact_notes')
      .select('id')
      .eq('contact_id', args.contactId)
      .eq('note_text', note)
      .limit(1)
    if ((existing ?? []).length) return
    await db.from('contact_notes').insert({
      account_id: args.accountId,
      contact_id: args.contactId,
      user_id: args.userId,
      note_text: note,
    })
  } catch (err) {
    console.error('[school ref] failed:', err)
  }
}

/** Same origin again within this window is not a new arrival. */
const REPEAT_WINDOW_MS = 12 * 60 * 60 * 1000

/**
 * Instagram ads (18-nov-2026): a DM written from an ad starts with the ad's post (a shared post, its own message)
 * and the ad's question («¿Cómo funciona?»). Meta sends the ad's `referral` with the question… sometimes: other
 * people writing from the same ad, the same day, arrive without it. The post is the same for everyone who writes
 * from that ad, so:
 *   - the arrival of the post keeps it as `source_url` (also a plain «Instagram» arrival);
 *   - an ad referral takes the post of its conversation as `source_url`;
 *   - a post without a referral takes the ad of an earlier arrival with that post.
 */
export const igAssetKey = (assetId: string) => `https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=${assetId}`
const IG_ASSET_PREFIX = 'https://lookaside.fbsbx.com/ig_messaging_cdn/'

type AdRow = { source: LeadSource; detail: string | null; ad_id: string }

/** The ad an Instagram post belongs to, from earlier arrivals with that post (or null). Never throws. */
export async function adOfSharedAsset(db: SupabaseClient, accountId: string, assetId: string): Promise<ClassifiedSource | null> {
  if (!/^\d{5,30}$/.test(assetId)) return null
  try {
    const ads = () =>
      db.from('lead_sources').select('source, detail, ad_id').eq('account_id', accountId).eq('channel', 'instagram').not('ad_id', 'is', null)
    const { data: byPost } = await ads().eq('source_url', igAssetKey(assetId)).order('created_at', { ascending: false }).limit(1)
    let row = (byPost ?? [])[0] as AdRow | undefined
    if (!row) {
      // Arrivals before 18-nov: the post's link is only in the conversation's messages
      const { data: msgs } = await db.from('messages').select('conversation_id').ilike('content_text', `%asset_id=${assetId}%`).limit(20)
      const ids = [...new Set(((msgs ?? []) as { conversation_id: string }[]).map((m) => m.conversation_id))]
      if (ids.length) {
        const { data: old } = await ads().in('conversation_id', ids).order('created_at', { ascending: false }).limit(1)
        row = (old ?? [])[0] as AdRow | undefined
      }
    }
    return row ? result(row.source, row.detail, { adId: row.ad_id, sourceUrl: igAssetKey(assetId) }) : null
  } catch {
    return null
  }
}

/** The post shared earlier in this conversation (its arrival's source_url), or null. Never throws. */
async function sharedPostOfConversation(db: SupabaseClient, conversationId: string): Promise<string | null> {
  try {
    const { data } = await db
      .from('lead_sources')
      .select('source_url')
      .eq('conversation_id', conversationId)
      .like('source_url', `${IG_ASSET_PREFIX}%`)
      .order('created_at', { ascending: false })
      .limit(1)
    return ((data ?? [])[0] as { source_url: string } | undefined)?.source_url ?? null
  } catch {
    return null
  }
}

/** Classify an inbound message and store its origin. Never throws. */
export async function recordLeadSource(
  db: SupabaseClient,
  args: RecordLeadSourceArgs,
  // Rumbo (RUMBO.md, cambio 22): asks the platform for the ad piece of a web visit (replaceable in tests)
  // Rumbo (RUMBO.md, cambio 30): and for the piece and network of a post's short link
  opts: {
    visitPiece?: (visitCode: string) => Promise<string | null>
    visitByTouch?: (text: string) => Promise<VisitTouch | null>
    publicationPiece?: (code: string) => Promise<PostPiece | null>
  } = {},
): Promise<void> {
  await recordSchoolRef(db, args)
  try {
    let found = classifyInbound(args)
    if (args.channel === 'instagram') {
      const asset = args.igSharedAssetId
      if (found?.adId && !found.sourceUrl) {
        const post = asset ? igAssetKey(asset) : await sharedPostOfConversation(db, args.conversationId)
        if (post) found = { ...found, sourceUrl: post }
      } else if (asset && (!found || found.source === 'instagram')) {
        found = (await adOfSharedAsset(db, args.accountId, asset)) ?? (found && { ...found, sourceUrl: igAssetKey(asset) })
      }
    }
    if (!found) return

    const { data: prior, error: priorError } = await db
      .from('lead_sources')
      .select('source, detail, ad_id, created_at')
      .eq('contact_id', args.contactId)
      .order('created_at', { ascending: false })
      .limit(1)
    if (priorError) return // migration 055 not applied yet
    const last = (prior ?? [])[0] as { source: string; detail: string | null; ad_id: string | null; created_at: string } | undefined
    if (
      last &&
      last.source === found.source &&
      (last.ad_id ?? null) === found.adId &&
      Date.now() - Date.parse(last.created_at) < REPEAT_WINDOW_MS
    ) {
      return
    }
    // A plain first message of a contact we already know adds nothing.
    if (last && (found.source === 'whatsapp' || found.source === 'instagram') && !found.detail) return

    const row: Record<string, unknown> = {
      account_id: args.accountId,
      contact_id: args.contactId,
      conversation_id: args.conversationId,
      channel: args.channel,
      source: found.source,
      detail: found.detail,
      ad_id: found.adId,
      source_url: found.sourceUrl,
      click_id: found.clickId,
      first_message: clean(stripSchoolRef(args.text), 500),
      is_first_touch: !last,
    }
    // Website visit code (Meta ad → web → WhatsApp), for the Conversions API (migration 075)
    const markedVisit = args.channel === 'whatsapp' ? readVisitCode(args.text) : null
    // Rumbo (RUMBO.md, cambio 33): some phones strip the invisible mark. An ad message that arrives without it asks the
    // platform for the WhatsApp tap that produced it (space pattern → greeting → time, only if unambiguous)
    const touch =
      !markedVisit && args.channel === 'whatsapp' && found.source === 'anuncio_meta'
        ? await (opts.visitByTouch ?? fetchVisitByTouch)(args.text ?? '').catch(() => null)
        : null
    if (touch) console.log(`[lead source] ad visit recovered by ${touch.method}`)
    const visitCode = markedVisit ?? touch?.visit ?? null
    // Rumbo (RUMBO.md, cambio 22): the ad piece of that visit (utm_content), migration 078
    // Rumbo (RUMBO.md, cambio 30): a post's short link (invisible mark «3 1») → its piece and network
    const postCode = args.channel === 'whatsapp' && found.source === 'publicacion' ? readPublicationCode(args.text) : null
    const post = postCode ? await (opts.publicationPiece ?? fetchPublicationPiece)(postCode).catch(() => null) : null
    const piece =
      touch
        ? touch.piece
        : visitCode && found.source === 'anuncio_meta'
          ? await (opts.visitPiece ?? fetchVisitPiece)(visitCode).catch(() => null)
          : (post?.piece ??
            // Rumbo (RUMBO.md, cambio 33): a Click-to-WhatsApp / Instagram ad brings its ad id in Meta's referral (exact,
            // nothing of ours involved): it is the piece, so the report counts direct ads like web ones
            (found.adId && /^anuncio_/.test(found.source) && /^[0-9]{5,30}$/.test(found.adId) ? found.adId : null))
    const full = { ...row, ...(visitCode ? { visit_code: visitCode } : {}), ...(piece ? { ad_piece: piece } : {}) }
    let { error } = await db.from('lead_sources').insert(full)
    // Before migrations 075/078 the columns do not exist: keep the origin anyway
    if (error && (visitCode || piece) && /visit_code|ad_piece/.test(error.message ?? '')) ({ error } = await db.from('lead_sources').insert(row))
    if (error) {
      console.error('[lead source] insert failed:', error.message)
      return
    }

    if (found.source !== 'whatsapp' && found.source !== 'instagram') {
      await db.from('contact_notes').insert({
        account_id: args.accountId,
        contact_id: args.contactId,
        user_id: args.userId,
        note_text: originNote(found, piece, post?.network ?? null),
      })
    }
  } catch (err) {
    console.error('[lead source] failed:', err)
  }
}
