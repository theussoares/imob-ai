import type { Ref } from 'vue'
import type { PropertyCard, PropertyType, PropertyPurpose } from '~~/shared/models/property'
import { quartosEfetivos } from '~~/shared/utils/quartos'
import { slugify } from '~~/shared/utils/property-url'

export type SortKey = 'rel' | 'menor' | 'maior' | 'area'

export interface CatalogFilters {
  purpose: PropertyPurpose
  q: string
  type: '' | PropertyType
  bedrooms: number
  maxPrice: number
  sort: SortKey
  /** Seletor de bairro (seção "busca por bairro"); vazio = todos. */
  neighborhood: string
}

function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function createCatalogFilters(): CatalogFilters {
  return { purpose: 'venda', q: '', type: '', bedrooms: 0, maxPrice: 0, sort: 'rel', neighborhood: '' }
}

/**
 * Filtro/ordenação 100% em memória sobre a lista já carregada — nenhuma
 * requisição extra é feita ao interagir com os filtros.
 */
export function useCatalog(properties: Ref<PropertyCard[]>, filters: CatalogFilters) {
  const filtered = computed(() => {
    let list = properties.value.filter((p) => p.purpose === filters.purpose)

    // Sem acento dos dois lados: no celular quase ninguém digita "Três", e o
    // acervo tem o mesmo bairro gravado com e sem acento — "tres lagoas" não
    // achava "Três Lagoas", e a pastilha "Nova Três Lagoas" não achava os
    // imóveis gravados como "Nova Tres Lagoas".
    const term = semAcento(filters.q.trim())
    if (term) {
      list = list.filter((p) =>
        semAcento(`${p.neighborhood ?? ''} ${p.city ?? ''} ${p.title} ${p.code}`).includes(term),
      )
    }
    const bairro = slugify(filters.neighborhood || '')
    if (bairro) list = list.filter((p) => !!p.neighborhood && slugify(p.neighborhood) === bairro)
    if (filters.type) list = list.filter((p) => p.type === filters.type)
    if (filters.bedrooms) list = list.filter((p) => quartosEfetivos(p) >= filters.bedrooms)
    if (filters.maxPrice) list = list.filter((p) => p.price <= filters.maxPrice)

    const arr = [...list]
    if (filters.sort === 'menor') arr.sort((a, b) => a.price - b.price)
    else if (filters.sort === 'maior') arr.sort((a, b) => b.price - a.price)
    else if (filters.sort === 'area') arr.sort((a, b) => b.area - a.area)
    else arr.sort((a, b) => Number(b.featured) - Number(a.featured))
    return arr
  })

  function reset() {
    filters.q = ''
    filters.type = ''
    filters.bedrooms = 0
    filters.maxPrice = 0
    filters.neighborhood = ''
    filters.sort = 'rel'
  }

  return { filtered, reset }
}
