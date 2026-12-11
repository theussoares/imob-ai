import type { PropertyPurpose } from '~~/shared/models/property'
import { PROPERTY_TYPE_REGISTRY, type PropertyType } from '~~/shared/models/property-type'
import { qualifyingNeighborhoods, type NeighborhoodGroup } from './neighborhood'
import { slugify } from './property-url'

type ItemDoCatalogo = {
  type: PropertyType
  purpose: PropertyPurpose
  price: number
  neighborhood?: string | null
}

export interface FaixaDaFinalidade {
  purpose: PropertyPurpose
  count: number
  /** Menor e maior preço entre os que TÊM preço. `null` quando nenhum tem (todos "sob consulta"). */
  min: number | null
  max: number | null
}

export interface ResumoCatalogo {
  total: number
  finalidades: FaixaDaFinalidade[]
  tipos: { type: PropertyType; count: number }[]
  /** Bairros com página própria (piso de inventário), do maior para o menor, sem o atual. */
  bairros: NeighborhoodGroup[]
}

const BAIRROS_MAX = 8

/**
 * O "guia" de uma página de bairro ou de categoria, montado só de dado real.
 *
 * Existe porque a página de bairro tinha uma frase de abertura e a lista de
 * cards — conteúdo que o portal também tem, e mais. O que a imobiliária pode
 * dizer a mais é o retrato da própria carteira: quanto custa ali, o que há,
 * onde mais procurar. Texto escrito à mão para cada bairro não escala (e foi o
 * que gerou página fina copiada em outros sites); texto gerado de número que
 * não existe seria pior. Daqui só sai o que dá para contar.
 *
 * `bairros` são os do `catalogo` inteiro (são as páginas que existem), mas
 * contados sobre `itens` quando `bairrosDosItens` — na categoria, "onde há casa
 * à venda" — para o link levar a um bairro que de fato tem aquilo.
 */
export function resumoDoCatalogo(
  itens: ItemDoCatalogo[],
  catalogo: ItemDoCatalogo[],
  opts: { excluirBairroSlug?: string; bairrosDosItens?: boolean } = {},
): ResumoCatalogo {
  const finalidades: FaixaDaFinalidade[] = []
  for (const purpose of ['venda', 'aluguel'] as PropertyPurpose[]) {
    const daFinalidade = itens.filter((i) => i.purpose === purpose)
    if (!daFinalidade.length) continue
    // Preço zero é "sob consulta" no cadastro: entraria como "a partir de R$ 0".
    const precos = daFinalidade.map((i) => i.price).filter((p) => p > 0)
    finalidades.push({
      purpose,
      count: daFinalidade.length,
      min: precos.length ? Math.min(...precos) : null,
      max: precos.length ? Math.max(...precos) : null,
    })
  }

  const porTipo = new Map<PropertyType, number>()
  for (const i of itens) porTipo.set(i.type, (porTipo.get(i.type) ?? 0) + 1)
  const tipos = [...porTipo.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type))

  const comPagina = new Set(qualifyingNeighborhoods(catalogo).map((g) => g.slug))
  const base = opts.bairrosDosItens ? itens : catalogo
  const contagem = new Map<string, NeighborhoodGroup>()
  for (const g of qualifyingNeighborhoods(catalogo)) {
    if (g.slug === opts.excluirBairroSlug) continue
    const count = opts.bairrosDosItens
      ? base.filter((i) => i.neighborhood && slugify(i.neighborhood) === g.slug).length
      : g.count
    if (count && comPagina.has(g.slug)) contagem.set(g.slug, { ...g, count })
  }
  const bairros = [...contagem.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'))
    .slice(0, BAIRROS_MAX)

  return { total: itens.length, finalidades, tipos, bairros }
}

/** "R$ 320.000", sem centavos. Aqui e não `formatBRL` do app: `shared/` não importa composable. */
export function reais(v: number): string {
  return `R$ ${Math.round(v).toLocaleString('pt-BR')}`
}

function faixa(f: FaixaDaFinalidade): string {
  const n = `${f.count} ${f.purpose === 'venda' ? 'à venda' : 'para alugar'}`
  const mes = f.purpose === 'aluguel' ? ' por mês' : ''
  if (f.min === null || f.max === null) return n
  if (f.min === f.max) return `${n}, por ${reais(f.min)}${mes}`
  return `${n}, de ${reais(f.min)} a ${reais(f.max)}${mes}`
}

function rotuloTipo(type: PropertyType, count: number): string {
  const r = PROPERTY_TYPE_REGISTRY[type]
  return `${count} ${(count === 1 ? r.label : r.plural).toLowerCase()}`
}

function juntar(partes: string[]): string {
  if (partes.length <= 1) return partes.join('')
  return `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}`
}

/**
 * As frases do guia. Separadas do componente para terem teste: é texto que o
 * Google lê, e "a partir de R$ 0" ou "1 casas" seriam erros publicados em
 * toda página de bairro de todo cliente.
 */
export function frasesDoResumo(r: ResumoCatalogo, onde: string): string[] {
  if (!r.total) return []
  const frases = [
    `Hoje são ${r.total} ${r.total === 1 ? 'imóvel' : 'imóveis'} ${onde}: ${juntar(r.finalidades.map(faixa))}.`,
  ]
  // Só vale dizer a composição quando há mais de um tipo: "1 casa" repete a frase de cima.
  if (r.tipos.length > 1) {
    frases.push(`Por tipo: ${juntar(r.tipos.map((t) => rotuloTipo(t.type, t.count)))}.`)
  }
  return frases
}
