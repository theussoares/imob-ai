import type { Property } from '~~/shared/models/property'

/** Imóvel público mínimo e válido; cada teste sobrescreve só o que importa. */
export function imovelPublico(over: Partial<Property> = {}): Property {
  return {
    id: 'p1',
    tenantId: 't1',
    code: 'VD-102',
    title: 'CASA ALTO PADRAO JARDIM DOS IPES',
    type: 'casa',
    purpose: 'venda',
    price: 995000,
    neighborhood: 'Jardim dos Ipês',
    city: 'Três Lagoas',
    state: 'MS',
    bedrooms: 3,
    suites: 1,
    bathrooms: 2,
    parking: 2,
    area: 304.85,
    highStandard: false,
    description: null,
    features: [],
    status: 'active',
    featured: false,
    images: [],
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    ...over,
  }
}
