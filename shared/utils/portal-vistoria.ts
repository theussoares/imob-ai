import { FUSO_GESTAO, rotuloQuando } from '~~/layers/gestao/domain/fuso'
import type { DesfechoVistoriaPortal, PapelVistoriaPortal, VistoriaPortalComum } from '~~/shared/models/portal-vistoria'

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
 */
export function destinoDepoisDoLogin(volta: unknown): string {
  const padrao = '/area-cliente'
  if (typeof volta !== 'string' || !volta.startsWith('/area-cliente/')) return padrao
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
