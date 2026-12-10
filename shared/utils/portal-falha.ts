import { classificarFalha, MENSAGEM_DE_FALHA } from './session-error'

/**
 * O que a pessoa lê quando uma ação do portal falha.
 *
 * Os endpoints de `server/api/portal/locacoes/[id]/` respondem 404 com «Locação não encontrada.» para tudo o
 * que o cliente não pode ver (de propósito: nada distingue o que existe do que não é dele). Repetir isso na
 * tela depois de um envio que não pegou soa como «seu contrato sumiu». Por isso só o 422, que é a regra do
 * domínio escrita para o usuário («Esta cobrança já está paga.»), chega como o servidor mandou; o resto vira
 * frase desta tabela. Alternativa descartada: mostrar `statusMessage` sempre, como o painel faz. O painel é
 * lido pela equipe, que entende «conflito de versão»; o portal, não.
 */

export type AcaoPortal = 'baixar' | 'enviar' | 'confirmar' | 'segundaVia'

export interface FalhaAcao {
  mensagem: string
  /**
   * O envio do comprovante tem de recomeçar pelo passo 1 (novo `iniciar`, nova subida). Vale para TODA falha
   * do `confirmar`: o servidor descarta o envio pendente quando os bytes não conferem ou quando a gravação na
   * cobrança falha (`compensarEnvio`), e o `confirmar` repetido sobre ele só responderia 404. Até o 422 de
   * valor ou data recomeça: a tela já barra esses dois antes de enviar (`validarPagamento`), então o 422 que
   * sobra é regra da cobrança (paga no meio, outro comprovante em conferência), que o novo `iniciar` relê.
   */
  recomecar: boolean
}

type ErroHttp = { statusCode?: unknown; status?: unknown; statusMessage?: unknown; response?: { status?: unknown }; data?: { statusMessage?: unknown; message?: unknown } }

export function statusDe(e: unknown): number {
  if (!e || typeof e !== 'object') return 0
  const x = e as ErroHttp
  return Number(x.statusCode ?? x.status ?? x.response?.status ?? 0) || 0
}

/**
 * O texto do `createError` vem no corpo (`data.statusMessage`). O `statusMessage` do topo é a linha de status
 * HTTP, que o h3 limpa de caractere fora do ASCII: «Esta cobrança já está paga.» chegaria sem os acentos.
 */
export function textoDoServidor(e: unknown): string {
  const x = (e ?? {}) as ErroHttp
  const t = x.data?.statusMessage ?? x.data?.message ?? x.statusMessage
  return typeof t === 'string' ? t.trim() : ''
}

/**
 * O `confirmar` tem frases próprias porque o arquivo JÁ subiu: «tente de novo» sozinho faria a pessoa achar
 * que o comprovante está lá e só faltou um clique. Cada frase diz que ele não foi registrado e que o próximo
 * envio manda o arquivo outra vez.
 */
function falhaDoConfirmar(status: number, e: unknown): FalhaAcao {
  const falha = (mensagem: string): FalhaAcao => ({ mensagem, recomecar: true })
  if (status === 404) return falha('O envio não foi concluído. Envie o arquivo de novo.')
  if (status === 409) return falha('O comprovante não foi registrado porque a cobrança mudou nesse meio-tempo. Envie o arquivo de novo.')
  if (status === 422) {
    const t = textoDoServidor(e)
    return falha(t ? `O comprovante não foi registrado: ${t}` : 'O comprovante não foi registrado. Confira os dados e envie o arquivo de novo.')
  }
  if (status === 429) return falha('O comprovante não foi registrado: muitas tentativas em pouco tempo. Aguarde alguns minutos e envie o arquivo de novo.')
  const tipo = classificarFalha(e)
  if (tipo === 'sessao') return falha(MENSAGEM_DE_FALHA.sessao)
  if (tipo === 'rede') return falha('A conexão caiu e o envio não foi concluído. Envie o arquivo de novo.')
  return falha('O comprovante não foi registrado. Envie o arquivo de novo.')
}

export function falhaDaAcao(e: unknown, acao: AcaoPortal): FalhaAcao {
  const status = statusDe(e)
  if (acao === 'confirmar') return falhaDoConfirmar(status, e)
  const falha = (mensagem: string): FalhaAcao => ({ mensagem, recomecar: false })

  if (status === 404) {
    if (acao === 'baixar') return falha('Este arquivo não está mais disponível. Atualize a página.')
    return falha('Esta cobrança não está mais disponível. Atualize a página.')
  }
  if (status === 409) return falha('Não foi possível registrar agora. Tente de novo.')
  if (status === 422) return falha(textoDoServidor(e) || 'Não foi possível concluir. Confira os dados e tente de novo.')
  if (status === 429) {
    return falha(acao === 'baixar' ? 'Muitos downloads em pouco tempo. Tente de novo daqui a pouco.' : 'Muitas tentativas em pouco tempo. Tente de novo daqui a pouco.')
  }
  const tipo = classificarFalha(e)
  if (tipo === 'sessao' || tipo === 'rede') return falha(MENSAGEM_DE_FALHA[tipo])
  return falha('Não foi possível concluir agora. Tente de novo.')
}

export const TEXTO_DOC_SUMIU = 'Este arquivo não está mais disponível. Atualize a lista.'

/**
 * Download na lista de Documentos. O 404 aqui quer dizer que o arquivo saiu da lista depois que ela foi
 * carregada, e a saída é recarregar a lista; no boleto do Financeiro a frase de `falhaDaAcao` manda atualizar
 * a página, e continua assim. Por isso o texto do documento mora aqui e não na tabela geral.
 */
export function falhaDoDocumento(e: unknown): { mensagem: string; atualizar: boolean } {
  if (statusDe(e) === 404) return { mensagem: TEXTO_DOC_SUMIU, atualizar: true }
  return { mensagem: falhaDaAcao(e, 'baixar').mensagem, atualizar: false }
}

export type EtapaEnvio = 'arquivo' | 'enviar' | 'subir' | 'confirmar'
export type SaidaFalha = 'escolher' | 'reenviar' | 'voltar'

export const ROTULO_SAIDA: Record<SaidaFalha, string> = { escolher: 'Escolher outro arquivo', reenviar: 'Enviar de novo', voltar: 'Voltar ao Financeiro' }

/**
 * Falha do envio do comprovante e o que a pessoa pode fazer a seguir. O 422 do início é regra da cobrança
 * (já há comprovante em conferência, já está paga): reenviar o mesmo arquivo dá a mesma recusa, então a saída
 * é voltar. O 429 do início traz a frase do servidor, que diz quanto esperar; a genérica de `falhaDaAcao`
 * não diz.
 */
export function saidaDaFalha(e: unknown, etapa: EtapaEnvio): { mensagem: string; saida: SaidaFalha } {
  if (etapa === 'arquivo') return { mensagem: e instanceof Error ? e.message : String(e), saida: 'escolher' }
  if (etapa === 'subir') return { mensagem: 'A conexão caiu e o envio não foi concluído. Envie o arquivo de novo.', saida: 'reenviar' }
  if (etapa === 'enviar') {
    const status = statusDe(e)
    if (status === 422) return { mensagem: textoDoServidor(e) || falhaDaAcao(e, 'enviar').mensagem, saida: 'voltar' }
    if (status === 429) return { mensagem: textoDoServidor(e) || falhaDaAcao(e, 'enviar').mensagem, saida: 'reenviar' }
  }
  return { mensagem: falhaDaAcao(e, etapa).mensagem, saida: 'reenviar' }
}

export type EstadoPagina = 'carregando' | 'falha' | 'vazio' | 'indisponivel' | 'pronto'

/**
 * Qual tela mostrar enquanto não há (ou não há mais) o detalhe da locação.
 *
 * `falhaLista` separa «a lista veio vazia» de «a lista não veio»: sem a flag `gestao` na imobiliária o
 * servidor devolve `[]` de propósito, e isso é «nenhum contrato disponível»; uma falha de rede pintada do
 * mesmo jeito manda a pessoa reclamar com a imobiliária de um problema que é da conexão dela.
 */
export function estadoDaPagina(s: {
  carregada: boolean
  falhaLista: boolean
  total: number
  indisponivel: boolean
  temDetalhe: boolean
  erro: string
}): EstadoPagina {
  if (s.temDetalhe) return 'pronto'
  if (!s.carregada) return 'carregando'
  if (!s.total) return s.falhaLista ? 'falha' : 'vazio'
  if (s.indisponivel) return 'indisponivel'
  if (s.erro) return 'falha'
  return 'carregando'
}
