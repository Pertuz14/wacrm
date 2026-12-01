// Rumbo (RUMBO.md, cambio 18) — los mensajes que la plataforma manda por la API pública
// (/api/v1/messages: el video, rescates, audios, avisos de acceso y de pagos) se guardan como
// sender_type 'agent', igual que los de una persona. Para que la mediana humana no los cuente
// como respuestas, cada envío por la API queda anotado en rumbo_mensajes_automaticos (077).
// No cambia nada de lo que ve el cliente ni la bandeja.

import type { SupabaseClient } from '@supabase/supabase-js'

/** Anota un envío de la API. Nunca falla hacia afuera: el mensaje ya salió. */
export async function marcarAutomatico(db: SupabaseClient, messageId: string | null | undefined): Promise<void> {
  if (!messageId) return
  try {
    const { error } = await db
      .from('rumbo_mensajes_automaticos')
      .upsert({ message_id: messageId }, { onConflict: 'message_id', ignoreDuplicates: true })
    if (error) console.error('[rumbo] mensaje automático sin anotar:', error.message)
  } catch (err) {
    console.error('[rumbo] mensaje automático sin anotar:', err)
  }
}
