/**
 * Seções opcionais do site (fase 3). Mesmo arranjo das seções premium: a
 * plataforma libera cada uma por cliente (`SITE_SECTION_FEATURE`, uma linha em
 * `tenant_features`) e o cliente liga e desliga as liberadas no /gestao
 * (`tenants.site_sections`). O payload público leva o valor efetivo.
 *
 * Não confundir com `site-theme.ts` (tema da vitrine: paleta e cabeçalho). O
 * tema muda a aparência do que já existe; estas seções trocam ou acrescentam
 * pedaços da página.
 *
 * Todas desligadas = o site exatamente como era antes da fase 3: nenhuma seção
 * remove o caminho antigo, só o substitui enquanto está ligada.
 */
export const SITE_SECTIONS = [
  'floatingHeader',
  'fullHero',
  'statsBand',
  'editorialFeatured',
  'neighborhoodSearch',
  'hoverTour',
  'contactForm',
  'richFooter',
] as const
export type SiteSection = (typeof SITE_SECTIONS)[number]

/** Chave do banco em português, como as demais de `tenant_features`. */
export const SITE_SECTION_FEATURE = {
  floatingHeader: 'header_flutuante',
  fullHero: 'hero_tela_cheia',
  statsBand: 'faixa_numeros',
  editorialFeatured: 'destaques_editoriais',
  neighborhoodSearch: 'busca_bairro',
  hoverTour: 'tour_fotos',
  contactForm: 'atendimento_form',
  richFooter: 'rodape_completo',
} as const satisfies Record<SiteSection, string>

export type SiteSectionFeature = (typeof SITE_SECTION_FEATURE)[SiteSection]

export const SITE_SECTION_LABELS: Record<SiteSection, string> = {
  floatingHeader: 'Cabeçalho flutuante com menu completo',
  fullHero: 'Capa em tela cheia com busca e números',
  statsBand: 'Faixa de números da carteira',
  editorialFeatured: 'Destaques em cartões grandes',
  neighborhoodSearch: 'Busca com seletor de bairro',
  hoverTour: 'Tour de fotos ao passar o mouse no card',
  contactForm: 'Formulário de atendimento completo',
  richFooter: 'Rodapé com avaliações e área do corretor',
}

/** Uma linha do que muda no site, para quem liga sem ter visto a seção antes. */
export const SITE_SECTION_HINTS: Record<SiteSection, string> = {
  floatingHeader: 'Menu Início, Comprar, Alugar, Sobre e Contato, com botão de WhatsApp.',
  fullHero: 'A foto de capa ocupa a primeira tela, com botões para venda e aluguel e os números da carteira.',
  statsBand: 'À venda, para alugar, bairros atendidos e alto padrão, contados da carteira.',
  editorialFeatured: 'Os imóveis marcados como destaque em cartões grandes, no lugar do carrossel.',
  neighborhoodSearch: 'Lista de bairros na busca da home e botão para limpar os filtros.',
  hoverTour: 'No computador, as fotos do card passam sozinhas sob o mouse.',
  contactForm: 'Formulário com pretensão, tipo e bairro, ao lado de WhatsApp, endereço e horário.',
  richFooter: 'Link para avaliar no Google e entrada do painel do corretor.',
}

export type SiteSections = Record<SiteSection, boolean>
