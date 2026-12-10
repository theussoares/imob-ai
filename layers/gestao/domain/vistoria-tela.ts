import type { CorrecaoItem, EventoVistoria, ItemVistoria, LaudoVistoria } from './types'
import { rotuloQuando } from './fuso'
import { eventosDoCiclo } from './vistoria-estados'
import { compararLaudos, type LaudoVigente } from './vistoria-laudo'
import { linhasDosAdendos, progressoDoAmbiente } from './vistoria-modelo'
import type { AcaoNaTela, MidiaDaVistoria, ResumoVistoria, VistoriaDaGestao } from './vistoria-respostas'

/**
 * Regras das telas de vistoria da gestão que não dependem de Vue. Ficam aqui, e não nos componentes, para
 * serem testadas em Node puro e para a lista, o detalhe e o campo lerem a mesma resposta: a decisão «o e-mail
 * não chegou» já divergiu uma vez entre o selo da lista e o texto do detalhe.
 */

// ---------------------------------------------------------------- lista

export type BlocoDaLista = 'campo' | 'responder' | 'revisar' | 'outras'

/**
 * Cada vistoria cai em um bloco só, pela primeira regra que servir. `podeEditar` vence porque o vistoriador
 * que é também gestor precisa achar o que tem para preencher no topo; contada nos dois blocos, a mesma
 * vistoria apareceria duas vezes e o «Mostrando N de M» deixaria de bater. Quem não gere nunca vê «responder»
 * nem «revisar»: nada ali é ação dele.
 */
export function blocosDaLista(lista: ResumoVistoria[], gere: boolean): Record<BlocoDaLista, ResumoVistoria[]> {
  const blocos: Record<BlocoDaLista, ResumoVistoria[]> = { campo: [], responder: [], revisar: [], outras: [] }
  for (const v of lista) {
    if (v.podeEditar) blocos.campo.push(v)
    else if (gere && v.estado === 'contestada') blocos.responder.push(v)
    else if (gere && v.estado === 'em_revisao') blocos.revisar.push(v)
    else blocos.outras.push(v)
  }
  return blocos
}

export type VerboDoCampo = 'Iniciar no campo' | 'Continuar no campo' | 'Corrigir no campo'

/** Sem `progresso` (resumo de servidor antigo) o verbo é o mais seguro: «Iniciar» não promete trabalho já feito. */
export function verboDoCampo(v: Pick<ResumoVistoria, 'estado' | 'progresso'>): VerboDoCampo {
  if (v.estado === 'devolvida') return 'Corrigir no campo'
  return (v.progresso?.avaliados ?? 0) > 0 ? 'Continuar no campo' : 'Iniciar no campo'
}

/**
 * Publicada sem `prazoAte` é a que ainda não teve e-mail entregue: o prazo de 5 dias só começa com o envio.
 * O resumo da lista não traz a causa, então o selo só avisa; o motivo vem de `desfechoDoEmail` no detalhe.
 */
export function emailNaoChegou(v: Pick<ResumoVistoria, 'estado' | 'publicadaEm' | 'prazoAte'>): boolean {
  return v.estado === 'publicada' && !!v.publicadaEm && !v.prazoAte
}

export interface ProximoPasso {
  rotulo: string
  /** `campo` abre a tela de preenchimento; `detalhe` abre a vistoria (revisar, responder, ver o motivo). */
  destino: 'campo' | 'detalhe'
}

/**
 * O botão do cartão e a coluna «Próximo passo» da tabela leem daqui, para os dois dizerem o mesmo verbo. Sem
 * ação (vistoria de «Outras» que não espera ninguém) devolve `null`: um botão «Abrir» genérico enfraqueceria
 * o único amarelo da tela, e o título do cartão já leva ao detalhe. Não inventa «Ver contestação» para quem não
 * gere: o bloco `responder` nem existe para ele.
 */
export function proximoPasso(v: Pick<ResumoVistoria, 'estado' | 'progresso' | 'publicadaEm' | 'prazoAte'>, bloco: BlocoDaLista): ProximoPasso | null {
  if (bloco === 'campo') return { rotulo: verboDoCampo(v), destino: 'campo' }
  if (bloco === 'responder') return { rotulo: 'Ver contestação', destino: 'detalhe' }
  if (bloco === 'revisar') return { rotulo: 'Revisar', destino: 'detalhe' }
  if (emailNaoChegou(v)) return { rotulo: 'Ver o motivo', destino: 'detalhe' }
  return null
}

/** Soma de `progressoDoAmbiente`: a regra de «avaliado» (item sem `estado` exige todos os campos) mora lá, uma só. */
export function progressoEmItens(laudo: LaudoVistoria): { avaliados: number; total: number } {
  return laudo.ambientes.reduce(
    (soma, a) => {
      const p = progressoDoAmbiente(a)
      return { avaliados: soma.avaliados + p.avaliados, total: soma.total + p.total }
    },
    { avaliados: 0, total: 0 },
  )
}

// ---------------------------------------------------------------- publicar

export interface ResumoParaPublicar {
  itens: number
  semEstado: number
  fotos: number
  videos: number
  ruim: number
  naoFunciona: number
}

/**
 * O que o gestor vê antes de travar o laudo. Mídia não confirmada (ainda não chegou ao servidor) fica fora:
 * contá-la prometeria ao inquilino uma foto que o laudo publicado não tem.
 */
export function resumoParaPublicar(laudo: LaudoVistoria, midias: Pick<MidiaDaVistoria, 'tipo' | 'confirmada'>[]): ResumoParaPublicar {
  const { avaliados, total } = progressoEmItens(laudo)
  const itens = laudo.ambientes.flatMap((a) => a.itens)
  const confirmadas = midias.filter((m) => m.confirmada)
  return {
    itens: total,
    semEstado: total - avaliados,
    fotos: confirmadas.filter((m) => m.tipo === 'foto').length,
    videos: confirmadas.filter((m) => m.tipo === 'video').length,
    ruim: itens.filter((i) => i.estado === 'ruim').length,
    naoFunciona: itens.filter((i) => i.estado === 'nao_funciona').length,
  }
}

// ---------------------------------------------------------------- revisão

export type FiltroRevisao = 'ruim' | 'nao_funciona' | 'observacao' | 'nao_avaliado' | 'mudou'

const temObservacao = (i: ItemVistoria) => i.observacao.trim() !== ''
const avaliado = (item: ItemVistoria) => progressoDoAmbiente({ id: '', nome: '', itens: [item] }).avaliados === 1

/** Ruim, não funciona ou com observação: o que o revisor precisa ler antes de publicar. */
export function itemEhExcecao(item: ItemVistoria): boolean {
  return item.estado === 'ruim' || item.estado === 'nao_funciona' || temObservacao(item)
}

/**
 * Filtros combinam por união (basta um): marcar «Ruim» e «Não funciona» para ver os dois de uma vez é o uso,
 * e uma interseção deixaria a tela vazia sem explicação. Sem filtro, tudo passa. «Não avaliado» usa a regra do
 * progresso (`progressoDoAmbiente`), a mesma do «N itens sem estado» da folha de Publicar: medidor sem leitura
 * também sai como «não vistoriado». Olhar só o campo `estado` deixava o número e o «Ver» dele discordando.
 */
export function itemPassa(item: ItemVistoria, filtros: ReadonlySet<FiltroRevisao>, mudaram: ReadonlySet<string>): boolean {
  if (filtros.size === 0) return true
  return (
    (filtros.has('ruim') && item.estado === 'ruim') ||
    (filtros.has('nao_funciona') && item.estado === 'nao_funciona') ||
    (filtros.has('observacao') && temObservacao(item)) ||
    (filtros.has('nao_avaliado') && !avaliado(item)) ||
    (filtros.has('mudou') && mudaram.has(item.id))
  )
}

/**
 * Ids dos itens da saída que mudaram desde a entrada, pela mesma conta da comparação (`compararLaudos`): o
 * filtro «Mudou desde a entrada» e o «N mudaram» do recolhível não podem discordar. Item novo na saída fica de
 * fora: ele não tem com o que mudar.
 */
export function idsQueMudaram(entrada: LaudoVigente, saida: LaudoVistoria): Set<string> {
  const ids = new Set<string>()
  for (const g of compararLaudos(entrada, saida)) for (const d of g.itens) if (d.tipo === 'mudou' && d.saida) ids.add(d.saida.id)
  return ids
}

/**
 * O próximo item sem avaliação, DEPOIS de `depoisDe` e dando a volta no laudo. Sempre «o primeiro que falta»
 * prenderia quem pula um item de propósito (medidor sem leitura à mão): o botão devolveria o mesmo item para
 * sempre. Dar a volta inclui o próprio `depoisDe`, para o último que falta não sumir só porque foi pulado.
 */
export function proximoNaoAvaliado(laudo: LaudoVistoria, depoisDe: string | null): { ambienteId: string; itemId: string } | null {
  const todos = laudo.ambientes.flatMap((a) => a.itens.map((item) => ({ ambienteId: a.id, item })))
  const n = todos.length
  const inicio = todos.findIndex((t) => t.item.id === depoisDe)
  for (let k = 1; k <= n; k++) {
    const t = todos[(inicio + k + n) % n]!
    if (!avaliado(t.item)) return { ambienteId: t.ambienteId, itemId: t.item.id }
  }
  return null
}

/**
 * O que vai no painel «Sua decisão» (desktop) e na barra de baixo (celular), na ordem da tela. Decide por si,
 * e não por `temAcaoNaCaixa`: a caixa antiga não conta `registrarContestacao`, e com ela sozinha (prazo
 * correndo, aprovada por decurso) o único caminho para lançar a carta entregue no balcão sumia junto com a caixa.
 * `reenviarEmail` mora no desfecho do e-mail, `reatribuir` no vistoriador e `publicarAdendo` na contestação.
 */
export type AcaoDoPainel = 'devolver' | 'publicar' | 'registrarContestacao'
const ORDEM_DO_PAINEL: readonly AcaoDoPainel[] = ['devolver', 'publicar', 'registrarContestacao']
export function acoesDoPainel(acoes: readonly AcaoNaTela[]): AcaoDoPainel[] {
  return ORDEM_DO_PAINEL.filter((a) => acoes.includes(a))
}

// ---------------------------------------------------------------- contestada

/**
 * As respostas à contestação (adendo, nova vistoria vinculada) andam juntas: ambas dependem de `publicarAdendo`
 * estar nas ações e de não haver vinculada em campo (o servidor recusa o adendo com ela). Uma regra só, e não duas
 * condições soltas no template, para o celular e o desktop não divergirem. A tela só obedece às `acoes`; o motivo
 * de não haver nenhuma (arquivada, fim do acesso) o detalhe não traz, e a tela não o adivinha.
 */
export function respostasDaContestada(acoes: readonly AcaoNaTela[], vinculadaId: string | null | undefined): { responde: boolean; semAcao: boolean } {
  return { responde: acoes.includes('publicarAdendo') && !vinculadaId, semAcao: acoes.length === 0 }
}

export const TEXTO_SEM_ACAO = 'Nenhuma ação disponível para esta locação.'

export function textoItensContestados(n: number): string {
  return n ? `${n} ${n === 1 ? 'item contestado' : 'itens contestados'}` : ''
}

/** O que a folha de Substituir lista, em dois tempos: o texto 6 diz tudo de uma vez, e quem decide lê o passo a passo. */
export const PASSOS_SUBSTITUIR: readonly { quando: string; texto: string }[] = [
  { quando: 'Agora', texto: 'a nova nasce deste laudo e vai a campo.' },
  { quando: 'Quando a nova for publicada', texto: 'este passa a Substituída e fica no histórico.' },
]

/**
 * O que a folha de «Publicar adendo» mostra: item e mudança, com a numeração do laudo e o mesmo texto do PDF
 * (`linhasDosAdendos`). Reaproveitar a linha do PDF garante que o resumo confirmado é o que vai impresso.
 */
export function itensDoResumoDoAdendo(original: LaudoVistoria, correcoes: CorrecaoItem[]): { item: string; mudancas: string }[] {
  const [a] = linhasDosAdendos(original, [{ id: '', numero: 1, publicadoEm: '', correcoes }])
  return (a?.itens ?? []).map(({ item, mudancas }) => ({ item, mudancas }))
}

// ---------------------------------------------------------------- e-mail da publicação

export type MotivoEmail = 'area_cliente_desligada' | 'sem_destinatario' | 'provedor' | 'erro'
export type DesfechoEmail = { tipo: 'enviado'; prazoAte: string } | { tipo: 'nao_chegou'; motivo: MotivoEmail | null } | { tipo: 'suspenso' }

const MOTIVOS: readonly string[] = ['area_cliente_desligada', 'sem_destinatario', 'provedor', 'erro'] satisfies MotivoEmail[]

/**
 * O que aconteceu com o e-mail da publicação. Só olha o ciclo de hoje (`eventosDoCiclo`): a falha de antes de
 * um adendo é do envio anterior, e mostrá-la sobre o novo faria o gestor corrigir um problema que já passou.
 * Publicada sem nenhum evento (dado antigo, envio nunca tentado) é «não chegou» com motivo desconhecido, e
 * ainda com Reenviar. O motivo vem do evento e é validado: o `dados` é JSON solto, e um código novo no
 * servidor não pode virar chave inexistente na tela.
 */
export function desfechoDoEmail(v: Pick<VistoriaDaGestao, 'estado' | 'publicadaEm' | 'prazoAte' | 'eventos'>): DesfechoEmail | null {
  if (v.estado !== 'publicada') return null
  if (v.prazoAte) return { tipo: 'enviado', prazoAte: v.prazoAte }
  const ultimo = eventosDoCiclo<EventoVistoria>(v.eventos)
    .filter((e) => e.tipo === 'email_falhou' || e.tipo === 'prazo_suspenso')
    .at(-1)
  if (ultimo?.tipo === 'prazo_suspenso') return { tipo: 'suspenso' }
  const motivo = ultimo?.dados.motivo
  return { tipo: 'nao_chegou', motivo: typeof motivo === 'string' && MOTIVOS.includes(motivo) ? (motivo as MotivoEmail) : null }
}

/**
 * «Prazo do inquilino» quando não há `prazoAte`. Antes dizia sempre «o e-mail não saiu», o que mentia em
 * `suspenso` (o e-mail saiu, e voltou): o gestor procuraria uma falha de envio que não houve.
 */
export function textoPrazoSemData(desfecho: DesfechoEmail | null): string {
  return desfecho?.tipo === 'suspenso' ? 'Suspenso: os e-mails do aviso voltaram' : 'Não começou: o e-mail não chegou'
}

/** «14/12 às 18:00» no fuso da gestão: o inquilino conta o prazo no relógio de quem publicou, não no do navegador. */
function diaEHora(instante: string): string {
  const [data = '', hora = ''] = rotuloQuando(instante).split(' ')
  return `${data.slice(0, 5)} às ${hora}`
}

export function textoEmailEnviado(prazoAte: string): string {
  return `Laudo publicado e e-mail enviado. Prazo de ciência até ${diaEHora(prazoAte)} (horário de Mato Grosso do Sul).`
}

/** Publicada com o prazo correndo: nada a fazer até o inquilino responder, e a tela diz isso em vez de um botão. */
export function textoPrazoCorrendo(prazoAte: string): string {
  return `Agora é com o inquilino, até ${diaEHora(prazoAte)}.`
}

// ---------------------------------------------------------------- textos jurídicos (literais; mudar o sentido pede o jurídico)

export const TEXTO_PUBLICAR =
  'Publicar envia o laudo ao inquilino por e-mail e trava o texto: depois disso, correções só por adendo. Quando o e-mail sair, ele tem 5 dias (120 horas) para aceitar ou contestar; sem resposta, o laudo vale como aceito por decurso.'

export const TEXTO_NAO_CHEGOU =
  'Laudo publicado, mas o e-mail não chegou ao inquilino. O prazo de 5 dias ainda não começou e não corre decurso enquanto isso.'

export const TEXTO_CONTESTADA_LISTA = 'O inquilino contestou o laudo. Responda com um adendo ou substitua por uma nova vistoria.'

/** Nunca «corrige»: o adendo acrescenta, o texto original e a contestação ficam. */
export const TEXTO_ADENDO =
  'O adendo acrescenta ao laudo a resposta aos itens contestados, sem apagar o texto original nem a contestação, e reabre a ciência: o inquilino recebe novo e-mail e tem novo prazo de 5 dias.'

export const TEXTO_SUBSTITUIR =
  'Substituir cria uma nova vistoria vinculada, que vai a campo agora. Até ela ser publicada, este laudo continua sendo o registro, com a contestação anexada. Depois ele passa a substituído e fica no histórico; nada é apagado. O inquilino recebe um novo aviso, com novo prazo de 5 dias, quando a nova for publicada.'

/**
 * Texto 7: a frase do domínio (`rotuloEvento` de `prazo_suspenso`), sem ponto final, como o histórico a mostra.
 * Copiada e não importada porque `rotuloEvento` pede um evento; o teste amarra as duas. Nunca «não chegou»:
 * aqui o e-mail saiu e voltou depois, e o prazo que já corria ficou suspenso.
 */
export const TEXTO_PRAZO_SUSPENSO = 'Prazo suspenso: todos os e-mails do aviso voltaram. Corrija o e-mail na Área do Cliente e reenvie'

export const TEXTO_DATA_CONTESTACAO = 'A contestação vale pela data em que foi recebida, não pela data deste registro.'

export const MOTIVO_EMAIL_NA_TELA: Record<MotivoEmail, { motivo: string; orientacao: string }> = {
  provedor: { motivo: 'o provedor de e-mail recusou', orientacao: 'Confira o endereço e reenvie.' },
  erro: { motivo: 'falha no nosso sistema', orientacao: 'Reenvie.' },
  sem_destinatario: {
    motivo: 'nenhum inquilino com acesso e e-mail',
    orientacao: 'Nenhum inquilino com acesso à Área do Cliente e e-mail cadastrado. Resolva o acesso e reenvie.',
  },
  area_cliente_desligada: { motivo: 'a Área do Cliente não está contratada', orientacao: 'Ative a Área do Cliente e reenvie.' },
}

/** Motivo desconhecido (`motivo: null`) age como o genérico: reenviar é sempre a saída. */
export const ORIENTACAO_EMAIL_DESCONHECIDO = 'Reenvie.'

// ---------------------------------------------------------------- mídia

export interface MidiaNaTela {
  id: string
  tipo: 'foto' | 'video'
  mime: string
  legenda: string
  /** Ainda só no aparelho (campo, «↑ aguardando»): sem URL assinada para abrir. */
  noAparelho?: boolean
}

/**
 * Miniaturas de um item na revisão: só as confirmadas. Mídia sem confirmação não está garantida no servidor,
 * e a revisão mostraria uma foto que o laudo publicado pode não ter.
 */
export function midiasDoItem(midias: MidiaDaVistoria[], itemId: string, legenda: string): MidiaNaTela[] {
  const doItem = midias.filter((m) => m.confirmada && m.alvoTipo === 'item' && m.alvoId === itemId)
  return doItem.map((m, i) => ({
    id: m.id,
    tipo: m.tipo,
    mime: m.mime,
    legenda: doItem.length > 1 ? `${legenda} · ${i + 1} de ${doItem.length}` : legenda,
  }))
}

const ORIGEM_DA_MIDIA: Record<MidiaDaVistoria['alvoTipo'], string> = {
  contestacao: 'Enviada pelo inquilino na contestação',
  adendo: 'Anexada a um adendo',
  ocorrencia: 'Registrada numa ocorrência',
  item: 'De um item que não está mais no laudo',
}
const ORDEM_DA_ORIGEM: readonly MidiaDaVistoria['alvoTipo'][] = ['contestacao', 'adendo', 'ocorrencia', 'item']

/**
 * Mídia confirmada que não abre em nenhum item do laudo: a do inquilino na contestação, a de adendo e ocorrência,
 * e a de item que saiu do laudo. Com as fotos indo para junto de cada item, estas ficavam sem lugar na tela. A
 * legenda diz a origem, porque é ela que muda o peso da foto: prova do inquilino não é registro do vistoriador.
 * `jaNaTela` tira o que outro bloco já mostra (na contestada, a foto do inquilino ao lado do item contestado):
 * a mesma prova duas vezes, uma com o item e outra solta, parece duas provas.
 */
export function outrasMidias(midias: MidiaDaVistoria[], itensDoLaudo: ReadonlySet<string>, jaNaTela: ReadonlySet<string> = new Set()): MidiaNaTela[] {
  const fora = midias.filter((m) => m.confirmada && !jaNaTela.has(m.id) && !(m.alvoTipo === 'item' && itensDoLaudo.has(m.alvoId)))
  return ORDEM_DA_ORIGEM.flatMap((origem) => {
    const grupo = fora.filter((m) => m.alvoTipo === origem)
    return grupo.map((m, i) => ({
      id: m.id,
      tipo: m.tipo,
      mime: m.mime,
      legenda: grupo.length > 1 ? `${ORIGEM_DA_MIDIA[origem]} · ${i + 1} de ${grupo.length}` : ORIGEM_DA_MIDIA[origem],
    }))
  })
}

/** Abaixo disto a foto está tão escura que o gestor não confere nada nela: a tela avisa. Valor de partida, ajustável. */
export const LIMIAR_FOTO_ESCURA = 0.12

/** Luminância relativa média (0 a 1) de pixels RGBA, pesos Rec. 709, sem gama; o alfa não entra. */
export function luminanciaMedia(rgba: Uint8ClampedArray): number {
  const n = Math.floor(rgba.length / 4)
  if (n === 0) return 0
  let soma = 0
  for (let i = 0; i < n * 4; i += 4) soma += 0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!
  return soma / n / 255
}

export const fotoEscura = (luminancia: number): boolean => luminancia < LIMIAR_FOTO_ESCURA

/**
 * `.mov` do iPhone costuma ser HEVC, que parte dos navegadores não toca; `canPlayType` vazio é a resposta
 * honesta. Recebe a função por parâmetro para testar sem DOM.
 */
export function videoToca(mime: string, canPlayType: (mime: string) => string): boolean {
  return canPlayType(mime) !== ''
}

// ---------------------------------------------------------------- campo

/**
 * Mídias de um item no campo: as confirmadas no servidor e, depois delas, as que ainda estão no aparelho
 * (`noAparelho`). Sem as do aparelho o vistoriador não via a foto que acabou de tirar e tirava outra. O id que
 * já está no servidor vence a cópia local: entre o «ok» do envio e o aparelho apagar os bytes, as duas existem.
 */
export function midiasDoItemNoCampo(
  servidor: Pick<MidiaDaVistoria, 'id' | 'alvoTipo' | 'alvoId' | 'tipo' | 'mime' | 'confirmada'>[],
  aparelho: { midiaId: string; alvoId: string; tipo: 'foto' | 'video'; mime: string }[],
  itemId: string,
  legenda: string,
): MidiaNaTela[] {
  const doServidor = servidor.filter((m) => m.confirmada && m.alvoTipo === 'item' && m.alvoId === itemId)
  const noServidor = new Set(doServidor.map((m) => m.id))
  const todas = [
    ...doServidor.map((m) => ({ id: m.id, tipo: m.tipo, mime: m.mime })),
    ...aparelho.filter((m) => m.alvoId === itemId && !noServidor.has(m.midiaId)).map((m) => ({ id: m.midiaId, tipo: m.tipo, mime: m.mime, noAparelho: true })),
  ]
  return todas.map((m, i) => ({ ...m, legenda: todas.length > 1 ? `${legenda} · ${i + 1} de ${todas.length}` : legenda }))
}

/** O que o aparelho ainda tem desta vistoria. `fotos` + `videos` vêm da lista local, que pode chegar depois de `midias`. */
export interface EnvioDoAparelho {
  midias: number
  fotos: number
  videos: number
  laudo: boolean
  recusados: number
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/**
 * «3 fotos», «2 fotos e 1 vídeo». Se a lista local ainda não bateu com a fila (acabou de mudar), diz «arquivos»:
 * chamar de vídeo o que é foto, por um instante, é pior do que ser genérico.
 */
function rotuloMidias(e: EnvioDoAparelho): string {
  if (!e.midias) return ''
  if (e.fotos + e.videos !== e.midias) return plural(e.midias, 'arquivo', 'arquivos')
  return [e.fotos ? plural(e.fotos, 'foto', 'fotos') : '', e.videos ? plural(e.videos, 'vídeo', 'vídeos') : ''].filter(Boolean).join(' e ')
}

export type SeloDeEnvio = { tipo: 'enviado' | 'aguardando' | 'recusado'; rotulo: string; falado: string }

/**
 * Selo do topo do campo. Recusa vence espera: a espera se resolve sozinha, a recusa pede decisão. `falado` muda
 * só com a situação (e com o sinal), nunca com a contagem: o leitor de tela anunciaria cada foto que sobe, e
 * numa vistoria de 60 fotos isso é ruído o tempo todo.
 */
export function seloDeEnvio(e: EnvioDoAparelho, semRede: boolean): SeloDeEnvio {
  if (e.recusados) return { tipo: 'recusado', rotulo: plural(e.recusados, 'recusado', 'recusados'), falado: 'Há envio recusado. Veja o envio deste aparelho.' }
  const midias = rotuloMidias(e)
  if (midias || e.laudo) {
    return { tipo: 'aguardando', rotulo: `${midias || 'Laudo'} aguardando envio`, falado: semRede ? 'Sem sinal. O envio espera no aparelho.' : 'Envio aguardando.' }
  }
  return { tipo: 'enviado', rotulo: 'Tudo enviado', falado: 'Tudo enviado.' }
}

/**
 * Por que Enviar e Publicar estão travados, para ir DENTRO do botão. `null` é exatamente «a fila da vistoria
 * vazia e fora da cópia do aparelho» (`podeFinalizar && !daCopia`). Itens sem estado não travam: é a regra de
 * hoje (`fila.podeFinalizar`), e travar por eles seria regra nova. Sem rede vem primeiro porque é a única que o
 * vistoriador não resolve na tela; recusa antes de espera, porque não se resolve sozinha.
 */
export function motivoDaTrava(e: EnvioDoAparelho, daCopia: boolean): string | null {
  if (daCopia) return 'Precisa de sinal'
  if (e.recusados) return 'Resolva o que foi recusado'
  const midias = rotuloMidias(e)
  if (midias) return `Espera ${midias} ${e.midias === 1 ? 'subir' : 'subirem'}`
  if (e.laudo) return 'Espera o laudo subir'
  return null
}

/**
 * Por que a câmera está travada. Fora do app só trava com o servidor de verdade (`exigeApp`): no demo a captura
 * segue para dar para experimentar no computador. Sem armazenamento vem primeiro porque nem o app resolve na
 * mesma janela.
 */
export function motivoCapturaBloqueada(s: { foraDoApp: boolean; exigeApp: boolean; semArmazenamento: boolean; conflito: boolean }): string | null {
  if (s.semArmazenamento) return 'Navegador sem armazenamento'
  if (s.foraDoApp && s.exigeApp) return 'Abra pelo app instalado'
  if (s.conflito) return 'Escolha a cópia do laudo antes'
  return null
}

export type AmareloDoCampo = 'proximo' | 'enviar' | 'foto' | null

/**
 * Qual botão do campo leva o amarelo (um por tela). Devolvida com item por avaliar: «Ir ao 1º item por avaliar»,
 * porque a fila vazia logo ao abrir faria Enviar convidar a reenviar sem corrigir. Com item por avaliar e câmera
 * livre, a Foto do próximo item: numa vistoria recém-aberta a fila também está vazia, e Enviar amarelo com 0 de
 * 67 itens avaliados era o convite errado. Só com tudo avaliado o amarelo vai para Enviar (itens sem estado não
 * travam o envio, mas não ganham o destaque). Nada disponível, nenhum: amarelo num botão que não age ensina a
 * ignorar o amarelo.
 */
export function amareloDoCampo(s: { devolvida: boolean; temNaoAvaliado: boolean; podeEnviar: boolean; podeCapturar: boolean }): AmareloDoCampo {
  if (s.devolvida && s.temNaoAvaliado) return 'proximo'
  if (s.temNaoAvaliado && s.podeCapturar) return 'foto'
  if (s.podeEnviar) return 'enviar'
  return null
}

/**
 * O único item cuja Foto fica amarela: o mesmo que o «Próximo item não avaliado» da barra aponta (mesmo
 * `depoisDe`), para o destaque e o atalho não discordarem. Amarela em todo item do ambiente aberto, ela deixava
 * de dizer qual é a próxima ação, que é para o que o amarelo existe.
 */
export function fotoEmDestaque(laudo: LaudoVistoria, depoisDe: string | null, amarelo: AmareloDoCampo): string | null {
  return amarelo === 'foto' ? (proximoNaoAvaliado(laudo, depoisDe)?.itemId ?? null) : null
}
