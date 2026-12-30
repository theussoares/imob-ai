/**
 * Layout da vitrine — fonte única da lista e dos rótulos.
 * Ver docs/superpowers/specs/2026-12-16-layouts-vitrine-design.md e
 * docs/superpowers/specs/2026-12-17-layouts-vitrine-base-design.md.
 *
 * Eixo separado do tema (`site-theme.ts`): o tema troca a pele (fonte, raio,
 * card), o layout troca a estrutura (ordem e forma das seções, cabeçalho,
 * rodapé, ficha do imóvel). Misturar os dois num enum só faria 4×3
 * combinações viverem numa lista que ninguém consegue revisar.
 *
 * Sem acento nas chaves: vão para o banco, para a query `?layout=` e para o
 * atributo `data-layout` do `<html>`.
 */

import type { PropertyCard } from '~~/shared/models/property'
import type { PropertyCategory } from '~~/shared/utils/category'

export const SITE_LAYOUTS = ['vitrine', 'editorial', 'portal'] as const
export type SiteLayout = (typeof SITE_LAYOUTS)[number]

export const SITE_LAYOUT_LABELS: Record<SiteLayout, string> = {
  vitrine: 'Vitrine',
  editorial: 'Editorial',
  portal: 'Portal',
}

/** O que cada layout é, em uma linha — o nome sozinho não diz para quem serve. */
export const SITE_LAYOUT_RESUMO: Record<SiteLayout, string> = {
  vitrine: 'Busca e grade de imóveis logo de cara. Leve e direto.',
  editorial: 'Capa em tela cheia e destaques grandes: a casa e o bairro contam a história.',
  portal: 'Busca na primeira dobra, filtros sempre à mão e bairros com contagem.',
}

/** `vitrine` é o site de antes dos layouts — padrão da coluna e de qualquer valor inválido. */
export const DEFAULT_SITE_LAYOUT: SiteLayout = 'vitrine'

/**
 * Layouts que o site de produção pode mostrar e o painel pode oferecer.
 *
 * Existe porque a coluna nasce antes das telas: Editorial e Portal são feitos
 * em PRs separados depois desta base, e develop e produção dividem o banco. Sem
 * esta trava, um `site_layout = 'portal'` gravado antes da hora mostraria a um
 * cliente real uma tela pela metade. Com ela, o site cai na Vitrine até o PR do
 * layout virar a chave para `true` — uma linha por layout, para os dois PRs não
 * brigarem pelo mesmo trecho.
 *
 * Fora de produção, `?layout=` ignora esta trava (ver `useSiteLayout`): é como
 * o layout em construção é visto antes de pronto.
 */
export const SITE_LAYOUT_PRONTO: Record<SiteLayout, boolean> = {
  vitrine: true,
  editorial: true,
  portal: true,
}

/**
 * Normaliza o que veio do banco, do formulário ou da query.
 *
 * Mesmo raciocínio do `temaValido`: o `check` do Postgres não basta, porque
 * `tenants` aceita UPDATE direto pelo PostgREST e escrita manual já contornou
 * constraint neste repositório. O valor vira atributo no `<html>` — fora da
 * lista cai na Vitrine, nunca num atributo com texto arbitrário.
 */
export function layoutValido(v: unknown): SiteLayout {
  return (SITE_LAYOUTS as readonly unknown[]).includes(v) ? (v as SiteLayout) : DEFAULT_SITE_LAYOUT
}

/** O layout que o site de produção desenha: o escolhido, se já estiver pronto. */
export function layoutEfetivo(v: unknown): SiteLayout {
  const l = layoutValido(v)
  return SITE_LAYOUT_PRONTO[l] ? l : DEFAULT_SITE_LAYOUT
}

/**
 * O layout pedido em `?layout=` que esta requisição aceita, ou `null` (vale o salvo).
 *
 * Fora de produção (`emConstrucao`) aceita qualquer válido: é como um layout em
 * obra é revisado. Em produção, só os PRONTOS: é a prévia que o cliente abre de
 * Configurações, no gestão, antes de aplicar. Um layout em obra exposto por URL
 * pública mostraria tela inacabada a quem descobrisse o parâmetro.
 *
 * Valor fora da lista vira `null`, e não Vitrine: `?layout=xyz` num site que
 * está no Editorial não pode trocá-lo de cara.
 */
export function layoutDaPrevia(q: unknown, emConstrucao: boolean): SiteLayout | null {
  if (typeof q !== 'string' || !(SITE_LAYOUTS as readonly string[]).includes(q)) return null
  const l = q as SiteLayout
  return emConstrucao || SITE_LAYOUT_PRONTO[l] ? l : null
}


/**
 * O que a página de listagem (categoria `/imoveis/[categoria]` ou bairro
 * `/imoveis/bairro/[bairro]`) entrega ao componente de busca de cada layout.
 *
 * A PÁGINA continua dona do que o robô lê — `<title>`, description, canônico,
 * JSON-LD, 404/noindex do piso de conteúdo. O layout só desenha. Assim trocar
 * de layout nunca muda a indexação de um cliente, e os dois layouts novos não
 * reimplementam (e divergem) a regra de SEO que já está madura nas páginas.
 */
export interface ListagemDoLayout {
  /** Os imóveis da página, antes de qualquer filtro de tela. */
  itens: PropertyCard[]
  /** Categoria da rota; `null` na página de bairro. */
  categoria: PropertyCategory | null
  /** Bairro da rota (rótulo legível); `null` na página de categoria. */
  bairro: string | null
  /** `<h1>` já resolvido (texto próprio do cliente ou o padrão). */
  titulo: string
  /** Parágrafos de abertura próprios do cliente; vazio = o layout escreve o seu. */
  intro: string[]
  /**
   * Prefixo único da página para `useState` (filtros, lotes): voltar de um
   * imóvel precisa reencontrar a lista como estava, e "Casas à venda" não pode
   * herdar o filtro de "Apartamentos à venda".
   */
  chave: string
}
