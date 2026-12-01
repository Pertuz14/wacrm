// ============================================================
// Rumbo a la U — local change (see RUMBO.md, cambio 20). Not part of upstream.
//
// /api/v1/rumbo/prueba-bot — la prueba del bot antes de cada subida (scope: rumbo:prueba-bot).
//
//   GET  → huellas por sección del texto del bot que está HOY en el CRM (WhatsApp) y de la nota
//          de Instagram, más los precios en USD de la pestaña Precios. Nunca el texto: así la PC
//          sabe qué secciones cambió el candidato sin bajar el texto (que trae datos de pago).
//   POST { texto, nota_instagram?, casos: [{ id, canal, anuncio?, mensajes: [{ rol, texto }] }] }
//        → responde cada caso con generateReply, con la MISMA configuración del bot real
//          (modelo, clave, base de conocimiento, tasa y precios del día, nota de Instagram,
//          contexto del anuncio), pero con el texto candidato. Devuelve las respuestas y el uso
//          (tokens, caché y costo).
//
// Lo que NO hace, a propósito: no manda mensajes, no lee conversaciones, no escribe en la base
// (la tasa se lee sin refrescarla y el uso no se registra) y no guarda el texto ni las respuestas
// en los registros. Límites: 4 casos por pedido, tamaño de textos, 8 pedidos por minuto y 40 al
// día por clave (el del día, solo los POST) (además del límite general de la API).
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context'
import { ok, fail, rateLimited, toApiErrorResponse } from '@/lib/api/v1/respond'
import { checkRateLimit } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { retrieveKnowledge } from '@/lib/ai/knowledge'
import { generateReply } from '@/lib/ai/generate'
import { aiContextMessageLimit, buildSystemPrompt } from '@/lib/ai/defaults'
import { latestUserMessage } from '@/lib/ai/query'
import { loadPricing } from '@/lib/ai/exchange-rate'
import { applyTemplateVariables, buildPriceVariables } from '@/lib/ai/pricing'
import { parseBotOutput } from '@/lib/ai/bot-output'
import { instagramChannelNote } from '@/lib/instagram/channel-note'
import { adContext } from '@/lib/leads/ad-context'
import { AiError } from '@/lib/ai/types'
import { RITMO, huella, huellasPorSeccion, validarPedido } from '@/lib/rumbo/prueba-bot'

export const maxDuration = 60

function ritmo(keyId: string, cuales: (keyof typeof RITMO)[]): void {
  for (const nombre of cuales) {
    const opciones = RITMO[nombre]
    const r = checkRateLimit(`rumbo-prueba-bot:${nombre}:${keyId}`, opciones)
    if (!r.success) throw rateLimited(r)
  }
}

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'rumbo:prueba-bot')
    ritmo(ctx.keyId, ['minuto'])
    const { data } = await ctx.supabase.from('ai_configs').select('system_prompt, model').eq('account_id', ctx.accountId).maybeSingle()
    const row = data as { system_prompt?: string | null; model?: string | null } | null
    const texto = row?.system_prompt ?? ''
    const nota = await instagramChannelNote(ctx.supabase, ctx.accountId)
    const precios = await loadPricing(ctx.supabase, ctx.accountId, { refresh: 'never' })
    return ok({
      modelo: row?.model ?? null,
      whatsapp: { huella: huella(texto), secciones: huellasPorSeccion(texto) },
      instagram: { huella: huella(nota) },
      precios_usd: Object.fromEntries((precios?.items ?? []).map((i) => [i.key, i.usd])),
    })
  } catch (err) {
    return toApiErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'rumbo:prueba-bot')
    ritmo(ctx.keyId, ['minuto', 'dia'])
    const v = validarPedido(await request.json().catch(() => null))
    if (!v.ok) return fail('bad_request', v.error, 400)
    const { texto, notaInstagram, casos } = v.pedido

    const config = await loadAiConfig(ctx.supabase, ctx.accountId, { requireActive: false })
    if (!config) return fail('not_configured', 'The AI agent is not configured', 400)

    // Los precios y la tasa del día, sin refrescar (no escribe): los mismos {{…}} que ve el bot.
    const precios = await loadPricing(ctx.supabase, ctx.accountId, { refresh: 'never' })
    const variables = precios
      ? buildPriceVariables({ rate: precios.rate, rateDate: precios.rateDate, items: precios.items })
      : {}
    const notaGuardada = casos.some((c) => c.canal === 'instagram') && !notaInstagram
      ? await instagramChannelNote(ctx.supabase, ctx.accountId)
      : null

    const resultados = []
    // Uno tras otro: el primero deja el texto en la caché del proveedor y los demás lo leen de ahí.
    for (const caso of casos) {
      const mensajes = caso.mensajes.slice(-aiContextMessageLimit())
      try {
        const knowledge = await retrieveKnowledge(ctx.supabase, ctx.accountId, config, latestUserMessage(mensajes))
        const base = applyTemplateVariables(buildSystemPrompt({ userPrompt: texto, mode: 'auto_reply', knowledge }), variables)
        // Igual que auto-reply.ts: nota de Instagram y contexto del anuncio al final
        const extras = [
          caso.canal === 'instagram' ? notaInstagram ?? notaGuardada : null,
          caso.anuncio ? adContext(caso.anuncio) : null,
        ].filter(Boolean)
        const systemPrompt = extras.length ? `${base}\n\n${extras.join('\n\n')}` : base
        const { text, handoff, usage } = await generateReply({ config, systemPrompt, messages: mensajes })
        const { messages: partes, actions } = parseBotOutput(text)
        resultados.push({ id: caso.id, texto: text, partes, acciones: actions, handoff, uso: usage })
      } catch (err) {
        // Sin el texto del error del proveedor (puede repetir parte del pedido)
        resultados.push({ id: caso.id, error: err instanceof AiError ? err.code ?? 'ai_error' : 'error' })
      }
    }
    return ok({ modelo: config.model, resultados })
  } catch (err) {
    return toApiErrorResponse(err)
  }
}
