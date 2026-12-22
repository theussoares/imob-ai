import type { PropertyPurpose, PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPES } from '~~/shared/models/property-type'

/**
 * Robô não é visita. Inclui a prévia de link do WhatsApp/Facebook: o anúncio é
 * compartilhado em grupos, e cada prévia inflaria o contador de quem só
 * recebeu o link. UA ausente também conta como robô.
 */
const ROBO = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|preview|headless|lighthouse/i

export function ehRobo(userAgent: string | undefined): boolean {
  return !userAgent || ROBO.test(userAgent)
}

/** `?origem=` vira dimensão de relatório: só slug curto, para não gravar texto livre de terceiro. */
export function origemValida(raw: unknown): string | null {
  return typeof raw === 'string' && /^[a-z0-9-]{1,40}$/.test(raw) ? raw : null
}

/** Só o host de quem indicou; caminho e query do referrer podem carregar dado pessoal. */
export function dominioDeReferencia(referrer: string | undefined, hostAtual: string): string | null {
  if (!referrer) return null
  let host: string
  try {
    host = new URL(referrer).hostname
  } catch {
    return null
  }
  return host && host !== hostAtual.split(':')[0] ? host : null
}

export interface FiltrosBusca {
  purpose?: PropertyPurpose
  type?: PropertyType
  neighborhood?: string
  precoMax?: number
  quartosMin?: number
}

function positivo(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined
}

/**
 * Reduz o que o visitante buscou ao conjunto fechado de filtros, para o evento
 * `busca`. Chave desconhecida é descartada: o corpo vem do navegador e não
 * pode virar coluna de texto livre.
 */
export function filtrosDeBusca(raw: unknown): FiltrosBusca | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const f: FiltrosBusca = {}
  if (r.purpose === 'venda' || r.purpose === 'aluguel') f.purpose = r.purpose
  if (typeof r.type === 'string' && (PROPERTY_TYPES as string[]).includes(r.type)) f.type = r.type as PropertyType
  if (typeof r.neighborhood === 'string' && r.neighborhood.trim() && r.neighborhood.length <= 80) {
    f.neighborhood = r.neighborhood.trim()
  }
  const precoMax = positivo(r.precoMax)
  if (precoMax !== undefined) f.precoMax = precoMax
  const quartosMin = positivo(r.quartosMin)
  if (quartosMin !== undefined) f.quartosMin = quartosMin
  return Object.keys(f).length ? f : null
}
