/**
 * Seções premium do site. Cada uma é vendida avulsa — um recurso próprio em
 * `tenant_features` (`PREMIUM_SECTION_FEATURE`) — e tem, além disso, um
 * interruptor de conteúdo em `tenants.premium_site.sections`.
 *
 * O interruptor não é cobrança: quem decide se a imobiliária TEM a seção é o
 * recurso. O payload público já chega com a seção desligada (e sem o conteúdo
 * dela) quando o recurso não vale — ver `premiumEfetivo`.
 */
export const PREMIUM_SECTIONS = ['mcmv', 'reviews', 'aboutTeaser', 'areaGuides'] as const
export type PremiumSection = (typeof PREMIUM_SECTIONS)[number]

/**
 * A linha de `tenant_features` de cada seção. Chave do banco em português,
 * como `cobranca`/`vistorias`: é o que quem liga o recurso por SQL lê.
 */
export const PREMIUM_SECTION_FEATURE = {
  mcmv: 'mcmv',
  reviews: 'avaliacoes',
  aboutTeaser: 'corretor_home',
  areaGuides: 'guia_bairros',
} as const satisfies Record<PremiumSection, string>

export type PremiumFeature = (typeof PREMIUM_SECTION_FEATURE)[PremiumSection]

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
