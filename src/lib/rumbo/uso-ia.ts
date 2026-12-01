// Rumbo (RUMBO.md, cambio 20) — el uso de la IA con lo que salió de la caché y el costo.
//
// OpenRouter devuelve en `usage` cuántos tokens del texto se leyeron de la caché
// (`prompt_tokens_details.cached_tokens`), cuántos se escribieron en ella y el costo de la
// llamada en dólares (`cost`). El original solo guarda tokens de entrada y salida; la prueba
// del bot (/api/v1/rumbo/prueba-bot) necesita además saber si la caché funcionó y cuánto costó.
// Campos opcionales: el resto del CRM los ignora.

import type { AiUsage } from '@/lib/ai/types'

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined

export function conDetalleDeCache(usage: AiUsage | null, raw: unknown): AiUsage | null {
  if (!usage || !raw || typeof raw !== 'object') return usage
  const r = raw as {
    cost?: unknown
    prompt_tokens_details?: { cached_tokens?: unknown; cache_write_tokens?: unknown }
    cache_creation_input_tokens?: unknown
  }
  const cachedTokens = num(r.prompt_tokens_details?.cached_tokens)
  const cacheWriteTokens = num(r.prompt_tokens_details?.cache_write_tokens) ?? num(r.cache_creation_input_tokens)
  const costUsd = num(r.cost)
  return {
    ...usage,
    ...(cachedTokens !== undefined ? { cachedTokens: Math.floor(cachedTokens) } : {}),
    ...(cacheWriteTokens !== undefined ? { cacheWriteTokens: Math.floor(cacheWriteTokens) } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
  }
}
