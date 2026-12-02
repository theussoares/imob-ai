import type { EventoHistorico } from './types'
import type { AtividadePortal, PapelPortal } from '~~/shared/models/portal-gestao'

/**
 * O histórico da locação (`hist`) é interno: traz o autor (`quem`) e eventos que o cliente não pode ver
 * (análise financeira, dispensa de etapa, arquivamento). A Área do Cliente mostra só o que a allowlist
 * abaixo reconhece, por prefixo, e nunca o autor.
 *
 * Allowlist e não denylist de propósito: ação nova no painel nasce invisível para o cliente até alguém
 * decidir que ele deve vê-la.
 *
 * O proprietário não tem «Registrou pagamento parcial»: ele só enxerga paga, em aberto e em atraso, e o
 * sino de atividades não pode revelar o parcial que a situação esconde. O custo é esquecer de listar; o da denylist seria vazar. O repasse fica de
 * fora do inquilino e do fiador: é dinheiro entre a imobiliária e o proprietário.
 */
const PREFIXOS: Record<PapelPortal, string[]> = {
  inquilino: [
    'Gerou a cobrança',
    'Anexou o boleto',
    'Substituiu o boleto',
    'Registrou o pagamento',
    'Registrou pagamento parcial',
    'Aceitou o comprovante',
    'Recusou o comprovante',
    'Renovou',
    'Encerrou',
  ],
  proprietario: ['Gerou a cobrança', 'Registrou o pagamento', 'Registrou o repasse', 'Renovou', 'Encerrou'],
  fiador: ['Renovou', 'Encerrou'],
}

/** `hist` vem do mais recente para o mais antigo; o corte do `limite` mantém os mais recentes. */
export function atividadesDoPapel(hist: EventoHistorico[], papel: PapelPortal, limite = 20): AtividadePortal[] {
  const prefixos = PREFIXOS[papel]
  const out: AtividadePortal[] = []
  for (const e of hist) {
    if (out.length >= limite) break
    if (prefixos.some((p) => e.acao.startsWith(p))) out.push({ acao: e.acao, quando: e.quando })
  }
  return out
}
