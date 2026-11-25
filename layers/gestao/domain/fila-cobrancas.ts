import { situacaoCobranca } from './cobranca'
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
 * «Paga» sai de `situacaoCobranca`, que só olha `pago`; o `hoje` só decide entre
 * atrasada e aberta, e aqui os dois pesam igual. Passar o próprio vencimento evita
 * criar um parâmetro de data na fila só para uma distinção que ela não usa.
 */
const paga = (c: Cobranca): boolean => situacaoCobranca(c, c.vencimento) === 'paga'

/** Locação arquivada ou encerrada é só consulta: nada nela está esperando o Financeiro. */
const viva = (l: Locacao): boolean => !l.arquivado && l.status !== 'Encerrada'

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
