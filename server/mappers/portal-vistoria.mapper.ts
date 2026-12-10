import { z } from 'zod'
import type { EventoVistoria, MidiaVistoria, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { desfechoDe, estadoEfetivo, eventosDoCiclo, integridadeDoLaudo } from '~~/layers/gestao/domain/vistoria-estados'
import type { LaudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import { laudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import { momentoDaContestacao } from '~~/layers/gestao/domain/vistoria-respostas'
import type {
  ItemContestadoPortal,
  MidiaVistoriaPortal,
  PapelVistoriaPortal,
  ResumoVistoriaPortal,
  VistoriaPortal,
  VistoriaPortalComum,
} from '~~/shared/models/portal-vistoria'

/**
 * Vistoria do gestão → Área do Cliente. Cada campo é copiado à mão, nunca por spread: o `VistoriaModulo` traz
 * `vistoriadorId` (o vistoriador pode ser terceiro contratado), o evento traz `ator` e `dados` inteiros, a mídia
 * traz `storagePath` e o remetente. Um `...v` aqui levaria tudo isso ao JSON do inquilino no primeiro campo novo,
 * e é por isso que `test/server/portal-vistoria-guardrail.test.ts` confere a lista fechada de chaves.
 */

export interface ExtrasVistoriaPortal {
  endereco: string
  /** Laudo vigente da entrada, só na saída. */
  entrada?: LaudoVigente
  midias: MidiaVistoria[]
  eventos: EventoVistoria[]
  /** Quem pede: a foto de contestação não anexada só volta para quem a enviou. */
  portalUserId: string
  /** Aceitar e contestar valem agora? Decidido pelo serviço com `transicionar`, a mesma regra que grava. */
  podeResponder: boolean
  agora: Date
}

export function resumoVistoriaParaPortal(v: VistoriaModulo, agora: Date): ResumoVistoriaPortal {
  return { id: v.id, tipo: v.tipo, estado: estadoEfetivo(v, agora), publicadaEm: v.publicadaEm, prazoAte: v.prazoAte }
}

/**
 * Mídia que cada papel vê. Item e adendo são o laudo, que os dois papéis recebem. Ocorrência é da locação, não
 * da vistoria, e nunca entra aqui. Pendente nunca: é upload que pode não ter chegado, e o servidor ainda não
 * abriu o arquivo.
 *
 * Contestação, só ao inquilino, e em dois casos: a que ele mesmo enviou, e a citada na contestação já enviada
 * (`anexadas`). A contestação é do lado locatário do contrato, e o texto dela já chega a todo inquilino da
 * locação; esconder do coinquilino a foto citada no texto deixaria na tela dele referências que dão 404. A foto
 * reservada e nunca anexada continua só de quem a enviou. O proprietário não vê contestação nenhuma (spec).
 */
export function midiaVisivelNoPortal(m: MidiaVistoria, papel: PapelVistoriaPortal, portalUserId: string, anexadas: ReadonlySet<string>): boolean {
  if (!m.confirmada) return false
  if (m.alvoTipo === 'item' || m.alvoTipo === 'adendo') return true
  if (m.alvoTipo !== 'contestacao' || papel !== 'inquilino') return false
  return (m.enviadoPor.tipo === 'portal_user' && m.enviadoPor.id === portalUserId) || anexadas.has(m.id)
}

export function midiaParaPortal(m: MidiaVistoria): MidiaVistoriaPortal {
  return {
    id: m.id,
    // Só chega aqui o que `midiaVisivelNoPortal` deixou passar: ocorrência fica de fora antes.
    alvoTipo: m.alvoTipo as MidiaVistoriaPortal['alvoTipo'],
    alvoId: m.alvoId,
    tipo: m.tipo,
    capturadaEm: m.capturadaEm,
    sha256: m.sha256,
  }
}

/** Forma fechada dos `dados` da contestação: o que mais estiver no jsonb (hoje nada) não sai daqui. */
const itensContestados = z.array(z.object({ itemId: z.string(), texto: z.string(), midiaIds: z.array(z.string()) }).strip())

function lerContestacao(ev: EventoVistoria): { enviadaEm: string; itens: ItemContestadoPortal[] } {
  const lido = itensContestados.safeParse(ev.dados.itens)
  // Evento malformado não derruba a leitura do laudo: o inquilino vê que contestou, sem os itens.
  const itens = lido.success ? lido.data.map((i) => ({ itemId: i.itemId, texto: i.texto, midiaIds: [...i.midiaIds] })) : []
  // A data de recebimento, na contestação que a imobiliária lançou por ter chegado fora da Área do Cliente.
  return { enviadaEm: momentoDaContestacao(ev), itens }
}

/**
 * A contestação do ciclo atual. Depois de um adendo, a contestação que ele respondeu é história: mostrá-la como a
 * resposta de agora diria «você contestou» sobre o laudo corrigido, que o inquilino ainda não respondeu.
 */
export function contestacaoDe(eventos: EventoVistoria[]): { enviadaEm: string; itens: ItemContestadoPortal[] } | null {
  const ev = eventosDoCiclo(eventos).filter((e) => e.tipo === 'contestada').at(-1)
  return ev ? lerContestacao(ev) : null
}

/**
 * Ids das fotos citadas em QUALQUER contestação enviada, de todos os ciclos: o segundo caso de
 * `midiaVisivelNoPortal`. A foto que o adendo usou como motivo continua sendo prova do lado locatário depois
 * dele; recortar pelo ciclo a esconderia do coinquilino justo quando a correção a cita.
 */
export const midiasAnexadas = (eventos: EventoVistoria[]): Set<string> =>
  new Set(eventos.filter((e) => e.tipo === 'contestada').flatMap((e) => lerContestacao(e).itens.flatMap((i) => i.midiaIds)))

export function vistoriaParaPortal(v: VistoriaModulo, papel: PapelVistoriaPortal, x: ExtrasVistoriaPortal): VistoriaPortal {
  const anexadas = midiasAnexadas(x.eventos)
  const comum: VistoriaPortalComum = {
    id: v.id,
    tipo: v.tipo,
    estado: estadoEfetivo(v, x.agora),
    locacaoId: v.locacaoId,
    imovel: { endereco: x.endereco },
    publicadaEm: v.publicadaEm,
    prazoAte: v.prazoAte,
    laudo: laudoVigente(v.laudo, v.adendos),
    original: structuredClone(v.laudo),
    adendos: structuredClone(v.adendos),
    midias: x.midias.filter((m) => midiaVisivelNoPortal(m, papel, x.portalUserId, anexadas)).map(midiaParaPortal),
    // A regra da data (prazo no decurso, evento no aceite) é a do domínio, a mesma do laudo do gestão.
    desfecho: desfechoDe(v, x.eventos, x.agora),
    integridade: integridadeDoLaudo(x.eventos),
  }
  if (x.entrada) comum.entrada = x.entrada
  if (papel === 'proprietario') return { ...comum, papel }
  return { ...comum, papel, podeResponder: x.podeResponder, contestacao: contestacaoDe(x.eventos) }
}
