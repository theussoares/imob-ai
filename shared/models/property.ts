import type { Broker, PublicBroker } from './broker'

// O tipo de imóvel mora no próprio arquivo, com tudo que se sabe sobre ele
// (rótulo, plural, slug, se tem quartos, valor do portal). Reexportado aqui para
// que os imports existentes continuem funcionando.
export {
  PROPERTY_TYPE_REGISTRY,
  PROPERTY_TYPES,
  PROPERTY_TYPE_LABELS,
  temQuartos,
} from './property-type'
export type { PropertyType, PropertyTypeInfo } from './property-type'
import type { PropertyType } from './property-type'
export type PropertyPurpose = 'venda' | 'aluguel'
export type PropertyStatus = 'active' | 'sold' | 'rented' | 'draft'

export interface PropertyImage {
  id: string
  url: string
  /** Derivada de 640px (WebP) para srcset; null em imagens antigas ou por URL externa. */
  urlSm: string | null
  alt: string | null
  position: number
  isCover: boolean
}

/** Modelo de domínio de um imóvel (camelCase), consumido por site e painel. */
export interface Property {
  id: string
  tenantId: string
  code: string
  title: string
  type: PropertyType
  purpose: PropertyPurpose
  price: number
  neighborhood: string | null
  city: string | null
  state: string | null
  bedrooms: number
  suites: number
  bathrooms: number
  parking: number
  area: number
  highStandard: boolean
  description: string | null
  features: string[]
  status: PropertyStatus
  featured: boolean
  /** Aceita financiamento pelo Minha Casa Minha Vida (0073). Público: é o que a página do programa lista. */
  acceptsMcmv?: boolean
  images: PropertyImage[]
  createdAt: string
  updatedAt: string
  /**
   * Quem editou por último. Só vem nas leituras do painel — o catálogo público
   * não tem por que saber, e a coluna não é exposta ao papel `anon`.
   */
  updatedBy?: string | null
  // Campos privados (somente painel/admin) — nunca expostos no site público.
  location?: string | null
  /**
   * Endereço estruturado, também interno. Existe por causa dos portais: o
   * VRSync recusa anúncio sem CEP e rua, e `location` é texto livre. O feed
   * manda, o portal mostra só o bairro. Ver 0058.
   */
  addressZip?: string | null
  addressStreet?: string | null
  addressNumber?: string | null
  brokerId?: string | null
  broker?: Broker | null
  /**
   * Captador para a página do imóvel — só o recorte público (sem telefone nem
   * e-mail). Só o detalhe preenche; o WhatsApp do site é sempre o da imobiliária.
   */
  capturedBy?: PublicBroker | null
  ownerName?: string | null
  ownerPhone?: string | null
}

/** Estados em que o imóvel não está mais à venda/aluguel e a página responde 410. */
export type PropertyEncerradoStatus = 'sold' | 'rented' | 'draft'

/**
 * O que a página de um imóvel encerrado pode mostrar. Sem preço, título,
 * descrição e fotos: o valor de um negócio fechado não é dado de vitrine, e
 * rascunho nunca foi publicado. Tipo e localização são `null` no rascunho.
 */
export interface PropertyEncerrado {
  code: string
  status: PropertyEncerradoStatus
  /** `null` no rascunho: venda ou aluguel de um imóvel não publicado não é dado público. */
  purpose: PropertyPurpose | null
  type: PropertyType | null
  bedrooms: number | null
  neighborhood: string | null
  city: string | null
}

/**
 * Subconjunto de Property servido na listagem do catálogo. Só o que o card
 * realmente usa (inclusive pra filtrar e ordenar) + a imagem de capa — o modelo
 * completo carrega description, features e TODAS as imagens de cada imóvel, o que
 * multiplicava o payload da home por ~2,7.
 */
export interface PropertyCard {
  id: string
  code: string
  title: string
  type: PropertyType
  purpose: PropertyPurpose
  price: number
  neighborhood: string | null
  city: string | null
  bedrooms: number
  suites: number
  bathrooms: number
  parking: number
  area: number
  highStandard: boolean
  featured: boolean
  /** Ver `Property.acceptsMcmv`. */
  acceptsMcmv?: boolean
  /**
   * Captação com contrato de exclusividade. Opcional enquanto a coluna não
   * existe: por ora só o mock (`/mock/destaques`) preenche.
   */
  exclusive?: boolean
  /**
   * Para o selo "Novo" (ver `isNovo`). Opcional enquanto o select do catálogo
   * não traz `created_at`; por ora só o mock preenche.
   */
  createdAt?: string
  /**
   * Até 5 fotos (capa sempre em [0]) para o carrossel do card — ver
   * `IMAGES_PER_CARD`. `CardPhoto`, não `PropertyImage`: o endpoint entrega a
   * foto completa, mas o card só lê o endereço, e as páginas enxugam antes de
   * irem para o payload (ver `app/composables/useCatalogCards.ts`).
   */
  images: CardPhoto[]
}

/**
 * O que o card de catálogo lê de cada foto: um endereço, e na capa as duas
 * derivadas (`url` 1600px vira imagem de compartilhamento via `homeOgImage`;
 * `urlSm` 640px é o que o card mostra). Qualquer campo a mais aqui volta a
 * inflar o payload da home — `id`, `alt`, `position` e `isCover` eram 27% dele.
 */
export interface CardPhoto {
  url: string
  urlSm?: string | null
}

/** Payload de imagem enviado pelo painel ao criar/editar um imóvel. */
export interface PropertyImageInput {
  url: string
  urlSm?: string | null
  alt?: string | null
  position?: number
  isCover?: boolean
}

/** Payload de criação/edição de imóvel (vindo do formulário do painel). */
export interface PropertyInput {
  code: string
  title: string
  type: PropertyType
  purpose: PropertyPurpose
  price: number
  neighborhood?: string | null
  city?: string | null
  state?: string | null
  bedrooms?: number
  suites?: number
  bathrooms?: number
  parking?: number
  area?: number
  highStandard?: boolean
  description?: string | null
  features?: string[]
  status?: PropertyStatus
  featured?: boolean
  /** Ausente = não mexe (o PUT parcial não pode desmarcar sem querer). */
  acceptsMcmv?: boolean
  images?: PropertyImageInput[]
  // Campos privados (admin)
  location?: string | null
  addressZip?: string | null
  addressStreet?: string | null
  addressNumber?: string | null
  brokerId?: string | null
  ownerName?: string | null
  ownerPhone?: string | null
}

export const PROPERTY_STATUSES: PropertyStatus[] = ['active', 'draft', 'sold', 'rented']

export const PROPERTY_STATUS_LABELS: Record<PropertyStatus, string> = {
  active: 'Publicado',
  draft: 'Rascunho',
  sold: 'Vendido',
  rented: 'Alugado',
}
