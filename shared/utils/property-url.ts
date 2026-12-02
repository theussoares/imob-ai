import type { PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPE_REGISTRY, temQuartos } from '~~/shared/models/property'

/**
 * URL pública do imóvel: /{slug-descritivo}/{codigo}.
 *
 * O primeiro segmento é decorativo — derivado de tipo/quartos/bairro, ele muda
 * quando o imóvel é editado. O segundo é a chave e é o único que a resolução
 * consulta, então editar o cadastro não quebra link: redireciona.
 *
 * Vive em shared/ porque o card, o canonical, o sitemap, o feed XML e o
 * markdown para agentes precisam produzir exatamente a mesma string. Quando
 * isso era montado à mão em oito lugares, divergir era questão de tempo.
 */
export interface PropertyUrlFields {
  type: PropertyType
  bedrooms: number
  neighborhood?: string | null
  code: string
}

/** Texto livre -> segmento de URL: sem acento, minúsculo, hífen entre palavras. */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Segmento descritivo. Trecho ausente some inteiro, sem deixar hífen duplo. */
export function propertySlug(p: PropertyUrlFields): string {
  // Terreno não tem quartos; imóvel construído com 0 também não deve anunciar.
  const quartos = temQuartos(p.type) && p.bedrooms > 0 ? `${p.bedrooms}-quartos` : ''
  // `urlSegment`, e não `p.type`: a chave é valor de enum do Postgres e precisa
  // ser uma palavra só, o segmento decorativo não. Os dois só divergem no
  // condomínio, que aparece como `casa-de-condominio` — ver o registro.
  const tipo = PROPERTY_TYPE_REGISTRY[p.type].urlSegment
  return [tipo, quartos, p.neighborhood ? slugify(p.neighborhood) : ''].filter(Boolean).join('-')
}

/** Caminho completo. O código vai cru: é a chave que a consulta usa. */
export function propertyPath(p: PropertyUrlFields): string {
  return `/${propertySlug(p)}/${encodeURIComponent(p.code)}`
}

/**
 * Para onde a página do imóvel deve mandar com 301, ou `null` se a URL já é a
 * canônica. Dois motivos de redirect: o slug envelheceu (o imóvel foi editado)
 * ou o código veio sem o zero à esquerda (`VD-63` para `VD-063`, que a API já
 * resolveu). Sem o segundo, a mesma página ficaria no ar em dois endereços.
 *
 * Maiúscula e minúscula no código não contam, como na busca: `nc-0231` sempre
 * abriu o `NC-0231` sem redirecionar, e mudar isso não era o assunto do link
 * sem zero.
 */
export function redirectCanonicoDoImovel(slug: string, codigo: string, p: PropertyUrlFields): string | null {
  const mesmoCodigo = p.code.toLowerCase() === codigo.toLowerCase()
  return slug === propertySlug(p) && mesmoCodigo ? null : propertyPath(p)
}
