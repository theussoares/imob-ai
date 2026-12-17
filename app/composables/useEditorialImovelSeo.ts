import type { Property } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { propertyJsonLd } from '~~/shared/utils/property-jsonld'
import { propertyPath } from '~~/shared/utils/property-url'
import { propertyTitle } from '~~/shared/utils/property-title'
import { propertyOgUrl } from '~~/shared/utils/og-image'
import { allCategories, categoryLabel, categorySlug } from '~~/shared/utils/category'

/**
 * SEO da ficha ATIVA do imóvel para o layout Editorial.
 *
 * ⚠️ Cópia do bloco de head do `ImovelAtivo`, e é a única exceção ao acordo "a
 * página é dona do SEO". O acordo supõe que a página monta o head, mas na ficha
 * quem monta é o próprio `ImovelAtivo` (a página só busca o imóvel, decide o
 * 410 e o 301). Trocar de layout sem refazer isto tiraria `<title>`, canônico,
 * JSON-LD de `RealEstateListing`/`BreadcrumbList` e o cartão de compartilhamento
 * de TODA ficha de quem escolhesse o Editorial — a indexação mudaria com o
 * layout, justamente o que o acordo existe para impedir.
 *
 * Alternativa descartada: extrair o bloco para um composable e fazer o
 * `ImovelAtivo` usá-lo. É a solução certa (uma cópia só), mas altera um
 * componente da Vitrine, o que o acordo proíbe a este PR. Fica registrado no PR
 * para o orquestrador decidir; quando o `ImovelAtivo` passar a usar um
 * composable, este arquivo vira uma linha ou some.
 *
 * Se esta cópia divergir do original, o Editorial indexa diferente da Vitrine.
 * Mudou o head do `ImovelAtivo`? Mude aqui.
 */
export function useEditorialImovelSeo(p: Property) {
  const tenant = useTenant()
  const url = useRequestURL({ xForwardedHost: true, xForwardedProto: true })
  const isRent = p.purpose === 'aluguel'
  const canonical = `${url.origin}${propertyPath(p)}`
  const locality = [p.neighborhood, p.city].filter(Boolean).join(', ')
  const priceLabel = formatBRL(p.price) + (isRent ? '/mês' : '')

  const pretensao = allCategories().find((c) => c.type === null && c.purpose === p.purpose)!
  const crumbMeio = { label: categoryLabel(pretensao), href: `/imoveis/${categorySlug(pretensao)}` }

  useSeoMeta({
    title: propertyTitle(p),
    description:
      p.description ||
      `${PROPERTY_TYPE_LABELS[p.type]} ${isRent ? 'para alugar' : 'à venda'}${locality ? ' em ' + locality : ''}. ${priceLabel}.`,
    ogTitle: `${propertyTitle(p)} — ${priceLabel}`,
    ogDescription: p.description || undefined,
    ogType: 'website',
    twitterCard: 'summary_large_image',
  })

  useOgCard(() => ({
    url: propertyOgUrl(url.origin, p.code, p.images[0]?.url),
    alt: propertyTitle(p),
  }))

  const jsonLd = computed(() => [
    propertyJsonLd(p, { tenantName: tenant.value?.name, canonical }),
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Início', item: url.origin + '/' },
        { '@type': 'ListItem', position: 2, name: crumbMeio.label, item: url.origin + crumbMeio.href },
        { '@type': 'ListItem', position: 3, name: p.title, item: canonical },
      ],
    },
  ])

  useHead(() => ({
    link: [{ rel: 'canonical', href: canonical }],
    script: jsonLd.value.map((node) => ({ type: 'application/ld+json', innerHTML: JSON.stringify(node) })),
  }))

  return { crumbMeio, locality }
}
