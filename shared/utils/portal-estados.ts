import type { PapelPortal } from '../models/portal-gestao'
import type { ResumoVistoriaPortal } from '../models/portal-vistoria'
import { MENSAGEM_DE_FALHA } from './session-error'
import { TEXTO_VISTORIA } from './portal-vistoria'
import { dataIsoParaBR } from './data-iso-br'

/**
 * Regras puras dos estados da Área do Cliente (sem rede, sessão caída, locação encerrada). Puras porque a
 * precedência entre eles é a regra que importa e a tela só a desenha.
 */

export const TEXTO_SEM_CONEXAO = 'Sem conexão. Os dados podem estar desatualizados.'

/** Ações que chamam o servidor e, por isso, não funcionam sem internet. Navegar entre telas não entra. */
export type AcaoComRede = 'cobranca' | 'documento' | 'vistoria' | 'problema' | 'atualizar'

export const MOTIVO_SEM_CONEXAO: Record<AcaoComRede, string> = {
  cobranca: 'Sem conexão: baixar o boleto e enviar o comprovante precisam de internet.',
  documento: 'Sem conexão: baixar o arquivo precisa de internet.',
  vistoria: 'Sem conexão: responder à vistoria precisa de internet.',
  problema: 'Sem conexão: registrar um problema precisa de internet.',
  atualizar: 'Sem conexão: tente de novo quando a internet voltar.',
}

/**
 * Por que a ação está bloqueada, ou `null` se não está.
 *
 * Sem rede vence sessão expirada: entrar de novo também precisa de internet, e mandar «entre novamente» a
 * quem está offline levaria a um botão que não resolve. Alternativa descartada: mostrar a sessão primeiro por
 * ser o problema «mais grave»; a pessoa tentaria entrar e falharia.
 */
export function motivoDoBloqueio(s: { online: boolean; expirada: boolean }, acao: AcaoComRede): string | null {
  if (!s.online) return MOTIVO_SEM_CONEXAO[acao]
  if (s.expirada) return MENSAGEM_DE_FALHA.sessao
  return null
}

export type FaixaDoPortal = 'sem-conexao' | 'sessao' | 'recarga' | null

/**
 * Qual faixa o layout mostra: uma só por vez, na ordem de quem explica as outras. Sem rede explica a
 * recarga que falhou; a sessão caída pede uma ação (entrar) que a recarga não pede.
 */
export function faixaDoPortal(s: { online: boolean; expirada: boolean; erroComDetalhe: boolean }): FaixaDoPortal {
  if (!s.online) return 'sem-conexao'
  if (s.expirada) return 'sessao'
  if (s.erroComDetalhe) return 'recarga'
  return null
}

/**
 * Linhas do aviso de locação encerrada. A segunda existe porque uma vistoria de saída «publicada» é a que o
 * inquilino ainda pode aceitar ou contestar (mesma regra de `resumoDoInicio`): dizer só «para consulta»
 * esconderia um prazo que corre. Só o inquilino responde, e só a saída: para o proprietário a frase prometeria
 * uma ação que a tela da vistoria diz não ser dele, e a de entrada não tem prazo de resposta aqui.
 *
 * `disponivelAte` fecha a primeira linha com o último dia de acesso. Sem a data (encerrada sem fim
 * registrado) o texto fica como era: inventar um prazo seria pior do que não dizer nenhum.
 */
export function linhasDaEncerrada(
  papel: PapelPortal,
  vistorias: readonly ResumoVistoriaPortal[],
  disponivelAte: string | null,
): string[] {
  const base = papel === 'inquilino'
    ? 'Locação encerrada: boleto e comprovante ficam só para consulta.'
    : 'Locação encerrada: os dados ficam só para consulta.'
  const linhas = [disponivelAte ? `${base} Disponível até ${dataIsoParaBR(disponivelAte)}.` : base]
  if (papel === 'inquilino' && vistorias.some((v) => v.tipo === 'saida' && v.estado === 'publicada')) {
    linhas.push(TEXTO_VISTORIA.encerradaPodeResponder)
  }
  return linhas
}
