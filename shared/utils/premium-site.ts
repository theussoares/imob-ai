import {
  PREMIUM_SECTIONS,
  type AboutTeaser,
  type FaqItem,
  type McmvFaixa,
  type McmvPage,
  type PremiumSection,
  type PremiumSite,
} from '~~/shared/models/premium-site'

const MCMV_FAIXAS_MAX = 8
const FAQ_MAX = 12

const LIMITES = {
  intro: 3000,
  faixaName: 60,
  faixaIncome: 120,
  faixaConditions: 600,
  question: 200,
  answer: 1500,
  teaserName: 80,
  teaserRole: 80,
  teaserCreci: 30,
  teaserText: 600,
} as const

function texto(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max).trim() : ''
}

/** Só https: o valor vira `href`/`src` no HTML público, `javascript:` não pode passar. */
function httpsUrl(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null
  try {
    return new URL(v.trim()).protocol === 'https:' ? v.trim() : null
  } catch {
    return null
  }
}

/**
 * Data de calendário válida (YYYY-MM-DD). Validada de verdade, e não só pelo
 * formato: "2026-02-31" passaria na regex e sairia na página como data que não
 * existe — justamente no campo que existe para dar credibilidade às faixas.
 */
export function dataValida(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null
}

function lista<T>(v: unknown, max: number, item: (x: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(v)) return []
  const out: T[] = []
  for (const x of v) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) continue
    const ok = item(x as Record<string, unknown>)
    if (ok) out.push(ok)
    if (out.length === max) break
  }
  return out
}

function sanitizeMcmv(v: unknown): McmvPage {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>
  return {
    intro: texto(o.intro, LIMITES.intro),
    faixas: lista<McmvFaixa>(o.faixas, MCMV_FAIXAS_MAX, (x) => {
      const name = texto(x.name, LIMITES.faixaName)
      const income = texto(x.income, LIMITES.faixaIncome)
      // Faixa sem nome ou sem renda não informa nada; descartar é melhor que
      // publicar uma linha de tabela vazia.
      return name && income ? { name, income, conditions: texto(x.conditions, LIMITES.faixaConditions) } : null
    }),
    checkedOn: dataValida(o.checkedOn),
    faq: lista<FaqItem>(o.faq, FAQ_MAX, (x) => {
      const question = texto(x.question, LIMITES.question)
      const answer = texto(x.answer, LIMITES.answer)
      return question && answer ? { question, answer } : null
    }),
  }
}

function sanitizeTeaser(v: unknown): AboutTeaser {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>
  return {
    photoUrl: httpsUrl(o.photoUrl),
    name: texto(o.name, LIMITES.teaserName),
    role: texto(o.role, LIMITES.teaserRole),
    creci: texto(o.creci, LIMITES.teaserCreci),
    text: texto(o.text, LIMITES.teaserText),
  }
}

/**
 * Normaliza o JSONB `tenants.premium_site` (do banco ou do painel).
 *
 * Mesmo contrato de `sanitizeSeoPages`: descarta o que não serve em vez de
 * recusar tudo, e lista fechada de campos — campo desconhecido não chega ao SSR.
 * Roda na leitura também, porque a coluna é jsonb sem CHECK.
 */
export function sanitizePremiumSite(raw: unknown): PremiumSite {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const s = (o.sections && typeof o.sections === 'object' ? o.sections : {}) as Record<string, unknown>
  const sections = Object.fromEntries(PREMIUM_SECTIONS.map((k) => [k, s[k] === true])) as Record<PremiumSection, boolean>
  return {
    sections,
    mcmv: sanitizeMcmv(o.mcmv),
    aboutTeaser: sanitizeTeaser(o.aboutTeaser),
    googleReviewUrl: httpsUrl(o.googleReviewUrl),
  }
}

/** O que vai ao payload sem nenhuma seção valendo: tudo desligado, nada de conteúdo. */
export const PREMIUM_SITE_OFF: PremiumSite = sanitizePremiumSite({})

/** Seção a seção: o recurso dela vale para a imobiliária? (`secoesPremiumAtivas`) */
export type SecoesAtivas = Record<PremiumSection, boolean>

export const NENHUMA_SECAO: SecoesAtivas = { ...PREMIUM_SITE_OFF.sections }

export function algumaSecaoLigada(p: PremiumSite): boolean {
  return PREMIUM_SECTIONS.some((k) => p.sections[k])
}

/** As seções que o cliente ligou no painel (o recurso pode ou não valer). */
export function secoesLigadas(p: PremiumSite): PremiumSection[] {
  return PREMIUM_SECTIONS.filter((k) => p.sections[k])
}

/**
 * O pacote como o site o vê: seção valendo = ligada no painel E com o recurso.
 *
 * A seção sem recurso sai também SEM o conteúdo dela, não só desligada: o
 * texto do MCMV de quem não paga o MCMV não tem por que ir ao HTML — e "tem o
 * recurso mas desligou" continua indistinguível, de fora, de "não tem".
 */
export function premiumEfetivo(raw: PremiumSite, ativos: SecoesAtivas): PremiumSite {
  const sections = Object.fromEntries(PREMIUM_SECTIONS.map((k) => [k, raw.sections[k] && ativos[k]])) as SecoesAtivas
  if (!PREMIUM_SECTIONS.some((k) => sections[k])) return PREMIUM_SITE_OFF
  return {
    sections,
    mcmv: sections.mcmv ? raw.mcmv : PREMIUM_SITE_OFF.mcmv,
    aboutTeaser: sections.aboutTeaser ? raw.aboutTeaser : PREMIUM_SITE_OFF.aboutTeaser,
    googleReviewUrl: sections.reviews ? raw.googleReviewUrl : null,
  }
}

/**
 * A página do MCMV pode ir ao ar? Seção ligada, ao menos uma faixa e a data de
 * conferência. Sem data, o visitante não tem como saber se o valor é deste ano
 * — e valor velho de programa habitacional é promessa falsa.
 */
export function mcmvPublicavel(p: PremiumSite | null | undefined): boolean {
  return Boolean(p?.sections.mcmv && p.mcmv.checkedOn && p.mcmv.faixas.length)
}

/** A chamada do corretor tem o mínimo para não sair vazia? */
export function teaserPublicavel(p: PremiumSite | null | undefined): boolean {
  return Boolean(p?.sections.aboutTeaser && p.aboutTeaser.name && p.aboutTeaser.text)
}

export const MCMV_PATH = '/minha-casa-minha-vida'

/** Página oficial do programa, citada junto das faixas. */
export const MCMV_FONTE_OFICIAL = 'https://www.gov.br/cidades/pt-br/assuntos/habitacao/minha-casa-minha-vida'
