/**
 * Seções do pacote premium do site, cada uma com interruptor próprio em
 * `tenants.premium_site.sections`.
 *
 * O interruptor é conteúdo, não cobrança: quem decide se a imobiliária TEM o
 * pacote é `tenant_features` (`premium`). O payload público já chega com as
 * seções desligadas quando o recurso não vale — ver `comLinksEfetivos`.
 */
export const PREMIUM_SECTIONS = ['mcmv', 'reviews', 'aboutTeaser', 'areaGuides'] as const
export type PremiumSection = (typeof PREMIUM_SECTIONS)[number]

export const PREMIUM_SECTION_LABELS: Record<PremiumSection, string> = {
  mcmv: 'Página Minha Casa Minha Vida',
  reviews: 'Avaliações de clientes (home e Quem somos)',
  aboutTeaser: 'Chamada do corretor na home',
  areaGuides: 'Guia de bairro e categoria (gerado da carteira)',
}

/** Uma faixa do programa, como a imobiliária conferiu. Texto livre: as regras mudam por portaria. */
export interface McmvFaixa {
  name: string
  income: string
  conditions: string
}

export interface FaqItem {
  question: string
  answer: string
}

export interface McmvPage {
  intro: string
  faixas: McmvFaixa[]
  /** Data em que as faixas foram conferidas (YYYY-MM-DD). Sem ela a página não sai. */
  checkedOn: string | null
  faq: FaqItem[]
}

/** Chamada do corretor na home: quem atende, com link para o Quem somos. */
export interface AboutTeaser {
  photoUrl: string | null
  name: string
  role: string
  /** CRECI da pessoa (o do tenant pode ser o da empresa, CRECI-J). Vazio cai no do tenant. */
  creci: string
  text: string
}

export interface PremiumSite {
  sections: Record<PremiumSection, boolean>
  mcmv: McmvPage
  aboutTeaser: AboutTeaser
  /** Link "escrever uma avaliação" do Perfil da Empresa no Google (https). */
  googleReviewUrl: string | null
}
