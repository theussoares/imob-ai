import { SITE_SECTIONS, type SiteSection, type SiteSections } from '../models/site-sections'

/**
 * Normaliza `tenants.site_sections` (jsonb sem CHECK). Só `true` de verdade liga:
 * `"true"` ou `1` gravados à mão no SQL Editor não podem trocar o desenho do
 * site de ninguém. Chave fora da lista some.
 */
export function sanitizeSiteSections(raw: unknown): SiteSections {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  return Object.fromEntries(SITE_SECTIONS.map((k) => [k, o[k] === true])) as SiteSections
}

/** Nada ligado: o site de antes da fase 3. */
export const SITE_SECTIONS_OFF: SiteSections = sanitizeSiteSections({})

/** As seções que o cliente ligou no /gestao (o recurso pode ou não valer). */
export function secoesDoSiteLigadas(s: SiteSections): SiteSection[] {
  return SITE_SECTIONS.filter((k) => s[k])
}

/**
 * Valor efetivo: ligada no /gestao E liberada pela plataforma.
 *
 * Colapsado no payload, como `portalEnabled` e `premiumEfetivo`: "liberada mas
 * desligada" é informação comercial e fica indistinguível de "não liberada".
 */
export function secoesDoSiteEfetivas(raw: SiteSections, liberadas: SiteSections): SiteSections {
  return Object.fromEntries(SITE_SECTIONS.map((k) => [k, raw[k] && liberadas[k]])) as SiteSections
}

/**
 * O que o /gestao grava: só mexe nas seções liberadas e preserva o resto.
 *
 * Gravar `false` numa seção que a plataforma ainda não liberou apagaria uma
 * escolha anterior do cliente (feita quando ela estava liberada); gravar `true`
 * nela deixaria uma seção "armada" que entraria no ar sozinha no dia em que
 * alguém liberasse o recurso, sem o cliente ter visto o interruptor.
 */
export function gravarSecoesDoSite(atual: SiteSections, pedido: unknown, liberadas: SiteSections): SiteSections {
  const novo = sanitizeSiteSections(pedido)
  return Object.fromEntries(SITE_SECTIONS.map((k) => [k, liberadas[k] ? novo[k] : atual[k]])) as SiteSections
}
