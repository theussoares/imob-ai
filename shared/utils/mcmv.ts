import type { PropertyPurpose } from '~~/shared/models/property'
import type { PropertyType } from '~~/shared/models/property-type'
import { frasesDoResumo, resumoDoCatalogo, type ResumoCatalogo } from './catalogo-resumo'

type Item = {
  type: PropertyType
  purpose: PropertyPurpose
  price: number
  neighborhood?: string | null
  acceptsMcmv?: boolean
}

/**
 * Imóveis que a página do programa lista: marcados no cadastro e à venda.
 *
 * A finalidade é conferida de novo aqui, e não só no salvar: um imóvel que
 * passou de venda para aluguel com a marca antiga apareceria numa página de
 * financiamento — e aluguel não se financia.
 */
export function elegiveisMcmv<T extends Item>(items: T[]): T[] {
  return items.filter((i) => i.acceptsMcmv === true && i.purpose === 'venda')
}

/** O retrato da carteira que aceita o programa, com os bairros onde ela está. */
export function resumoMcmv(items: Item[], cidade: string | null): { resumo: ResumoCatalogo; frases: string[] } {
  const elegiveis = elegiveisMcmv(items)
  const resumo = resumoDoCatalogo(elegiveis, items, { bairrosDosItens: true })
  const onde = `aceitando o programa${cidade ? ` em ${cidade}` : ''}`
  return { resumo, frases: frasesDoResumo(resumo, onde) }
}

/** "2026-03-05" → "05/03/2026". A data já chega validada por `sanitizePremiumSite`. */
export function dataBr(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}
