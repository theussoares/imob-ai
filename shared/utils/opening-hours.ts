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

const DIA_CURTO: Record<DiaDaSemana, string> = {
  Mo: 'Seg', Tu: 'Ter', We: 'Qua', Th: 'Qui', Fr: 'Sex', Sa: 'Sáb', Su: 'Dom',
}

/**
 * O horário como a pessoa lê: "Seg a Sex · 08:00 às 18:00".
 *
 * Dias seguidos viram intervalo; dias soltos, lista ("Seg, Qua"). É o MESMO
 * dado que vai ao JSON-LD — mostrar na página um horário diferente do marcado
 * é o descompasso que o Google pune (e que a auditoria achou: o site dizia 17h,
 * a demo 18h).
 */
export function horariosLegiveis(lista: readonly OpeningHours[]): string[] {
  return lista
    .filter((h) => h.days.length)
    .map((h) => {
      const idx = h.days.map((d) => DIAS.indexOf(d)).sort((a, b) => a - b)
      const seguidos = idx.length > 2 && idx.every((v, i) => i === 0 || v === idx[i - 1]! + 1)
      const nome = (i: number) => DIA_CURTO[DIAS[i] as DiaDaSemana]
      const dias = seguidos ? `${nome(idx[0]!)} a ${nome(idx[idx.length - 1]!)}` : idx.map(nome).join(', ')
      return `${dias} · ${h.opens} às ${h.closes}`
    })
}
