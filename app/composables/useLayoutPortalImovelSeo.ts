import type { Property } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { propertyJsonLd } from '~~/shared/utils/property-jsonld'
import { propertyPath } from '~~/shared/utils/property-url'
import { propertyTitle } from '~~/shared/utils/property-title'
import { propertyOgUrl } from '~~/shared/utils/og-image'
import { allCategories, categoryLabel, categorySlug } from '~~/shared/utils/category'

/**
 * SEO da ficha do imóvel ativo no Portal: title, description, OG, canônico e
 * JSON-LD (Product/Offer + BreadcrumbList).
 *
 * ⚠️ DESVIO DO ACORDO ("a página é dona do SEO"), e por quê: hoje esse SEO NÃO
 * está na página `[slug]/[codigo].vue` — mora dentro do `ImovelAtivo.vue`, que
 * é justamente o que o layout substitui. Sem repeti-lo aqui, o Portal serviria
 * a ficha sem `<title>`, sem canônico e sem dados estruturados, e a troca de
 * layout derrubaria a indexação de um cliente em silêncio.
 *
 * É CÓPIA do que o `ImovelAtivo` faz (mesmas funções de `shared/utils`, mesmos
 * campos), para o HTML do robô sair igual nos dois. A solução limpa é extrair
 * este bloco para a página ou para um composable comum aos três layouts; isso
 * mexe em `ImovelAtivo.vue`/página, fora do que este PR pode tocar — fica
 * registrado no PR para o orquestrador decidir.
 */
export function useLayoutPortalImovelSeo(p: Property) {
  const tenant = useTenant()
  const url = useRequestURL({ xForwardedHost: true, xForwardedProto: true })
  const aluguel = p.purpose === 'aluguel'
  const canonical = `${url.origin}${propertyPath(p)}`
  const local = [p.neighborhood, p.city].filter(Boolean).join(', ')
  const preco = formatBRL(p.price) + (aluguel ? '/mês' : '')

  // Degrau do meio da trilha = página de PRETENSÃO (responde 200 sempre); a de
  // tipo dá 404 abaixo do piso. Mesma decisão do ImovelAtivo.
  const pretensao = allCategories().find((c) => c.type === null && c.purpose === p.purpose)!
  const trilha = { label: categoryLabel(pretensao), href: `/imoveis/${categorySlug(pretensao)}` }

  useSeoMeta({
    title: propertyTitle(p),
    description:
      p.description ||
      `${PROPERTY_TYPE_LABELS[p.type]} ${aluguel ? 'para alugar' : 'à venda'}${local ? ' em ' + local : ''}. ${preco}.`,
    ogTitle: `${propertyTitle(p)} — ${preco}`,
    ogDescription: p.description || undefined,
    ogType: 'website',
    twitterCard: 'summary_large_image',
  })

  useOgCard(() => ({ url: propertyOgUrl(url.origin, p.code, p.images[0]?.url), alt: propertyTitle(p) }))

  const jsonLd = [
    propertyJsonLd(p, { tenantName: tenant.value?.name, canonical }),
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Início', item: url.origin + '/' },
        { '@type': 'ListItem', position: 2, name: trilha.label, item: url.origin + trilha.href },
        { '@type': 'ListItem', position: 3, name: p.title, item: canonical },
      ],
    },
  ]

  useHead(() => ({
    link: [{ rel: 'canonical', href: canonical }],
    script: jsonLd.map((node) => ({ type: 'application/ld+json', innerHTML: JSON.stringify(node) })),
  }))

  return { trilha }
}
