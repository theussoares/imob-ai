/**
 * Ciclo da vistoria: quem pode levar de um estado a outro, quem escreve o laudo em cada estado e o
 * prazo de ciência do inquilino.
 *
 * Domínio puro: o servidor chama `transicionar` antes de gravar e devolve o `status` dela. Assim a
 * regra mora num lugar só, e o teste de Node cobre o que o endpoint vai recusar.
 */
import type { EstadoVistoria } from './types'

/** Dias corridos para o inquilino aceitar ou contestar. Fixado com a Olmi; o contrato dela precisa prever. */
export const PRAZO_CIENCIA_DIAS = 5

const DIA_MS = 24 * 60 * 60 * 1000

export interface CicloVistoria {
  estado: EstadoVistoria
  /** `gestao_members.id` do vistoriador atribuído; reatribuir troca e tira o direito do aparelho antigo. */
  vistoriadorId: string | null
  publicadaEm: string | null
  /** Quando o provedor aceitou o e-mail de publicação. É daqui, e não do clique em publicar, que o prazo corre. */
  emailEnviadoEm: string | null
  prazoAte: string | null
}

export type AcaoVistoria =
  | 'enviarRevisao'
  | 'devolver'
  | 'publicar'
  | 'registrarEmail'
  | 'aceitar'
  | 'contestar'
  | 'decurso'
  | 'substituir'
  | 'publicarAdendo'
  | 'registrarContestacao'

/**
 * Quem age. `sistema` é o cron do decurso: ele não é membro nem inquilino, e fingir que é um dos dois
 * deixaria o evento de auditoria com um autor que não fez nada.
 */
export type AtorVistoria =
  | { tipo: 'membro'; id: string; podeGerir: boolean; podePublicarDireto: boolean }
  | { tipo: 'inquilino'; portalUserId: string }
  | { tipo: 'sistema' }

export type ResultadoTransicao = { ok: true; ciclo: CicloVistoria } | { ok: false; erro: string; status: 403 | 409 }

export const MSG_PRAZO_ENCERRADO = 'O prazo para responder terminou.'

export function prazoDe(emailEnviadoEm: string): string {
  return new Date(new Date(emailEnviadoEm).getTime() + PRAZO_CIENCIA_DIAS * DIA_MS).toISOString()
}

/** O instante exato do prazo ainda vale: vencido é estritamente depois. */
const prazoVencido = (c: Pick<CicloVistoria, 'prazoAte'>, agora: Date) => c.prazoAte !== null && agora.getTime() > new Date(c.prazoAte).getTime()

/**
 * Estado que a tela mostra. O cron que materializa o decurso é diário; sem isto, o inquilino veria
 * «aguardando sua resposta» por até um dia depois do prazo. Sem `prazoAte` (e-mail não saiu) nunca
 * vence: o prazo não corre para quem não foi avisado.
 */
export function estadoEfetivo(c: Pick<CicloVistoria, 'estado' | 'prazoAte'>, agora: Date): EstadoVistoria {
  return c.estado === 'publicada' && prazoVencido(c, agora) ? 'aprovada_por_decurso' : c.estado
}

/**
 * Desfecho que o laudo impresso registra, com a data: aceite expresso ou decurso do prazo. Fonte única para o
 * gestão e para a Área do Cliente, que antes calculavam cada um o seu e discordavam da data.
 *
 * A data do decurso é o `prazoAte`, e não o `criado_em` do evento que o cron grava: a ciência valeu no
 * instante em que o prazo venceu. Com a data do evento, a tela mostrava o prazo até o cron rodar e a hora do
 * cron depois (cron parado alguns dias afastaria a data na mesma medida); e um evento que falhasse depois de
 * o estado ter sido gravado deixaria o laudo sem desfecho para sempre, porque o cron não volta a uma linha
 * que já não está publicada. O aceite não tem prazo que o date: a data é a do último evento `aceita`.
 */
export function desfechoDe(
  c: Pick<CicloVistoria, 'estado' | 'prazoAte'>,
  eventos: readonly { tipo: string; criadoEm: string }[],
  agora: Date,
): { tipo: 'aceite' | 'decurso'; em: string } | null {
  const efetivo = estadoEfetivo(c, agora)
  if (efetivo === 'aprovada_por_decurso') return c.prazoAte ? { tipo: 'decurso', em: c.prazoAte } : null
  if (efetivo !== 'aceita') return null
  const ev = eventos.filter((e) => e.tipo === 'aceita').at(-1)
  return ev ? { tipo: 'aceite', em: ev.criadoEm } : null
}

/** O SHA-256 do laudo publicado e dos adendos, como o banco os calculou ao gravar a transição (0069). */
export interface IntegridadeLaudo {
  laudoSha256: string
  /** Do último adendo publicado; nulo sem adendo. */
  adendosSha256: string | null
}

const HEX64 = /^[0-9a-f]{64}$/
const hashEm = (e: { dados?: Record<string, unknown> } | undefined, chave: string): string | null => {
  const h = e?.dados?.[chave]
  return typeof h === 'string' && HEX64.test(h) ? h : null
}

/**
 * Lido do evento `publicada` e do último `adendo_publicado`, e não recalculado na tela: o hash vale como prova
 * por ter sido gravado no instante da publicação, pelo banco, junto do estado. Recalcular do laudo de agora só
 * provaria que o laudo de agora é igual a si mesmo. Nulo para a vistoria publicada antes da 0069, que não tem o
 * hash no evento: o papel não inventa um.
 */
export function integridadeDoLaudo(eventos: readonly { tipo: string; dados?: Record<string, unknown> }[]): IntegridadeLaudo | null {
  const laudo = hashEm(eventos.filter((e) => e.tipo === 'publicada').at(-1), 'laudoSha256')
  if (!laudo) return null
  return { laudoSha256: laudo, adendosSha256: hashEm(eventos.filter((e) => e.tipo === 'adendo_publicado').at(-1), 'adendosSha256') }
}

/**
 * Os eventos do ciclo de ciência que vale agora: os posteriores ao último `adendo_publicado` (todos, sem adendo).
 * A contestação que o adendo respondeu e a abertura do laudo antes da correção são história, não a resposta ao
 * laudo de hoje: sem este corte, o portal diria «você contestou» sobre o laudo corrigido, o reenvio de uma
 * contestação nova acharia o evento da antiga e daria 409, e a abertura antiga passaria por ciência do adendo.
 * Pela posição na lista, que vem por `criado_em` crescente do banco.
 */
export function eventosDoCiclo<E extends { tipo: string }>(eventos: readonly E[]): E[] {
  let ultimo = -1
  eventos.forEach((e, i) => {
    if (e.tipo === 'adendo_publicado') ultimo = i
  })
  return eventos.slice(ultimo + 1)
}

const ehVistoriadorAtribuido = (c: CicloVistoria, a: AtorVistoria) => a.tipo === 'membro' && c.vistoriadorId !== null && a.id === c.vistoriadorId
const gere = (a: AtorVistoria) => a.tipo === 'membro' && a.podeGerir

/**
 * Só o vistoriador atribuído escreve, e só no campo (rascunho ou devolvida). Enviado para revisão, o laudo é
 * o que foi constatado no imóvel e ninguém mais o altera: a imobiliária publica ou devolve com o motivo, e
 * depois de publicado só muda por adendo ou nova vistoria. A versão anterior deixava o escritório editar na
 * revisão; foi descartada porque o laudo publicado deixaria de ser o que o vistoriador viu, sem rastro de
 * quem mudou o quê (a devolução, ao contrário, fica no histórico com o motivo).
 */
export function podeGravarLaudo(c: CicloVistoria, ator: AtorVistoria): boolean {
  switch (c.estado) {
    case 'rascunho':
    case 'devolvida':
      return ehVistoriadorAtribuido(c, ator)
    default:
      return false
  }
}

interface Regra {
  /** Mensagem do 403 quando o ator não pode; `null` = pode. */
  negado: (c: CicloVistoria, ator: AtorVistoria) => string | null
  /** Mensagem do 409 quando o momento não permite (prazo); `null` = permite. */
  bloqueado?: (c: CicloVistoria, agora: Date) => string | null
  efeito: (c: CicloVistoria, agora: Date) => CicloVistoria
}

const MSG_SO_VISTORIADOR = 'Só o vistoriador atribuído pode fazer isso nesta vistoria.'
const MSG_SO_GESTAO = 'Você não tem permissão para revisar vistorias.'
const MSG_SO_INQUILINO = 'Só o inquilino pode responder à vistoria.'

const para = (estado: EstadoVistoria) => (c: CicloVistoria): CicloVistoria => ({ ...c, estado })

const enviarRevisao: Regra = {
  negado: (c, a) => (ehVistoriadorAtribuido(c, a) ? null : MSG_SO_VISTORIADOR),
  efeito: para('em_revisao'),
}

const publicar = (c: CicloVistoria, agora: Date): CicloVistoria => ({
  ...c,
  estado: 'publicada',
  publicadaEm: agora.toISOString(),
  // O prazo só abre quando o e-mail sai (`registrarEmail`); publicar zera para não herdar prazo velho.
  emailEnviadoEm: null,
  prazoAte: null,
})

// Pular a revisão é o fluxo 1 da Olmi; quem escreve o rascunho é o vistoriador, então exigir também ser
// o escritor impede outro vistoriador «confiável» de publicar o laudo alheio.
//
// Vale também para quem gere: no rascunho e na devolvida o laudo está em campo, e as fotos ainda na fila do
// aparelho do vistoriador não aparecem para a gestão. Publicar ali travaria o laudo incompleto, abriria o prazo
// do inquilino e devolveria 409 às fotos que iam subir — a spec garante o contrário («o servidor nunca publica
// laudo com foto ainda no celular»). A gestão publica a partir da revisão. Alternativa descartada: deixar a
// gestão publicar com uma confirmação «pode haver fotos não enviadas»; o custo do erro (adendo, e-mail e prazo
// novos) cai sobre o inquilino, e a saída para a gestão já existe: reatribuir a si e publicar como escritora
// (com `publicarVistoria`) ou enviar à revisão e publicar dali.
const publicarDireto: Regra = {
  negado: (c, a) => {
    if (a.tipo !== 'membro' || !a.podePublicarDireto) return 'Você não tem permissão para publicar sem revisão.'
    return ehVistoriadorAtribuido(c, a) ? null : MSG_SO_VISTORIADOR
  },
  efeito: publicar,
}

const respostaDoInquilino = (destino: EstadoVistoria): Regra => ({
  negado: (_c, a) => (a.tipo === 'inquilino' ? null : MSG_SO_INQUILINO),
  bloqueado: (c, agora) => (prazoVencido(c, agora) ? MSG_PRAZO_ENCERRADO : null),
  efeito: para(destino),
})

export const MSG_CONTESTACAO_FORA_DO_PRAZO = 'A contestação foi recebida depois do prazo. Ela não muda o desfecho da vistoria.'

/**
 * Contestação entregue no balcão, por carta ou por e-mail, que a imobiliária lança no sistema (cláusula do
 * contrato que admite esse canal). O `agora` desta ação é o instante em que a imobiliária RECEBEU, e não o do
 * lançamento: a carta entregue no 4º dia e lançada no 7º foi feita no prazo. Por isso vale também sobre a
 * aprovada por decurso, que o cron gravou sem saber da carta.
 *
 * A alternativa descartada foi uma ação «prorrogar prazo»: ela deixaria a contestação de fora do sistema, e o
 * que a imobiliária precisa provar é justamente o que o inquilino contestou e quando.
 */
const registrarContestacao: Regra = {
  negado: (_c, a) => (gere(a) ? null : MSG_SO_GESTAO),
  bloqueado: (c, recebidaEm) => (prazoVencido(c, recebidaEm) ? MSG_CONTESTACAO_FORA_DO_PRAZO : null),
  efeito: para('contestada'),
}

const TRANSICOES: Record<EstadoVistoria, Partial<Record<AcaoVistoria, Regra>>> = {
  rascunho: { enviarRevisao, publicar: publicarDireto },
  devolvida: { enviarRevisao, publicar: publicarDireto },
  em_revisao: {
    devolver: { negado: (_c, a) => (gere(a) ? null : MSG_SO_GESTAO), efeito: para('devolvida') },
    publicar: { negado: (_c, a) => (gere(a) ? null : MSG_SO_GESTAO), efeito: publicar },
  },
  publicada: {
    registrarEmail: {
      // Quem publicou dispara o e-mail: a imobiliária ou o vistoriador que publica direto.
      negado: (_c, a) => (a.tipo === 'membro' && (a.podeGerir || a.podePublicarDireto) ? null : MSG_SO_GESTAO),
      // Reenviar depois do prazo aberto esticaria o prazo do inquilino sem ninguém decidir isso.
      bloqueado: (c) => (c.prazoAte !== null ? 'O e-mail desta vistoria já foi enviado e o prazo está correndo.' : null),
      efeito: (c, agora) => ({ ...c, emailEnviadoEm: agora.toISOString(), prazoAte: prazoDe(agora.toISOString()) }),
    },
    aceitar: respostaDoInquilino('aceita'),
    contestar: respostaDoInquilino('contestada'),
    decurso: {
      negado: (_c, a) => (a.tipo === 'inquilino' ? MSG_SO_GESTAO : null),
      bloqueado: (c, agora) => (prazoVencido(c, agora) ? null : 'O prazo desta vistoria ainda não terminou.'),
      efeito: para('aprovada_por_decurso'),
    },
    registrarContestacao,
  },
  contestada: {
    substituir: { negado: (_c, a) => (gere(a) ? null : MSG_SO_GESTAO), efeito: para('substituida') },
    // O adendo reabre a ciência sobre o laudo corrigido: volta a `publicada`, e só o e-mail do adendo abre o prazo
    // novo (`registrarEmail`). Ficar em `contestada` com o adendo pendurado, a outra forma que a spec admite,
    // obrigaria aceite, contestação e decurso a conhecerem um segundo estado de «aguardando o inquilino». A
    // `publicadaEm` não muda: é a data do laudo original, e o adendo leva a sua.
    publicarAdendo: {
      negado: (_c, a) => (gere(a) ? null : MSG_SO_GESTAO),
      efeito: (c) => ({ ...c, estado: 'publicada', emailEnviadoEm: null, prazoAte: null }),
    },
  },
  aceita: {},
  aprovada_por_decurso: { registrarContestacao },
  substituida: {},
}

export function transicionar(c: CicloVistoria, acao: AcaoVistoria, ator: AtorVistoria, agora: Date): ResultadoTransicao {
  const regra = TRANSICOES[c.estado][acao]
  if (!regra) return { ok: false, erro: 'Esta ação não vale para a vistoria no estado atual.', status: 409 }
  const negado = regra.negado(c, ator)
  if (negado) return { ok: false, erro: negado, status: 403 }
  const bloqueado = regra.bloqueado?.(c, agora)
  if (bloqueado) return { ok: false, erro: bloqueado, status: 409 }
  return { ok: true, ciclo: regra.efeito(c, agora) }
}
