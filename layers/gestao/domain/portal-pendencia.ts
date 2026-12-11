import { devidoDaCobranca, situacaoParaCliente } from './cobranca'
import { locacaoFinal } from './locacao-status'
import type { Cobranca, Locacao } from './types'
import type { PapelPortal, PendenciaContrato } from '~~/shared/models/portal-gestao'

/**
 * Pendência de um contrato para a troca de contrato da Área do Cliente (spec B2, seção 1).
 *
 * O objetivo é a pessoa saber qual contrato pede por ela sem abrir nenhum. Por isso o anti-objetivo pesa:
 * boleto em aberto e ainda no prazo NÃO conta. Uma marca que acende todo mês sem motivo é ignorada, e
 * então deixa de servir. Idem repasse não feito (quem age é a imobiliária) e vistoria para proprietário
 * e fiador (um só lê, o outro nem a vê).
 *
 * Cada papel copia o que a tela dele já mostra; nada novo é revelado. Alternativa descartada: reaproveitar
 * a lista do «O que fazer agora» do Início, que inclui o boleto no prazo e acenderia o ponto todo mês.
 */

// Mesma expressão de `paraProprietario`/`paraFiador`. A parcial vencida entra: o domínio a mantém como
// `parcial` (não `atrasada`), mas ela é atraso para quem recebe e para quem garante.
function vencidaENaoPaga(c: Cobranca, hoje: string): boolean {
  const d = devidoDaCobranca(c, hoje)
  return d.vencida && d.situacao !== 'paga'
}

// Vale o comprovante mais recente: se o inquilino já reenviou depois da recusa, o recusado não é mais a vez dele.
function comprovanteRecusado(c: Cobranca, hoje: string): boolean {
  const ultimo = c.comprovantesCliente?.at(-1)
  return ultimo?.estado === 'recusado' && devidoDaCobranca(c, hoje).situacao !== 'paga'
}

export function pendenciaDoContrato(
  l: Locacao,
  papel: PapelPortal,
  hoje: string,
  temVistoriaParaConferir: boolean,
): PendenciaContrato | null {
  if (papel !== 'inquilino') {
    // O booleano da vistoria é ignorado fora do inquilino. A conferência também: só o inquilino a enxerga.
    return l.cobrancas.some((c) => vencidaENaoPaga(c, hoje)) ? 'atraso' : null
  }

  if (temVistoriaParaConferir) return 'vistoria'

  // Em locação encerrada o Financeiro não deixa reenviar (`acoesDaCobranca`): a recusa não tem o que pedir.
  if (!locacaoFinal(l.status) && l.cobrancas.some((c) => comprovanteRecusado(c, hoje))) return 'comprovante-recusado'

  // Quem já mandou o comprovante e espera a conferência não tem o que fazer, então não marca.
  const atraso = l.cobrancas.some((c) => vencidaENaoPaga(c, hoje) && situacaoParaCliente(c, hoje) !== 'em-conferencia')
  return atraso ? 'atraso' : null
}
