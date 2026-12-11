import type { PropertyPurpose } from '~~/shared/models/property'
import type { PropertyType } from '~~/shared/models/property-type'
import { allCategories, categoryLabel, categorySlug, qualifyingCategories } from './category'
import { qualifyingNeighborhoods } from './neighborhood'
import { slugify } from './property-url'

export interface DegrauDaTrilha {
  label: string
  href: string
}

export interface TrilhaDoImovel {
  categoria: DegrauDaTrilha
  bairro: DegrauDaTrilha | null
}

type Item = { type: PropertyType; purpose: PropertyPurpose; neighborhood?: string | null }

/**
 * Trilha do imóvel: Início › tipo (ou pretensão) › bairro › imóvel.
 *
 * O degrau de tipo ("Casas à venda") e o de bairro só entram quando a página
 * deles EXISTE (piso de inventário): link de trilha para um 404 é pior que
 * trilha curta. A pretensão ("Imóveis à venda") responde 200 sempre, por isso
 * é o degrau de reserva.
 *
 * Antes a trilha parava na pretensão porque decidir os outros degraus exigia o
 * catálogo no SSR da página do imóvel. Agora quem decide é o servidor, sobre o
 * cache de cards que já existe (`/api/properties/[code]/trilha`).
 */
export function trilhaDoImovel(p: Item, catalogo: Item[]): TrilhaDoImovel {
  const porTipo = qualifyingCategories(catalogo).find((c) => c.type === p.type && c.purpose === p.purpose)
  const cat = porTipo ?? allCategories().find((c) => c.type === null && c.purpose === p.purpose)!

  const slug = p.neighborhood ? slugify(p.neighborhood) : ''
  const grupo = slug ? qualifyingNeighborhoods(catalogo).find((g) => g.slug === slug) : undefined

  return {
    categoria: { label: categoryLabel(cat), href: `/imoveis/${categorySlug(cat)}` },
    bairro: grupo ? { label: grupo.label, href: `/imoveis/bairro/${grupo.slug}` } : null,
  }
}
