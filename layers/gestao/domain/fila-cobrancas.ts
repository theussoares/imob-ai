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

export const totalDaFila = (f: FilaCobrancas): number => f.semBoleto.length + f.segundaVia.length + f.comprovantes.length

/** Os três grupos da tela, na ordem de leitura. O texto de grupo vazio é fixo: o grupo nunca some (a contagem 0 é informação). */
export const GRUPOS_FILA = [
  { chave: 'semBoleto', rotulo: 'Sem boleto', vazio: 'Todas as cobranças em aberto têm boleto.', desde: '' },
  { chave: 'segundaVia', rotulo: 'Segunda via pedida', vazio: 'Nenhuma segunda via pedida.', desde: 'Pedida em' },
  { chave: 'comprovantes', rotulo: 'Comprovante a conferir', vazio: 'Nenhum comprovante aguardando conferência.', desde: 'Enviado em' },
] as const satisfies readonly { chave: keyof FilaCobrancas; rotulo: string; vazio: string; desde: string }[]

/**
 * `desde` e `vencimento` chegam em formatos diferentes: «dd/mm/aaaa hh:mm» (pedidoEm, enviadoEm,
 * gravados já no relógio do painel) e ISO (vencimento). A tela mostra sempre dd/mm/aaaa; texto que
 * não bate com nenhum dos dois vira vazio, em vez de ISO cru ou «undefined» na tela.
 */
export function dataDaFila(texto?: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto ?? '')
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`
  const br = /^(\d{2}\/\d{2}\/\d{4})/.exec(texto ?? '')
  return br ? br[1]! : ''
}

/** Id do elemento da cobrança na lista da locação (etapa 7): a fila e a página combinam por esta função. */
export const ancoraDaCobranca = (competencia: string): string => `cb-${competencia}`

export const linkDaCobranca = (i: Pick<ItemFila, 'locacaoId' | 'competencia'>): string =>
  `/gestao/locacao/${i.locacaoId}#${ancoraDaCobranca(i.competencia)}`

/**
 * Competência pedida por um hash `#cb-AAAA-MM`, só se a locação a tem. Hash de outra coisa, mês
 * inválido ou cobrança que não existe (já apagada, ou perfil que não a vê) devolve `null` e a
 * página fica onde estava, sem pular de etapa à toa.
 */
export function competenciaDoHash(hash: string, cobrancas: readonly { competencia: string }[]): string | null {
  const m = /^#cb-(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(hash)
  return m && cobrancas.some((c) => c.competencia === m[1]) ? m[1]! : null
}
