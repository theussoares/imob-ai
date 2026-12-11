import type { Database } from '~~/shared/types/database.types'
import type { Property, PropertyCard, PropertyEncerrado, PropertyEncerradoStatus, PropertyImage, PropertyInput } from '~~/shared/models/property'
import type { Broker } from '~~/shared/models/broker'
import { displayNeighborhood } from '~~/shared/utils/neighborhood'
import { onlyDigits } from '~~/shared/utils/phone'

type PropertyRow = Database['public']['Tables']['properties']['Row']
type PropertyImageRow = Database['public']['Tables']['property_images']['Row']

/**
 * Só as colunas de imagem que os mappers realmente usam. As queries trazem as
 * imagens por embed do PostgREST selecionando exatamente estes campos (sem
 * created_at/property_id), então exigir a row completa aqui quebraria a tipagem.
 */
export type PropertyImageFields = Pick<
  PropertyImageRow,
  'id' | 'url' | 'url_sm' | 'alt' | 'position' | 'is_cover'
>
type PropertyInsert = Database['public']['Tables']['properties']['Insert']

/** Colunas públicas de properties (sem os campos internos: location, broker_id, owner_name, owner_phone). */
export type PublicPropertyRow = Pick<
  PropertyRow,
  | 'id'
  | 'tenant_id'
  | 'code'
  | 'title'
  | 'type'
  | 'purpose'
  | 'price'
  | 'neighborhood'
  | 'city'
  | 'state'
  | 'bedrooms'
  | 'suites'
  | 'bathrooms'
  | 'parking'
  | 'area'
  | 'high_standard'
  | 'description'
  | 'features'
  | 'status'
  | 'featured'
  | 'accepts_mcmv'
  | 'created_at'
  | 'updated_at'
>

export function toPropertyImageModel(row: PropertyImageFields): PropertyImage {
  return {
    id: row.id,
    url: row.url,
    urlSm: row.url_sm,
    alt: row.alt,
    position: row.position,
    isCover: row.is_cover,
  }
}

/** Converte uma row de imóvel (+ imagens) no modelo de domínio. */
export function toPropertyModel(
  row: PublicPropertyRow,
  images: PropertyImageFields[] = [],
): Property {
  const sorted = [...images].sort((a, b) => {
    if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1
    return a.position - b.position
  })
  return {
    id: row.id,
    tenantId: row.tenant_id,
    code: row.code,
    title: row.title,
    type: row.type,
    purpose: row.purpose,
    price: Number(row.price),
    // Grafia de exibição ("Mais parque" -> "Mais Parque"): o site mostrava
    // cada variação digitada do mesmo bairro. O painel desfaz isto abaixo, em
    // `toPropertyAdminModel`, para editar o valor que está gravado.
    neighborhood: row.neighborhood == null ? null : displayNeighborhood(row.neighborhood),
    city: row.city,
    state: row.state,
    bedrooms: row.bedrooms,
    suites: row.suites,
    bathrooms: row.bathrooms,
    parking: row.parking,
    area: Number(row.area),
    highStandard: row.high_standard,
    description: row.description,
    features: row.features ?? [],
    status: row.status,
    featured: row.featured,
    acceptsMcmv: row.accepts_mcmv,
    images: sorted.map(toPropertyImageModel),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Colunas mínimas para montar um card do catálogo. */
export type PublicPropertyCardRow = Pick<
  PropertyRow,
  | 'id'
  | 'code'
  | 'title'
  | 'type'
  | 'purpose'
  | 'price'
  | 'neighborhood'
  | 'city'
  | 'bedrooms'
  | 'suites'
  | 'bathrooms'
  | 'parking'
  | 'area'
  | 'high_standard'
  | 'featured'
  | 'accepts_mcmv'
>

/** Modelo enxuto do card: até algumas fotos (capa sempre em [0]) para o carrossel da listagem. */
export function toPropertyCardModel(
  row: PublicPropertyCardRow,
  imageRows: PropertyImageFields[] = [],
): PropertyCard {
  // A query já entrega ordenado (capa primeiro, depois posição) e limitado a
  // `IMAGES_PER_CARD` — o sort aqui é só uma rede de segurança para quem
  // chamar este mapper sem passar pela query pronta.
  const images = [...imageRows]
    .sort((a, b) => {
      if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1
      return a.position - b.position
    })
    .map(toPropertyImageModel)
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    type: row.type,
    purpose: row.purpose,
    price: Number(row.price),
    neighborhood: row.neighborhood == null ? null : displayNeighborhood(row.neighborhood),
    city: row.city,
    bedrooms: row.bedrooms,
    suites: row.suites,
    bathrooms: row.bathrooms,
    parking: row.parking,
    area: Number(row.area),
    highStandard: row.high_standard,
    featured: row.featured,
    acceptsMcmv: row.accepts_mcmv,
    images,
  }
}

/**
 * Modelo com os campos privados (uso interno do painel) + corretor captador.
 *
 * `updatedBy` mora AQUI, e não em `toPropertyModel`: enquanto o modelo público
 * lia a coluna quando ela aparecia na row, a garantia de não vazar o id do
 * funcionário dependia de cada query pública ter listado as colunas certas —
 * um `select('*')` numa leitura pública bastava para publicá-lo.
 */
export function toPropertyAdminModel(
  row: PropertyRow,
  images: PropertyImageFields[] = [],
  broker: Broker | null = null,
): Property {
  return {
    ...toPropertyModel(row, images),
    // Cru, sem a grafia de exibição do site: o formulário regrava o que
    // mostra, e normalizar aqui reescreveria o bairro de todo imóvel editado
    // sem ninguém ter pedido.
    neighborhood: row.neighborhood,
    updatedBy: row.updated_by,
    location: row.location,
    addressZip: row.address_zip,
    addressStreet: row.address_street,
    addressNumber: row.address_number,
    brokerId: row.broker_id,
    broker,
    ownerName: row.owner_name,
    ownerPhone: row.owner_phone,
  }
}

/** Converte o payload do formulário na row de inserção/atualização. */
export function toPropertyRow(input: PropertyInput, tenantId: string): PropertyInsert {
  return {
    tenant_id: tenantId,
    code: input.code.trim(),
    title: input.title.trim(),
    type: input.type,
    purpose: input.purpose,
    price: input.price ?? 0,
    neighborhood: input.neighborhood ?? null,
    city: input.city ?? null,
    state: input.state ?? null,
    bedrooms: input.bedrooms ?? 0,
    suites: input.suites ?? 0,
    bathrooms: input.bathrooms ?? 0,
    parking: input.parking ?? 0,
    area: input.area ?? 0,
    high_standard: input.highStandard ?? false,
    description: input.description ?? null,
    features: input.features ?? [],
    status: input.status ?? 'active',
    featured: input.featured ?? false,
    location: input.location ?? null,
    // CEP gravado só com dígitos: a check da 0058 recusa máscara, e quem digita
    // "79600-000" não deveria ver erro por causa do hífen.
    address_zip: onlyDigits(input.addressZip) || null,
    address_street: input.addressStreet?.trim() || null,
    address_number: input.addressNumber?.trim() || null,
    broker_id: input.brokerId ?? null,
    owner_name: input.ownerName ?? null,
    owner_phone: input.ownerPhone ?? null,
    // Só quando veio: o default do banco é false, e o formulário antigo (que não
    // conhece o campo) não pode desmarcar o que outro formulário marcou.
    ...(input.acceptsMcmv !== undefined ? { accepts_mcmv: input.acceptsMcmv === true && input.purpose === 'venda' } : {}),
  }
}

/** Colunas lidas para um imóvel encerrado. `price` só serve para escolher semelhantes. */
export type PropertyEncerradoRow = Pick<
  PropertyRow,
  'code' | 'status' | 'purpose' | 'type' | 'bedrooms' | 'neighborhood' | 'city' | 'price'
>

/**
 * Recorte público do imóvel encerrado. Rascunho zera os campos descritivos:
 * ele nunca foi publicado, e tipo e bairro revelariam um imóvel que o site
 * jamais anunciou. `price` não entra de propósito. O que o rascunho ainda
 * revela, de caso pensado, é só "este código existe e não está publicado"
 * (`status`): a página 410 precisa disso para o título genérico.
 */
export function toPropertyEncerrado(row: PropertyEncerradoRow): PropertyEncerrado {
  const rascunho = row.status === 'draft'
  return {
    code: row.code,
    status: row.status as PropertyEncerradoStatus,
    purpose: rascunho ? null : row.purpose,
    type: rascunho ? null : row.type,
    bedrooms: rascunho ? null : row.bedrooms,
    neighborhood: rascunho || row.neighborhood == null ? null : displayNeighborhood(row.neighborhood),
    city: rascunho ? null : row.city,
  }
}
