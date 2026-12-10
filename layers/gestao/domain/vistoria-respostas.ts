import type { AdendoVistoria, EstadoVistoria, EventoVistoria, LaudoVistoria, MidiaVistoria, TipoVistoria } from './types'
import { eventosDoCiclo, podeGravarLaudo, PRAZO_CIENCIA_DIAS, transicionar, type AtorVistoria, type CicloVistoria } from './vistoria-estados'
import { locacaoFinal } from './locacao-status'
import { acessoPortalEncerrado } from './retencao-portal'
import type { LaudoVigente } from './vistoria-laudo'
import { rotuloQuando } from './fuso'

/**
 * O que `/api/gestao/vistorias*` devolve, num lugar que servidor e tela importam. Antes moravam em
 * `server/utils/gestao-vistorias.ts`, e a tela teria de redeclarar: a cópia é por onde um campo novo da
 * gestão escorrega para a visão do vistoriador sem ninguém ver.
 */

/** Ações que a tela oferece. `reenviarEmail` é o `registrarEmail` da máquina, pedido pela gestão. */
export type AcaoNaTela = 'enviarRevisao' | 'devolver' | 'publicar' | 'reenviarEmail' | 'reatribuir' | 'publicarAdendo' | 'registrarContestacao'

/**
 * As ações que têm botão na caixa de ações da vistoria. `reatribuir` mora no cartão do vistoriador e
 * `publicarAdendo` na seção da contestação. A caixa decidia por «qualquer ação menos reatribuir», e na
 * contestada, onde só o adendo cabe, ela aparecia vazia.
 */
const ACOES_DA_CAIXA: readonly AcaoNaTela[] = ['enviarRevisao', 'devolver', 'publicar', 'reenviarEmail']

export function temAcaoNaCaixa(p: PermissoesNaVistoria): boolean {
  return p.podeEditar || p.acoes.some((a) => ACOES_DA_CAIXA.includes(a))
}

export interface PermissoesNaVistoria {
  podeEditar: boolean
  acoes: AcaoNaTela[]
}

/** O que o vistoriador recebe. A lista de campos é fechada: nada da locação além do endereço e do código. */
export interface VistoriaDoVistoriador extends PermissoesNaVistoria {
  id: string
  tipo: TipoVistoria
  estado: EstadoVistoria
  locacaoId: string
  imovel: { endereco: string }
  laudo: LaudoVistoria
  versao: number
  entradaVigente?: LaudoVigente
  motivoDevolucao?: string
}

export type VistoriaDaGestao = Omit<VistoriaDoVistoriador, 'motivoDevolucao'> & {
  vistoriadorId: string | null
  vistoriadorNome: string | null
  publicadaEm: string | null
  emailEnviadoEm: string | null
  prazoAte: string | null
  adendos: AdendoVistoria[]
  criadaEm: string
  eventos: EventoVistoria[]
  /** A contestada que esta refaz. */
  origemId: string | null
  /** Na saída, a entrada com que ela é comparada: a tela abre por aqui as fotos de lá. */
  entradaId: string | null
  /** A nova vistoria vinculada que refaz esta, enquanto não foi substituída. */
  vinculadaId: string | null
  /**
   * Só na saída: os problemas relatados durante a locação, do mais antigo ao mais novo, como referência da
   * comparação. Ausente para o vistoriador, que recebe `VistoriaDoVistoriador` (o relato traz foto de dentro de
   * casa e o nome de quem relatou).
   */
  ocorrencias?: OcorrenciaDaGestao[]
}

/**
 * Problema relatado pelo inquilino, como a gestão o vê: a fila «Problemas não vistos», o selo da locação e a
 * lista na saída. Fotos sem URL: cada uma é aberta sob demanda, como as do laudo.
 */
export interface OcorrenciaDaGestao {
  id: string
  locacaoId: string
  imovel: { endereco: string }
  texto: string
  /** Nome do cliente da Área do Cliente; `null` se o cadastro dele já foi apagado. */
  autorNome: string | null
  criadaEm: string
  vistoEm: string | null
  vistoPorNome: string | null
  midias: { id: string; tipo: MidiaVistoria['tipo']; capturadaEm: string | null }[]
}

export interface FiltroOcorrencias {
  locacaoId?: string
  naoVistas?: boolean
}

export type VistoriaDaSessao = VistoriaDoVistoriador | VistoriaDaGestao

export interface ResumoVistoria {
  id: string
  tipo: TipoVistoria
  estado: EstadoVistoria
  locacaoId: string
  imovel: { endereco: string }
  versao: number
  /**
   * Quem pediu a lista pode preencher esta vistoria no campo agora: a mesma regra do detalhe (`podeGravarLaudo`,
   * locação aberta). Vem do servidor, e não do perfil na tela: a tela mostrava o campo só ao perfil vistoriador, e
   * quem gere e atribuía a vistoria a si mesmo ficava com ela e sem caminho para preenchê-la.
   */
  podeEditar: boolean
  /** Só para a gestão. */
  vistoriadorId?: string | null
  vistoriadorNome?: string | null
  publicadaEm?: string | null
  prazoAte?: string | null
  criadaEm?: string
  /** Itens avaliados do laudo, para o verbo do cartão («Iniciar» ou «Continuar»); preenchido pelo servidor. */
  progresso?: { avaliados: number; total: number }
}

/** Opção do seletor de vistoriador. Só id, nome e perfil: a lista de membros carrega e-mail. */
export interface Vistoriador {
  id: string
  nome: string
  perfil: string
}

/** O que sai para a tela e para o laudo. Sem `storagePath` (é endereço do bucket) e sem o remetente. */
export interface MidiaDaVistoria {
  id: string
  vistoriaId: string | null
  alvoTipo: MidiaVistoria['alvoTipo']
  alvoId: string
  tipo: MidiaVistoria['tipo']
  mime: string
  tamanho: number
  sha256: string | null
  capturadaEm: string | null
  recebidaEm: string | null
  confirmada: boolean
}

export const ehVistoriaDaGestao = (v: VistoriaDaSessao): v is VistoriaDaGestao => 'eventos' in v

const EDITAVEIS: EstadoVistoria[] = ['rascunho', 'devolvida', 'em_revisao']

/**
 * Botões da tela, tirados da máquina de estados com o mesmo ator que o servidor monta. A sessão do painel não
 * traz o id do membro, então a tela sozinha não saberia se é ela a vistoriadora atribuída; por isso o
 * servidor manda isto pronto em cada resposta, em vez de a tela adivinhar pelo perfil. Não é controle de
 * acesso: o servidor refaz cada checagem na ação.
 *
 * `trava` é a locação encerrada ou arquivada, que o servidor recusa antes da ação (`ACOES_APOS_ENCERRAMENTO`).
 */
/**
 * `false` = locação aberta. Arquivada vence encerrada: arquivar é tirar do fluxo de propósito. `fim_do_acesso`
 * é a encerrada em que um prazo novo de ciência terminaria depois de o inquilino perder a Área do Cliente.
 */
export type TravaDaLocacao = false | 'encerrada' | 'fim_do_acesso' | 'arquivada'

/**
 * O que a gestão ainda faz numa vistoria cuja locação já foi encerrada. O fluxo normal publica a saída e
 * encerra a locação no mesmo dia, com os 5 dias de ciência ainda correndo, e o inquilino continua podendo
 * contestar pela Área do Cliente. Travar tudo deixava a imobiliária sem lançar a carta entregue no balcão
 * (L10), sem reenviar o aviso cujo e-mail voltou (L2) e sem responder à contestação da saída, que é a que
 * decide a caução e a cobrança de reparos (Lei 8.245, art. 23, III). Sem resposta, o laudo ficaria contestado
 * para sempre, e a imobiliária sem como reconhecer no próprio registro um erro que o inquilino apontou: a
 * boa-fé (CC, art. 422) pede o contrário.
 *
 * Fica de fora a nova vistoria vinculada. Feita depois da entrega das chaves, ela mostra o imóvel num outro
 * momento (já limpo, pintado, ou com outro ocupante) e não prova o estado em que foi devolvido; o adendo
 * corrige o laudo da entrega, que é o que importa. E o publicar, que não existe na encerrada.
 */
export const ACOES_APOS_ENCERRAMENTO: readonly AcaoNaTela[] = ['registrarContestacao', 'reenviarEmail', 'publicarAdendo']

/** As que abrem um prazo novo de ciência: só valem se o prazo inteiro couber no acesso do inquilino. */
export const ACOES_QUE_ABREM_PRAZO: readonly AcaoNaTela[] = ['reenviarEmail', 'publicarAdendo']

export const MSG_FIM_DO_ACESSO =
  'O inquilino perde a Área do Cliente antes de o prazo de 5 dias terminar (90 dias depois do encerramento). Trate esta vistoria por fora, com notificação por escrito.'

/**
 * A trava da locação para a vistoria. Na encerrada, o prazo novo (`PRAZO_CIENCIA_DIAS` a partir de agora)
 * precisa terminar com o inquilino ainda dentro da Área do Cliente: um adendo no 88º dia abriria 5 dias, e o
 * decurso correria sobre os dias em que ele já não consegue ler a correção. É a mesma razão por que publicar
 * exige inquilino com acesso ativo.
 */
export function travaDaLocacao(l: { arquivado?: boolean; status: Parameters<typeof locacaoFinal>[0]; encerradaEm?: string }, agora: Date): TravaDaLocacao {
  if (l.arquivado) return 'arquivada'
  if (!locacaoFinal(l.status)) return false
  const fimDoPrazo = new Date(agora.getTime() + PRAZO_CIENCIA_DIAS * 24 * 60 * 60 * 1000)
  return acessoPortalEncerrado(l.encerradaEm, fimDoPrazo) ? 'fim_do_acesso' : 'encerrada'
}

/** A ação vale com esta trava? Mesma regra no servidor (409), no demo e nos botões. */
export function acaoLiberada(trava: TravaDaLocacao, acao: AcaoNaTela): boolean {
  if (!trava) return true
  if (trava === 'arquivada') return false
  if (!ACOES_APOS_ENCERRAMENTO.includes(acao)) return false
  return trava === 'encerrada' || !ACOES_QUE_ABREM_PRAZO.includes(acao)
}

export function permissoesNaVistoria(c: CicloVistoria, ator: AtorVistoria, agora: Date, trava: TravaDaLocacao): PermissoesNaVistoria {
  if (trava) {
    const p = permissoesNaVistoria(c, ator, agora, false)
    return { podeEditar: false, acoes: p.acoes.filter((a) => acaoLiberada(trava, a)) }
  }
  const pode = (a: Parameters<typeof transicionar>[1]) => transicionar(c, a, ator, agora).ok
  const acoes: AcaoNaTela[] = []
  if (pode('enviarRevisao')) acoes.push('enviarRevisao')
  if (pode('devolver')) acoes.push('devolver')
  if (pode('publicar')) acoes.push('publicar')
  if (pode('registrarEmail')) acoes.push('reenviarEmail')
  if (pode('publicarAdendo')) acoes.push('publicarAdendo')
  // Conferida no último instante do prazo, e não agora: a carta recebida no prazo ainda pode ser lançada depois
  // dele, e o botão sumiria justo quando a imobiliária vai lançar.
  if (transicionar(c, 'registrarContestacao', ator, c.prazoAte ? new Date(c.prazoAte) : agora).ok) acoes.push('registrarContestacao')
  if (ator.tipo === 'membro' && ator.podeGerir && EDITAVEIS.includes(c.estado)) acoes.push('reatribuir')
  return { podeEditar: podeGravarLaudo(c, ator), acoes }
}

export const ROTULO_ESTADO_VISTORIA: Record<EstadoVistoria, string> = {
  rascunho: 'Rascunho',
  em_revisao: 'Em revisão',
  devolvida: 'Devolvida',
  publicada: 'Publicada',
  aceita: 'Aceita',
  contestada: 'Contestada',
  aprovada_por_decurso: 'Aprovada por decurso',
  substituida: 'Substituída',
}

export const ROTULO_TIPO_VISTORIA: Record<TipoVistoria, string> = { entrada: 'Entrada', saida: 'Saída' }

/** `email_falhou` guarda só o código (o texto do provedor pode trazer o endereço): a frase mora aqui. */
const MOTIVO_EMAIL: Record<string, string> = {
  area_cliente_desligada: 'a Área do Cliente não está contratada',
  sem_destinatario: 'nenhum inquilino com acesso e e-mail',
  provedor: 'o provedor de e-mail recusou',
  erro: 'erro interno',
}

const texto = (v: unknown) => (typeof v === 'string' ? v : '')

/** Por onde chegou a contestação que a gestão lançou (`registrarContestacao`). */
export const ROTULO_MEIO_CONTESTACAO: Record<string, string> = {
  presencial: 'entregue em mãos',
  escrito: 'por carta ou documento escrito',
  email: 'por e-mail',
  outro: 'por outro meio',
}

/**
 * Quando a contestação valeu. Na lançada pela gestão é a data de RECEBIMENTO informada, não a do lançamento: o
 * inquilino que entregou a carta no último dia do prazo contestou no prazo, mesmo que a imobiliária só lance na
 * semana seguinte. A data do lançamento continua no histórico (`criadoEm`), ao lado.
 */
export function momentoDaContestacao(e: Pick<EventoVistoria, 'dados' | 'criadoEm'>): string {
  const r = texto(e.dados.recebidaEm)
  return r && !Number.isNaN(Date.parse(r)) ? r : e.criadoEm
}

/** Linha do histórico da vistoria. Tipo que ainda não existe aqui (evento de fase futura) aparece cru, sem quebrar. */
export function rotuloEvento(e: EventoVistoria): string {
  switch (e.tipo) {
    case 'criada':
      return 'Vistoria criada'
    case 'enviada_revisao':
      return 'Enviada para revisão'
    case 'devolvida':
      return `Devolvida ao vistoriador: ${texto(e.dados.motivo)}`
    case 'publicada':
      return 'Publicada'
    case 'email_enviado':
      return texto(e.dados.prazoAte) ? `E-mail enviado ao inquilino. Prazo até ${rotuloQuando(texto(e.dados.prazoAte))}` : 'E-mail enviado ao inquilino'
    case 'email_falhou':
      return `O e-mail não saiu: ${MOTIVO_EMAIL[texto(e.dados.motivo)] ?? 'motivo desconhecido'}`
    case 'reatribuida':
      return 'Vistoria reatribuída'
    case 'aberta_pelo_inquilino':
      return 'O inquilino abriu o laudo'
    case 'aceita':
      return 'O inquilino aceitou o laudo'
    case 'contestada':
      return e.ator.tipo === 'membro'
        ? `Contestação do inquilino recebida ${ROTULO_MEIO_CONTESTACAO[texto(e.dados.meio)] ?? 'por outro meio'} em ${rotuloQuando(momentoDaContestacao(e))}, registrada por ${e.ator.nome}`
        : 'O inquilino contestou o laudo'
    case 'email_entregue':
      // «Entregue» do provedor é o servidor de destino ter aceitado, não a mensagem lida nem na caixa de entrada.
      return 'O servidor de e-mail do inquilino aceitou o aviso'
    case 'email_devolvido':
      return 'O e-mail ao inquilino voltou (endereço não recebe)'
    case 'prazo_suspenso':
      return 'Prazo suspenso: todos os e-mails do aviso voltaram. Corrija o e-mail na Área do Cliente e reenvie'
    case 'aprovada_por_decurso':
      return 'Aprovada por decurso do prazo'
    case 'substituida':
      return 'Substituída pela nova vistoria vinculada'
    case 'adendo_publicado':
      return typeof e.dados.numero === 'number' ? `Adendo ${e.dados.numero} publicado` : 'Adendo publicado'
    default:
      return e.tipo.replace(/_/g, ' ')
  }
}

/**
 * Primeira abertura do laudo pelo inquilino (spec: o /gestao mostra, para a imobiliária agir se ele não abriu).
 * Só no ciclo atual: depois de um adendo, quem abriu o laudo antes da correção ainda não viu o adendo.
 */
export function inquilinoAbriu(eventos: EventoVistoria[]): string | null {
  const aberturas = eventosDoCiclo(eventos).filter((e) => e.tipo === 'aberta_pelo_inquilino').map((e) => e.criadoEm).sort()
  return aberturas[0] ?? null
}

export interface ItemContestado {
  itemId: string
  texto: string
  midiaIds: string[]
}

const ehItemContestado = (x: unknown): x is ItemContestado => {
  const i = x as Partial<ItemContestado> | null
  return !!i && typeof i.itemId === 'string' && typeof i.texto === 'string' && Array.isArray(i.midiaIds) && i.midiaIds.every((m) => typeof m === 'string')
}

/**
 * A contestação a que a gestão responde agora: a última do ciclo (`eventosDoCiclo`). Lida à mão, sem zod, porque
 * o layer roda no navegador; um item fora da forma derruba a lista inteira, como no portal, em vez de mostrar
 * meia contestação como se fosse inteira.
 */
export function contestacaoDoCiclo(
  eventos: EventoVistoria[],
): { enviadaEm: string; itens: ItemContestado[]; porOutroMeio: { meio: string; registradaPor: string; documentoId: string | null } | null } | null {
  const ev = eventosDoCiclo(eventos).filter((e) => e.tipo === 'contestada').at(-1)
  if (!ev) return null
  const bruto = ev.dados.itens
  const itens = Array.isArray(bruto) && bruto.every(ehItemContestado) ? bruto.map((i) => ({ itemId: i.itemId, texto: i.texto, midiaIds: [...i.midiaIds] })) : []
  const porOutroMeio =
    ev.ator.tipo === 'membro'
      ? { meio: ROTULO_MEIO_CONTESTACAO[texto(ev.dados.meio)] ?? 'por outro meio', registradaPor: ev.ator.nome, documentoId: texto(ev.dados.documentoId) || null }
      : null
  return { enviadaEm: momentoDaContestacao(ev), itens, porOutroMeio }
}
