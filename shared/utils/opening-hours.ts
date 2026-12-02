export type DiaDaSemana = 'Mo' | 'Tu' | 'We' | 'Th' | 'Fr' | 'Sa' | 'Su'

export interface OpeningHours {
  days: DiaDaSemana[]
  opens: string
  closes: string
}

// Siglas do schema.org (`OpeningHoursSpecification` via `Mo`..`Su`), não
// nomes em português: o valor vai direto para o JSON-LD sem tradução.
const DIAS: readonly string[] = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const HORA_OK = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * Normaliza o horário de atendimento (JSONB). Descarta o item ruim em vez de
 * recusar a lista: um horário inválido não deve impedir salvar os demais.
 */
export function sanitizeOpeningHours(raw: unknown): OpeningHours[] {
  if (!Array.isArray(raw)) return []
  const out: OpeningHours[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const { days, opens, closes } = item as { days?: unknown; opens?: unknown; closes?: unknown }
    if (!Array.isArray(days)) continue
    const validos = days.filter((d): d is DiaDaSemana => typeof d === 'string' && DIAS.includes(d))
    if (!validos.length) continue
    if (typeof opens !== 'string' || !HORA_OK.test(opens)) continue
    if (typeof closes !== 'string' || !HORA_OK.test(closes)) continue
    out.push({ days: validos, opens, closes })
  }
  return out
}

/**
 * URL do Perfil da Empresa no Google. Só `https:`: o valor vira `href` e
 * `sameAs` do JSON-LD no site público, então `javascript:` ou `http:` não
 * podem passar. Qualquer falha de parse é `null`, nunca exceção.
 */
export function sanitizeGoogleBusinessUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const v = raw.trim()
  if (!v) return null
  try {
    return new URL(v).protocol === 'https:' ? v : null
  } catch {
    return null
  }
}
