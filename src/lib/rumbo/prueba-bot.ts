// Rumbo (RUMBO.md, cambio 20) — la prueba del bot antes de cada subida: la parte pura.
//
// La ruta /api/v1/rumbo/prueba-bot recibe el texto CANDIDATO del bot y unos pocos casos
// (mensajes de un cliente de prueba) y responde con generateReply, igual que el bot real,
// sin escribir nada en la base. Aquí van los límites, la validación del pedido y las huellas
// por sección (para que la PC sepa qué secciones cambiaron sin bajar el texto del CRM).
// La misma forma de partir en secciones está en crm/Comportamiento AI/probar-bot.mjs.

import { createHash } from 'node:crypto'
import type { ChatMessage } from '@/lib/ai/types'

export const LIMITES = {
  casosPorPedido: 4,
  textoMax: 200_000,
  notaMax: 20_000,
  anuncioMax: 300,
  mensajesPorCaso: 20,
  largoMensaje: 2_000,
} as const

/**
 * Peticiones por clave: aun con una clave filtrada, el gasto posible es chico. El tope del día cuenta
 * solo los pedidos que llaman a la IA (POST); la consulta de huellas (GET) es gratis y solo tiene el
 * del minuto. 40 pedidos de hasta 4 casos ≈ 3 corridas completas al día.
 */
export const RITMO = {
  minuto: { limit: 8, windowMs: 60_000 },
  dia: { limit: 40, windowMs: 24 * 60 * 60_000 },
} as const

export interface CasoPedido {
  id: string
  canal: 'whatsapp' | 'instagram'
  anuncio: string | null
  mensajes: ChatMessage[]
}

export interface PedidoPrueba {
  texto: string
  notaInstagram: string | null
  casos: CasoPedido[]
}

export type Validacion = { ok: true; pedido: PedidoPrueba } | { ok: false; error: string }

const ID_RE = /^[A-Za-z0-9_.-]{1,60}$/

export function validarPedido(raw: unknown): Validacion {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'El cuerpo debe ser un objeto JSON' }
  const b = raw as Record<string, unknown>
  if (typeof b.texto !== 'string' || !b.texto.trim()) return { ok: false, error: 'Falta «texto» (el texto candidato del bot)' }
  if (b.texto.length > LIMITES.textoMax) return { ok: false, error: `«texto» pasa de ${LIMITES.textoMax} caracteres` }
  let notaInstagram: string | null = null
  if (b.nota_instagram !== undefined && b.nota_instagram !== null) {
    if (typeof b.nota_instagram !== 'string') return { ok: false, error: '«nota_instagram» debe ser texto' }
    if (b.nota_instagram.length > LIMITES.notaMax) return { ok: false, error: `«nota_instagram» pasa de ${LIMITES.notaMax} caracteres` }
    notaInstagram = b.nota_instagram.trim() || null
  }
  if (!Array.isArray(b.casos) || b.casos.length === 0) return { ok: false, error: 'Falta «casos»' }
  if (b.casos.length > LIMITES.casosPorPedido) return { ok: false, error: `Como mucho ${LIMITES.casosPorPedido} casos por pedido` }

  const casos: CasoPedido[] = []
  for (const c of b.casos as unknown[]) {
    if (!c || typeof c !== 'object') return { ok: false, error: 'Caso inválido' }
    const caso = c as Record<string, unknown>
    if (typeof caso.id !== 'string' || !ID_RE.test(caso.id)) return { ok: false, error: 'Cada caso necesita un «id» corto (letras, números, _ . -)' }
    if (caso.canal !== 'whatsapp' && caso.canal !== 'instagram') return { ok: false, error: `Caso ${caso.id}: «canal» debe ser whatsapp o instagram` }
    let anuncio: string | null = null
    if (caso.anuncio !== undefined && caso.anuncio !== null) {
      if (typeof caso.anuncio !== 'string' || caso.anuncio.length > LIMITES.anuncioMax) return { ok: false, error: `Caso ${caso.id}: «anuncio» inválido` }
      anuncio = caso.anuncio.trim() || null
    }
    if (!Array.isArray(caso.mensajes) || caso.mensajes.length === 0) return { ok: false, error: `Caso ${caso.id}: faltan «mensajes»` }
    if (caso.mensajes.length > LIMITES.mensajesPorCaso) return { ok: false, error: `Caso ${caso.id}: como mucho ${LIMITES.mensajesPorCaso} mensajes` }
    const mensajes: ChatMessage[] = []
    for (const m of caso.mensajes as unknown[]) {
      const mm = (m ?? {}) as Record<string, unknown>
      const role = mm.rol === 'cliente' ? 'user' : mm.rol === 'bot' ? 'assistant' : null
      if (!role || typeof mm.texto !== 'string' || !mm.texto.trim()) return { ok: false, error: `Caso ${caso.id}: cada mensaje lleva «rol» (cliente o bot) y «texto»` }
      if (mm.texto.length > LIMITES.largoMensaje) return { ok: false, error: `Caso ${caso.id}: un mensaje pasa de ${LIMITES.largoMensaje} caracteres` }
      mensajes.push({ role, content: mm.texto })
    }
    if (mensajes[mensajes.length - 1].role !== 'user') return { ok: false, error: `Caso ${caso.id}: el último mensaje debe ser del cliente` }
    casos.push({ id: caso.id, canal: caso.canal, anuncio, mensajes })
  }
  return { ok: true, pedido: { texto: b.texto, notaInstagram, casos } }
}

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16)

/**
 * El texto en secciones: cada línea «## …» o «### …» abre una; lo de antes es «(inicio)».
 * Devuelve { título: huella }. Títulos repetidos llevan « #2», « #3»…
 */
export function huellasPorSeccion(texto: string): Record<string, string> {
  const out: Record<string, string> = {}
  const lineas = texto.replace(/\r\n/g, '\n').split('\n')
  let titulo = '(inicio)'
  let cuerpo: string[] = []
  const cerrar = () => {
    let clave = titulo
    for (let n = 2; clave in out; n++) clave = `${titulo} #${n}`
    out[clave] = sha(cuerpo.join('\n').replace(/\s+$/, ''))
  }
  for (const linea of lineas) {
    if (/^#{2,3} /.test(linea)) {
      cerrar()
      titulo = linea.trim()
      cuerpo = []
    } else {
      cuerpo.push(linea)
    }
  }
  cerrar()
  return out
}

export const huella = (texto: string) => sha(texto.replace(/\r\n/g, '\n').trim())
