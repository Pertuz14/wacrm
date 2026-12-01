import { describe, expect, it } from 'vitest'
import type { Conversation } from '@/types'
import { applyInboxFilter, isAwaitingReply, isWindowClosing } from '@/lib/inbox/inbox-filters'
import { esperaRespuesta, marcadoComoAtendido } from './atendido'

const NOW = Date.parse('2026-12-01T12:00:00Z')
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

function conv(id: string, patch: Partial<Conversation> = {}): Conversation {
  return { id, user_id: 'u', contact_id: `c-${id}`, status: 'open', unread_count: 0, created_at: ago(5000), updated_at: ago(1), ...patch }
}

describe('isAwaitingReply con «No necesita respuesta»', () => {
  const gracias = conv('g', { last_inbound_at: ago(30), last_reply_at: ago(40) })

  it('un «gracias» sin marcar espera', () => {
    expect(isAwaitingReply(gracias)).toBe(true)
  })

  it('marcado hasta ese mensaje ya no espera', () => {
    const marcado = { ...gracias, atendido_hasta: gracias.last_inbound_at }
    expect(isAwaitingReply(marcado)).toBe(false)
    expect(marcadoComoAtendido(marcado)).toBe(true)
  })

  it('marcado y después un mensaje nuevo: vuelve a esperar, sin tocar la marca', () => {
    const volvio = { ...gracias, atendido_hasta: gracias.last_inbound_at, last_inbound_at: ago(2) }
    expect(isAwaitingReply(volvio)).toBe(true)
    expect(marcadoComoAtendido(volvio)).toBe(false)
  })

  it('cerrada nunca espera', () => {
    expect(isAwaitingReply({ ...gracias, status: 'closed' })).toBe(false)
  })

  it('sin mensajes del cliente no espera; respondida tampoco', () => {
    expect(esperaRespuesta({ status: 'open' })).toBe(false)
    expect(esperaRespuesta({ status: 'open', last_inbound_at: ago(30), last_reply_at: ago(10) })).toBe(false)
  })

  it('una marca vieja (de antes del último mensaje) no lo saca de la cola', () => {
    expect(isAwaitingReply({ ...gracias, atendido_hasta: ago(500) })).toBe(true)
  })

  it('fechas rotas no lo sacan de la cola', () => {
    expect(isAwaitingReply({ ...gracias, atendido_hasta: 'no es fecha' })).toBe(true)
  })

  it('«ventanas por cerrar» y el filtro «Esperan respuesta» respetan la marca', () => {
    const cierra = conv('w', { last_inbound_at: ago(23 * 60), last_reply_at: null })
    expect(isWindowClosing(cierra, NOW)).toBe(true)
    expect(isWindowClosing({ ...cierra, atendido_hasta: cierra.last_inbound_at }, NOW)).toBe(false)
    const lista = applyInboxFilter([gracias, { ...gracias, id: 'm', atendido_hasta: gracias.last_inbound_at }], 'waiting', NOW)
    expect(lista.map((c) => c.id)).toEqual(['g'])
  })
})
