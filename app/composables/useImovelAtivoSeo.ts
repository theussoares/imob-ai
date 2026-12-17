import type { Property } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { propertyJsonLd } from '~~/shared/utils/property-jsonld'
import { propertyPath } from '~~/shared/utils/property-url'
import { propertyTitle } from '~~/shared/utils/property-title'
import { propertyOgUrl } from '~~/shared/utils/og-image'
import { trilhaDoImovel } from '~~/shared/utils/property-trilha'

/**
 * SEO da ficha do imóvel ATIVO: title, description, OG, canônico e JSON-LD
 * (o do imóvel e o BreadcrumbList).
 *
 * Morava dentro do `ImovelAtivo.vue`. Com os layouts, a ficha ativa passou a
 * ter três desenhos, e o SEO dentro do desenho obrigaria cada layout a copiar
 * o bloco — o Portal chegou a copiar, e duas cópias divergem na primeira
 * mudança. Chamado pela página `[slug]/[codigo].vue`, uma vez, qualquer que
 * seja o layout: trocar de layout não muda o que o robô lê.
 *
 * Só para o imóvel ativo. O encerrado (410) tem o próprio `noindex`.
 */
export function useImovelAtivoSeo(p: Property) {
  const tenant = useTenant()
  const url = useRequestURL({ xForwardedHost: true, xForwardedProto: true })
  const canonical = `${url.origin}${propertyPath(p)}`
  const isRent = p.purpose === 'aluguel'
  // Localidade sem "null": neighborhood e city são opcionais no modelo.
  const locality = [p.neighborhood, p.city].filter(Boolean).join(', ')
  const priceLabel = formatBRL(p.price) + (isRent ? '/mês' : '')
  const meio = trilhaDoImovel(p)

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

  // A capa NÃO é anunciada direto do Storage: ela está em WebP (formato que o
  // WhatsApp não renderiza em preview) e na proporção original da foto. A rota /og
  // devolve a mesma capa em JPEG 1200×630 — ver shared/utils/og-image.ts.
  useOgCard(() => ({
    url: propertyOgUrl(url.origin, p.code, p.images[0]?.url),
    alt: propertyTitle(p),
  }))

  // Sobrescreve o canonical global do app.vue (que usa route.path, sensível a
  // maiúsculas) pelo normalizado com o código do banco.
  useHead(() => ({
    link: [{ rel: 'canonical', href: canonical }],
  }))

  useHead(() => ({
    script: [
      propertyJsonLd(p, { tenantName: tenant.value?.name, canonical }),
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Início', item: url.origin + '/' },
          { '@type': 'ListItem', position: 2, name: meio.label, item: url.origin + meio.href },
          { '@type': 'ListItem', position: 3, name: p.title, item: canonical },
        ],
      },
    ].map((node) => ({ type: 'application/ld+json', innerHTML: JSON.stringify(node) })),
  }))
}
