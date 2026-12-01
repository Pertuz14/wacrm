// Rumbo (RUMBO.md, cambio 19) — el abandono del enlace de pago ya no avisa uno por uno cuando la
// plataforma lo junta en su cierre del día (paquete 5, «Mapa de avisos»). Lo decide la plataforma
// con el campo `avisar` del evento checkout_abandoned: solo un `false` explícito apaga el
// Telegram; si falta (como hoy) o es true, avisa como siempre. El rescate y lo demás no cambian.

export function debeAvisarAbandono(body: Record<string, unknown> | null | undefined): boolean {
  return body?.avisar !== false
}
