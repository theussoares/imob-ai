import { FUSO_GESTAO, rotuloQuando } from '~~/layers/gestao/domain/fuso'
import type { EstadoVistoria, LaudoVistoria } from '~~/layers/gestao/domain/types'
import { MSG_PRAZO_ENCERRADO } from '~~/layers/gestao/domain/vistoria-estados'
import { compararLaudos, type LaudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import type {
  DesfechoVistoriaPortal,
  MidiaVistoriaPortal,
  OcorrenciaPortal,
  PapelVistoriaPortal,
  ResumoVistoriaPortal,
  VistoriaPortalComum,
} from '~~/shared/models/portal-vistoria'
import { statusDe, textoDoServidor } from './portal-falha'

/**
 * Textos da vistoria na Área do Cliente. Funções puras: a tela só escolhe onde mostrar.
 *
 * As datas saem no relógio da imobiliária (`FUSO_GESTAO`), não no do navegador: o prazo é um instante, e quem
 * lê a frase em outro fuso responderia contando com uma hora que não é a do servidor que decide.
 */

/** «07/12» e «12:00» a partir do mesmo rótulo do gestão, para o portal e o painel nunca discordarem do dia. */
function diaEHora(iso: string): { dia: string; hora: string } {
  const [data, hora] = rotuloQuando(iso, FUSO_GESTAO).split(' ')
  return { dia: data!.slice(0, 5), hora: hora! }
}

/**
 * «Faltam 5 dias», «Falta 1 hora»: quanto resta do prazo, sempre arredondado PARA BAIXO. Arredondar para cima
 * diria «Faltam 2 dias» a quem tem 1 dia e 2 horas, e a pessoa deixaria para o último dia achando que sobra um.
 * `null` no instante do prazo ou depois: quem diz que venceu é o estado efetivo do servidor, não esta contagem.
 */
export function contagemDoPrazo(prazoAte: string, agora: Date): string | null {
  const ms = new Date(prazoAte).getTime() - agora.getTime()
  if (!(ms > 0)) return null
  const horas = Math.floor(ms / 3_600_000)
  if (horas < 1) return 'Falta menos de 1 hora'
  if (horas < 24) return horas === 1 ? 'Falta 1 hora' : `Faltam ${horas} horas`
  const dias = Math.floor(horas / 24)
  return dias === 1 ? 'Falta 1 dia' : `Faltam ${dias} dias`
}

/** «até 15/12 às 18:00 (horário de Mato Grosso do Sul)»: o relógio nomeado, para quem lê de outro fuso não duvidar da hora. */
export function frasePrazo(prazoAte: string): string {
  const { dia, hora } = diaEHora(prazoAte)
  return `até ${dia} às ${hora} (horário de Mato Grosso do Sul)`
}

/** «07/12/2026», no relógio da imobiliária: a data de publicação e de envio que a tela mostra. */
export const dataDaVistoria = (iso: string): string => rotuloQuando(iso, FUSO_GESTAO).split(' ')[0]!

type Situacao = Pick<VistoriaPortalComum, 'estado' | 'prazoAte'> & { desfecho: DesfechoVistoriaPortal | null }

/**
 * A frase da situação. O estado chega efetivo do servidor (publicada de prazo vencido já é decurso), então aqui
 * não se recalcula prazo: duas regras de vencimento, uma no servidor e outra na tela, discordariam no minuto
 * exato do prazo.
 */
export function rotuloSituacao(s: Situacao, papel: PapelVistoriaPortal): string {
  const em = s.desfecho ? ` em ${diaEHora(s.desfecho.em).dia}` : ''
  switch (s.estado) {
    case 'publicada': {
      if (!s.prazoAte) return 'Publicada'
      const { dia, hora } = diaEHora(s.prazoAte)
      return papel === 'inquilino' ? `Aguardando sua resposta até ${dia} às ${hora}` : `Aguardando a resposta do inquilino até ${dia} às ${hora}`
    }
    case 'aceita':
      return `Aceita${em}`
    case 'aprovada_por_decurso':
      return `Aprovada por decurso de prazo${em}`
    case 'contestada':
      return 'Contestada: a imobiliária está analisando'
    case 'substituida':
      return 'Substituída por uma nova vistoria'
    default:
      // Rascunho e revisão nunca chegam ao portal (o servidor filtra); se chegarem, nada de frase inventada.
      return ''
  }
}

export const ROTULO_TIPO_VISTORIA = { entrada: 'Vistoria de entrada', saida: 'Vistoria de saída' } as const

/**
 * Para onde o login devolve. Só caminho da própria Área do Cliente: `?volta=` vem da URL, e aceitar qualquer
 * destino faria do login um redirecionamento aberto (o link de phishing manda a pessoa, logo depois da senha,
 * para um site que imita a imobiliária). Barra dupla, barra invertida e `..` caem fora porque o navegador as
 * resolve para outro host ou outra pasta. O próprio login também cai fora, para não voltar a ele em laço.
 *
 * A Início com query (`/area-cliente?l=&p=`) também entra: é o link do e-mail de «acesso liberado», que abre o
 * contrato certo. Sem ela o login descartava a query e quem tem vários contratos caía no seletor.
 */
export function destinoDepoisDoLogin(volta: unknown): string {
  const padrao = '/area-cliente'
  if (typeof volta !== 'string' || !(volta.startsWith('/area-cliente/') || volta.startsWith('/area-cliente?'))) return padrao
  if (volta.includes('//') || volta.includes('\\') || volta.includes('..')) return padrao
  if (volta.startsWith('/area-cliente/login')) return padrao
  return volta
}

export interface MidiaDoRascunho {
  id: string
  estado: 'enviando' | 'confirmada' | 'falhou'
}
export interface ItemDoRascunho {
  texto: string
  midias: MidiaDoRascunho[]
}

/**
 * O rascunho que a tela acumula vira o corpo do envio. Item aberto e deixado em branco fica de fora, e não
 * derruba a contestação inteira com um 422. A ordem é a do laudo, e não a do clique, para a imobiliária ler
 * na mesma ordem do documento. Foto ainda subindo ou que falhou trava o envio: ir sem ela seria contestar sem
 * a prova que a pessoa achou que anexou.
 */
export function itensParaEnviar(
  ordem: readonly string[],
  rascunho: Readonly<Record<string, ItemDoRascunho>>,
): { ok: true; itens: { itemId: string; texto: string; midiaIds: string[] }[] } | { ok: false; erro: string } {
  const preenchidos = ordem.filter((id) => rascunho[id]?.texto.trim())
  const midias = preenchidos.flatMap((id) => rascunho[id]!.midias)
  if (midias.some((m) => m.estado === 'enviando')) return { ok: false, erro: 'Aguarde as fotos terminarem de enviar.' }
  if (midias.some((m) => m.estado === 'falhou')) return { ok: false, erro: 'Remova ou reenvie as fotos que falharam.' }
  if (!preenchidos.length) return { ok: false, erro: 'Escreva o que você contesta em ao menos um item.' }
  return {
    ok: true,
    itens: preenchidos.map((id) => ({ itemId: id, texto: rascunho[id]!.texto.trim(), midiaIds: rascunho[id]!.midias.map((m) => m.id) })),
  }
}

/**
 * Textos fixos da vistoria. Os seis primeiros são jurídicos, aprovados palavra por palavra (spec da Área do
 * Cliente, «Textos jurídicos»): ficam aqui, num lugar só, e o teste os compara com a spec, para ninguém
 * «melhorar» a redação numa tela e mudar o que o inquilino lê ao aceitar ou contestar.
 */
export const TEXTO_VISTORIA = {
  semPrazo: 'Publicada. O prazo de 5 dias não está correndo. Você já pode conferir e responder.',
  ciencia:
    'Registramos a data e a hora em que você abriu este laudo pela primeira vez. O prazo de 5 dias conta do envio do aviso por e-mail, não da abertura.',
  folhaContestacao:
    'Depois de enviada, a contestação não pode ser editada nem retirada. A imobiliária analisa e pode corrigir o laudo por adendo ou por nova vistoria; se corrigir, você recebe um e-mail e um novo prazo para responder.',
  contestada: 'Contestada: a imobiliária está analisando. Se ela corrigir o laudo, você recebe um e-mail.',
  tituloAceite: 'Aceitar o laudo como está?',
  folhaAceite:
    'Depois do aceite, este laudo não pode mais ser contestado pela Área do Cliente. Defeito que não dava para ver na vistoria pode ser informado à imobiliária a qualquer momento.',
  silencio: 'Sem resposta no prazo, a vistoria vale como aceita.',
  fiador: 'Vistorias não ficam disponíveis para fiador.',
  aceitaDetalhe: 'Você aceitou o laudo como está.',
  decursoDetalhe: 'O prazo terminou sem resposta, e a vistoria vale como aceita.',
  substituidaDetalhe: 'Este laudo e a sua resposta ficam no histórico. A nova aparece em Vistorias quando for publicada, e você recebe um e-mail.',
  nadaContestada: 'Nada a fazer agora: a imobiliária está analisando.',
  nadaProprietario: 'Nada a fazer aqui: quem responde é o inquilino.',
  encerradaPodeResponder: 'A vistoria de saída ainda pode ser aceita ou contestada até o fim do prazo.',
  privacidadeProblema: 'Só você e a imobiliária veem: nem o proprietário, nem quem aluga com você, nem o vistoriador.',
} as const

/**
 * Símbolo ao lado da situação. Além da cor, para quem não distingue cor (a lista não pode depender só dela).
 * Publicada sem prazo é «i» e não «↑»: nada está pendente de resposta com relógio correndo, e a seta de
 * «pendente» faria a pessoa achar que há pressa.
 */
export function simboloDaSituacao(estado: EstadoVistoria, prazoAte: string | null): '↑' | '✓' | '→' | 'i' | '' {
  switch (estado) {
    case 'publicada':
      return prazoAte ? '↑' : 'i'
    case 'aceita':
    case 'aprovada_por_decurso':
      return '✓'
    case 'contestada':
      return '↑'
    case 'substituida':
      return '→'
    default:
      return ''
  }
}

/** `frasePrazo` com a inicial maiúscula, para abrir frase: «Até 15/12 às 18:00 (horário de Mato Grosso do Sul)». */
export function fraseAte(prazoAte: string): string {
  const f = frasePrazo(prazoAte)
  return f.charAt(0).toUpperCase() + f.slice(1)
}

/**
 * A lista sobe as publicadas. O servidor ordena por data, o que enterra a pendente atrás de laudos já
 * resolvidos, e o prazo dela corre sozinho. `Array.prototype.sort` é estável, então a ordem por data se
 * mantém dentro de cada grupo; copia-se para não mexer na lista reativa de quem chama.
 */
export function ordenarParaLista<T extends Pick<ResumoVistoriaPortal, 'estado'>>(itens: readonly T[]): T[] {
  const peso = (i: T) => (i.estado === 'publicada' ? 0 : 1)
  return [...itens].sort((a, b) => peso(a) - peso(b))
}

/**
 * Ids dos itens da saída que mudaram em relação à entrada. Reaproveita `compararLaudos` (a mesma regra do
 * painel), em vez de comparar campo a campo aqui: duas definições de «mudou» acabariam discordando.
 */
export function itensQueMudaram(entrada: LaudoVigente | undefined, laudo: LaudoVistoria): Set<string> {
  const ids = new Set<string>()
  if (!entrada) return ids
  for (const g of compararLaudos(entrada, laudo)) for (const i of g.itens) if (i.tipo === 'mudou' && i.saida) ids.add(i.saida.id)
  return ids
}

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`

/**
 * «12 itens · 8 fotos · 1 vídeo · 1 mudou»: o que o ambiente tem, numa linha, para a pessoa decidir onde abrir.
 * Parte com zero some, porque «0 fotos» é ruído; os itens ficam sempre. Mídia de adendo ou de contestação não
 * entra: a contagem é do que o laudo mostra no item.
 */
export function rotuloDoAmbiente(
  a: { itens: readonly { id: string }[] },
  midias: readonly Pick<MidiaVistoriaPortal, 'alvoTipo' | 'alvoId' | 'tipo'>[],
  mudaram: ReadonlySet<string> | null,
): string {
  const ids = new Set(a.itens.map((i) => i.id))
  const doAmbiente = midias.filter((m) => m.alvoTipo === 'item' && ids.has(m.alvoId))
  const fotos = doAmbiente.filter((m) => m.tipo === 'foto').length
  const videos = doAmbiente.filter((m) => m.tipo === 'video').length
  const partes = [plural(a.itens.length, 'item', 'itens')]
  if (fotos) partes.push(plural(fotos, 'foto', 'fotos'))
  if (videos) partes.push(plural(videos, 'vídeo', 'vídeos'))
  if (mudaram) {
    const n = a.itens.filter((i) => mudaram.has(i.id)).length
    partes.push(n === 0 ? 'nada mudou' : n === 1 ? '1 mudou' : `${n} mudaram`)
  }
  return partes.join(' · ')
}

/**
 * Ambiente que abre ao contestar: o do primeiro item (na ordem do laudo) que mudou desde a entrada, que é onde
 * o inquilino mais provavelmente discorda. Sem mudança, o primeiro ambiente; laudo vazio, `null`.
 */
export function ambienteParaContestar(laudo: LaudoVistoria, mudaram: ReadonlySet<string>): string | null {
  for (const a of laudo.ambientes) if (a.itens.some((i) => mudaram.has(i.id))) return a.id
  return laudo.ambientes[0]?.id ?? null
}

/** Maior atraso que `setTimeout` aceita (2^31 - 1 ms, ~24,8 dias). */
const TETO_TIMEOUT_MS = 2_147_483_647

/**
 * Quanto falta para o prazo, para a tela agendar a virada de estado. Acima do teto do `setTimeout`, o navegador
 * estoura o inteiro de 32 bits e dispara na hora, o que recarregaria a página em laço; por isso o valor é
 * limitado (a tela reagenda quando o timer vence). `null` sem prazo ou já vencido: quem declara o vencimento é o
 * servidor, a tela não inventa um.
 */
export function msAtePrazo(prazoAte: string | null, agora: Date): number | null {
  if (!prazoAte) return null
  const ms = new Date(prazoAte).getTime() - agora.getTime()
  if (!(ms > 0)) return null
  return Math.min(ms, TETO_TIMEOUT_MS)
}

export type SaidaResposta = 'reenviar' | 'prazo' | 'recarregar'

/**
 * Falha ao aceitar ou contestar e a saída que a tela oferece. O 409 de prazo é o único que vem com a frase
 * exata de `MSG_PRAZO_ENCERRADO`; outro 409 é a vistoria que mudou (nova versão, contestação já gravada) e só
 * recarregar mostra o estado real. 422 e 503 trazem a frase do servidor porque nada foi gravado e reenviar é
 * seguro. Nos demais casos não se mostra o texto do servidor (404 do portal é genérico de propósito, ver
 * `portal-falha.ts`), e a frase fala em conexão, que é a causa mais provável.
 */
export function falhaDaResposta(e: unknown): { mensagem: string; saida: SaidaResposta } {
  const status = statusDe(e)
  const texto = textoDoServidor(e)
  if (status === 409) {
    if (texto === MSG_PRAZO_ENCERRADO) return { mensagem: MSG_PRAZO_ENCERRADO, saida: 'prazo' }
    return { mensagem: texto || 'A vistoria mudou enquanto você respondia. Recarregue a página.', saida: 'recarregar' }
  }
  if (status === 422 || status === 503) {
    return { mensagem: texto || 'Não foi possível registrar sua resposta agora. Nada foi gravado: envie de novo.', saida: 'reenviar' }
  }
  return { mensagem: 'Não foi possível registrar sua resposta agora. Verifique sua conexão e tente de novo.', saida: 'reenviar' }
}

/** «2 relatos · 1 ainda não visto»: o que interessa ao inquilino é se a imobiliária já olhou. */
export function resumoDosRelatos(lista: readonly Pick<OcorrenciaPortal, 'vistaEm'>[]): string {
  if (!lista.length) return 'Nenhum relato ainda'
  const total = plural(lista.length, 'relato', 'relatos')
  const naoVistos = lista.filter((r) => !r.vistaEm).length
  if (!naoVistos) return total
  return `${total} · ${naoVistos} ainda ${naoVistos === 1 ? 'não visto' : 'não vistos'}`
}

/** «79 de 2000 caracteres»: o teto à vista, para a pessoa não descobrir o limite ao perder o texto no envio. */
export const contadorDeCaracteres = (n: number, max: number): string => `${n} de ${max} caracteres`
