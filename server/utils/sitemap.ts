import { MCMV_PATH, mcmvPublicavel } from '~~/shared/utils/premium-site'
import type { Property } from '~~/shared/models/property'
import type { Tenant } from '~~/shared/models/tenant'
import { qualifyingCategories, categorySlug, propertiesInCategory } from '~~/shared/utils/category'
import { qualifyingNeighborhoods, propertiesInNeighborhood } from '~~/shared/utils/neighborhood'
import { propertyPath } from '~~/shared/utils/property-url'

export interface SitemapUrl {
  loc: string
  lastmod?: string | undefined
  priority: string
}

/**
 * Data da última mudança de uma página gerada do catálogo: o `updated_at` mais
 * novo entre os imóveis dela. Imóvel novo, preço trocado ou foto nova mudam a
 * listagem, e é isso que o Google precisa saber.
 *
 * Descartado: a hora do pedido. Ela muda a cada leitura, e um `lastmod` que
 * sempre diz "agora" ensina o Google a ignorar o campo no site inteiro.
 * Imóvel saindo da lista (vendido) não aparece aqui: o custo aceito é um
 * `lastmod` um pouco antigo até a próxima edição do bairro.
 */
function ultimaMudanca(itens: { updatedAt?: string | null }[]): string | undefined {
  let maior = ''
  for (const i of itens) if (i.updatedAt && i.updatedAt > maior) maior = i.updatedAt
  return maior || undefined
}

/**
 * As URLs do sitemap de um tenant. Separado da rota para ter teste: a rota é
 * `defineEventHandler`, que não roda fora do Nitro.
 */
export function sitemapUrls(origin: string, tenant: Pick<Tenant, 'aboutEnabled' | 'premiumSite'>, list: Property[]): SitemapUrl[] {
  // Categorias entram antes dos imóveis: são páginas de nível intermediário e
  // só existem quando passam do piso de conteúdo — a mesma regra da página, pra
  // não publicar no sitemap URL que responde 404.
  const categories = qualifyingCategories(list).map((c) => ({
    loc: `${origin}/imoveis/${categorySlug(c)}`,
    lastmod: ultimaMudanca(propertiesInCategory(list, c)),
    priority: '0.9',
  }))

  // Mesma regra de piso das categorias: só entra bairro com imóveis suficientes.
  const neighborhoods = qualifyingNeighborhoods(list).map((h) => ({
    loc: `${origin}/imoveis/bairro/${h.slug}`,
    lastmod: ultimaMudanca(propertiesInNeighborhood(list, h.slug)),
    priority: '0.9',
  }))

  // Páginas fixas. `/quem-somos` só quando responde 200 (recurso contratado E
  // ligado: `aboutEnabled` já chega efetivo do middleware), senão o sitemap
  // anunciaria um 404. `/privacidade` entra sempre: o Google já a indexava fora
  // do sitemap (auditoria de 11/12), e é a página que diz que o site não grava
  // cookie. Sem `lastmod`: o deploy não muda o conteúdo delas.
  const fixas = [
    { loc: `${origin}/quero-vender`, priority: '0.9' },
    ...(tenant.aboutEnabled ? [{ loc: `${origin}/quem-somos`, priority: '0.8' }] : []),
    // Mesma regra da página (seção ligada, faixa e data), senão um 404 no sitemap.
    // `lastmod` é a data em que as faixas foram conferidas: é o que muda nela.
    ...(mcmvPublicavel(tenant.premiumSite)
      ? [{ loc: `${origin}${MCMV_PATH}`, lastmod: tenant.premiumSite.mcmv.checkedOn ?? undefined, priority: '0.9' }]
      : []),
    { loc: `${origin}/privacidade`, priority: '0.3' },
  ]
  return [
    { loc: `${origin}/`, lastmod: ultimaMudanca(list), priority: '1.0' },
    // Páginas de conteúdo próprio, não geradas a partir do catálogo: entram
    // sempre, sem piso de conteúdo, porque não dependem de haver imóvel.
    ...fixas,
    ...categories,
    ...neighborhoods,
    ...list.map((p) => ({
      loc: `${origin}${propertyPath(p)}`,
      lastmod: p.updatedAt,
      priority: '0.8',
    })),
  ]
}

export function sitemapXml(urls: SitemapUrl[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls
      .map(
        (u) =>
          `  <url><loc>${u.loc}</loc>` +
          (u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString()}</lastmod>` : '') +
          `<priority>${u.priority}</priority></url>`,
      )
      .join('\n') +
    `\n</urlset>\n`
  )
}
