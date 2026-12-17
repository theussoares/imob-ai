import type { PropertyPurpose, PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS, temQuartos } from '~~/shared/models/property'

/**
 * Meta description da página de detalhe, composta dos campos do imóvel.
 *
 * Antes ela era `property.description`, o texto que o corretor escreve para
 * anunciar — na Olmi, uma legenda de Instagram com emoji, quebra de linha,
 * telefone e uns 400 caracteres. O Google corta perto de 160, então o
 * resultado de busca mostrava "EU NOVO LAR PODE COMEÇAR AQUI! ✨ Terreno…" e
 * parava antes do preço e do bairro, que é o que decide o clique. É a mesma
 * raiz do título (ver `property-title.ts`): texto de vitrine usado como
 * metadado. O texto do corretor continua na página, intocado.
 *
 * Pedir ao corretor que escreva um resumo foi descartado: seria um campo a
 * mais no cadastro, vazio na maioria dos imóveis, e voltaria ao problema de
 * depender da qualidade de cada texto.
 */
export interface PropertyDescriptionFields {
  type: PropertyType
  purpose: PropertyPurpose
  price: number
  bedrooms: number
  suites: number
  parking: number
  area: number
  neighborhood?: string | null
  city?: string | null
  state?: string | null
}

/**
 * Perto do corte do Google no desktop. Passar dele não é erro, mas o que
 * sobra vira reticências — por isso o convite, que é a parte descartável, vai
 * no fim.
 */
export const DESCRIPTION_MAX = 160

const CONVITE = 'Veja as fotos e fale com o corretor.'

function limpar(v?: string | null): string {
  return (v || '').trim().replace(/\s+/g, ' ')
}

function plural(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`
}

/**
 * Sem o espaço não-quebrável que o `toLocaleString` põe depois do "R$": em
 * meta tag ele vira entidade ou caractere invisível, conforme quem lê.
 */
function reais(v: number): string {
  return v
    .toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
    .replace(/ /g, ' ')
}

function lugar(p: PropertyDescriptionFields): string {
  const bairro = limpar(p.neighborhood)
  const cidade = [limpar(p.city), limpar(p.state)].filter(Boolean).join('/')
  if (bairro) return ` no ${bairro}${cidade ? `, ${cidade}` : ''}`
  return cidade ? ` em ${cidade}` : ''
}

/**
 * Quarto e vaga seguem `temQuartos`, como o card e o título: em terreno, sala
 * e salão, anunciar quarto seria inventar característica.
 *
 * A casa com 0 quartos e 3 suítes existe em produção (ver `PropertyCard.vue`).
 * Ela sai como "3 suítes", e não some, nem vira "0 quartos (3 suítes)".
 */
function medidas(p: PropertyDescriptionFields): string[] {
  const partes: string[] = []
  if (temQuartos(p.type) && p.bedrooms) {
    partes.push(
      plural(p.bedrooms, 'quarto', 'quartos') +
        (p.suites ? ` (${plural(p.suites, 'suíte', 'suítes')})` : ''),
    )
  } else if (temQuartos(p.type) && p.suites) {
    partes.push(plural(p.suites, 'suíte', 'suítes'))
  }
  if (temQuartos(p.type) && p.parking) partes.push(plural(p.parking, 'vaga', 'vagas'))
  if (p.area) partes.push(`${Math.round(p.area)} m²`)
  return partes
}

export function propertyDescription(p: PropertyDescriptionFields): string {
  const pretensao = p.purpose === 'aluguel' ? 'para alugar' : 'à venda'
  const m = medidas(p)
  // Preço zerado é "sob consulta" no cadastro; "R$ 0" no Google parece erro.
  const preco = p.price > 0 ? ` ${reais(p.price)}${p.purpose === 'aluguel' ? '/mês' : ''}.` : ''

  const dado =
    `${PROPERTY_TYPE_LABELS[p.type]} ${pretensao}${lugar(p)}` +
    (m.length ? `: ${m.join(', ')}.` : '.') +
    preco

  const completo = `${dado} ${CONVITE}`
  if (completo.length <= DESCRIPTION_MAX) return completo
  if (dado.length <= DESCRIPTION_MAX) return dado

  // Só com bairro de nome enorme. Corta na palavra, nunca no meio dela.
  const corte = dado.slice(0, DESCRIPTION_MAX - 1)
  return `${corte.slice(0, corte.lastIndexOf(' '))}…`
}
