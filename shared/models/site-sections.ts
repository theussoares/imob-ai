/**
 * Seções opcionais do site liberadas POR CLIENTE pela plataforma.
 *
 * Recorte da "fase 3" da branch `claude/olmi-imoveis-seo-ui-4xohfo`: só as duas
 * seções dos destaques. Mantém os mesmos nomes de seção e de chave do banco
 * (`destaques_editoriais`, `tour_fotos`) para que a branch grande, quando
 * entrar, encontre o que já está em produção em vez de duplicar.
 *
 * Sem interruptor do cliente no /gestao, de propósito: a plataforma liga por
 * SQL (uma linha em `tenant_features`) e o site muda. É o que a regra de
 * "recurso novo atrás de flag, só a demo vê" pede, e evita uma coluna e uma
 * tela para algo que ainda vai ser avaliado. A coluna `tenants.site_sections`
 * da branch grande acrescenta o interruptor do cliente depois, sem quebrar isto.
 *
 * Nada ligado = o site exatamente como era: nenhuma seção remove o caminho
 * antigo, só o substitui enquanto está ligada.
 */
export const SITE_SECTIONS = ['editorialFeatured', 'hoverTour'] as const
export type SiteSection = (typeof SITE_SECTIONS)[number]

/** Chave do banco em português, como as demais de `tenant_features`. */
export const SITE_SECTION_FEATURE = {
  editorialFeatured: 'destaques_editoriais',
  hoverTour: 'tour_fotos',
} as const satisfies Record<SiteSection, string>

export type SiteSectionFeature = (typeof SITE_SECTION_FEATURE)[SiteSection]

/** Valor EFETIVO no payload público: a plataforma liberou o recurso. */
export type SiteSections = Record<SiteSection, boolean>
