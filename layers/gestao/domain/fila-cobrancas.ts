import { locacaoFinal } from './locacao-status'
import type { Cobranca, Locacao } from './types'

export interface ItemFila {
  locacaoId: string
  imovel: string
  locatario: string
  cobrancaId: string
  competencia: string
  vencimento: string
  /** `pedidoEm` da segunda via ou `enviadoEm` do comprovante; vazio na fila sem boleto. */
  desde?: string
  comprovanteId?: string
}

export interface FilaCobrancas {
  semBoleto: ItemFila[]
  segundaVia: ItemFila[]
  comprovantes: ItemFila[]
}

/**
 * Mesma regra de `situacaoCobranca` para 'paga' (`pago` preenchido). Não chamo a função
 * porque ela exige um `hoje` que só serve para separar atrasada de aberta, e a fila não
 * distingue as duas; `cobranca.ts` não exporta um predicado só de "paga".
 */
const paga = (c: Cobranca): boolean => !!c.pago

/**
 * Entra toda locação que não é arquivada nem está em status final. Não comparo com
 * `status === 'Ativa'`: `gerarCobranca` já funciona na etapa «Contrato e aluguel», e a
 * primeira cobrança dessa fase também precisa de boleto. Fixar «Ativa» a esconderia do
 * Financeiro justo quando o primeiro boleto está pendente.
 */
const viva = (l: Locacao): boolean => !l.arquivado && !locacaoFinal(l.status)

const porVencimento = (a: ItemFila, b: ItemFila): number => a.vencimento.localeCompare(b.vencimento)

/** O que o Financeiro precisa fazer, agrupado: anexar boleto, atender segunda via, conferir comprovante. */
export function filaCobrancas(locacoes: Locacao[]): FilaCobrancas {
  const fila: FilaCobrancas = { semBoleto: [], segundaVia: [], comprovantes: [] }

  for (const l of locacoes.filter(viva)) {
    for (const c of l.cobrancas) {
      if (paga(c)) continue
      const item: ItemFila = {
        locacaoId: l.id, imovel: l.imovel, locatario: l.locatario.nome,
        cobrancaId: c.id, competencia: c.competencia, vencimento: c.vencimento,
      }
      // Os grupos são independentes: sem boleto e com segunda via pedida aparece nos dois.
      if (!c.boleto) fila.semBoleto.push(item)
      if (c.segundaVia) fila.segundaVia.push({ ...item, desde: c.segundaVia.pedidoEm })
      for (const cc of c.comprovantesCliente ?? []) {
        if (cc.estado === 'pendente') fila.comprovantes.push({ ...item, desde: cc.enviadoEm, comprovanteId: cc.id })
      }
    }
  }

  // Array.sort é estável: no mesmo vencimento vale a ordem das locações recebidas.
  fila.semBoleto.sort(porVencimento)
  fila.segundaVia.sort(porVencimento)
  fila.comprovantes.sort(porVencimento)
  return fila
}
