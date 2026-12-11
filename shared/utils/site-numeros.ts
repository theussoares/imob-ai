import { allNeighborhoods } from './neighborhood'

/** O mínimo de um card para entrar na conta. */
interface ItemDaConta {
  purpose: 'venda' | 'aluguel'
  neighborhood?: string | null
  highStandard: boolean
}

export interface NumerosDaCarteira {
  aVenda: number
  paraAlugar: number
  /** Bairros distintos, agrupados como nas páginas de bairro (grafias iguais contam uma vez). */
  bairros: number
  altoPadrao: number
}

/**
 * Os números da faixa e dos selos do hero, contados da lista PÚBLICA de cards.
 *
 * Contados, nunca digitados: um número posto à mão no painel envelhece no dia
 * seguinte — a demo concorrente da OLMI anunciava 103 à venda contra 109 no
 * site oficial. A lista de cards já é a do site (só publicados, sem teste), então
 * o número na tela é exatamente o que a pessoa encontra ao rolar.
 *
 * "Alto padrão" é a marcação do cadastro (`highStandard`, o mesmo selo do
 * card), não uma faixa de preço: R$ 900 mil é alto padrão em Três Lagoas e
 * apartamento comum em São Paulo.
 */
export function numerosDaCarteira(itens: readonly ItemDaConta[]): NumerosDaCarteira {
  return {
    aVenda: itens.filter((p) => p.purpose === 'venda').length,
    paraAlugar: itens.filter((p) => p.purpose === 'aluguel').length,
    bairros: allNeighborhoods([...itens]).length,
    altoPadrao: itens.filter((p) => p.highStandard).length,
  }
}

export interface NumeroExibido {
  valor: number
  rotulo: string
}

/**
 * Os números que vale mostrar. Zero sai: "0 para alugar" na faixa de uma
 * imobiliária que só vende é anúncio do que ela não tem.
 */
export function numerosExibidos(n: NumerosDaCarteira): NumeroExibido[] {
  return [
    { valor: n.aVenda, rotulo: n.aVenda === 1 ? 'imóvel à venda' : 'imóveis à venda' },
    { valor: n.paraAlugar, rotulo: n.paraAlugar === 1 ? 'imóvel para alugar' : 'imóveis para alugar' },
    { valor: n.bairros, rotulo: n.bairros === 1 ? 'bairro atendido' : 'bairros atendidos' },
    { valor: n.altoPadrao, rotulo: 'de alto padrão' },
  ].filter((x) => x.valor > 0)
}
