// Rumbo (RUMBO.md, cambio 18) — «No necesita respuesta».
//
// conversations.atendido_hasta guarda hasta qué mensaje del cliente está atendido el chat.
// El botón la pone en last_inbound_at del momento; un mensaje nuevo del cliente
// (last_inbound_at > atendido_hasta) vuelve a contar solo, sin tocar la marca.
// La misma regla está en SQL (rumbo_espera_respuesta, migración 077) para el panel.

export interface AtendidoFields {
  status?: string | null
  last_inbound_at?: string | null
  last_reply_at?: string | null
  atendido_hasta?: string | null
}

const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null
  const t = new Date(iso).getTime()
  return Number.isFinite(t) ? t : null
}

/** ¿El último mensaje del cliente ya está marcado como atendido? */
export function marcadoComoAtendido(c: AtendidoFields): boolean {
  const inbound = ms(c.last_inbound_at)
  const hasta = ms(c.atendido_hasta)
  return inbound !== null && hasta !== null && inbound <= hasta
}

/**
 * «Esperando»: no está cerrada, el cliente escribió, ese mensaje no está marcado
 * y no hay una respuesta posterior.
 */
export function esperaRespuesta(c: AtendidoFields): boolean {
  if (c.status === 'closed') return false
  const inbound = ms(c.last_inbound_at)
  if (inbound === null) return false
  if (marcadoComoAtendido(c)) return false
  const reply = ms(c.last_reply_at)
  return reply === null || reply < inbound
}
