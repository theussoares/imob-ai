import type { AdendoVistoria, EstadoVistoria, LaudoVistoria, TipoVistoria } from '~~/layers/gestao/domain/types'
import type { LaudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'

/**
 * Vistoria como a Área do Cliente a enxerga, uma forma por papel (mesma regra de `portal-gestao.ts`: o que um
 * papel não pode ver é ausente do tipo, não opcional). O recorte é de `server/mappers/portal-vistoria.mapper.ts`,
 * com lista fechada de chaves conferida por `test/server/portal-vistoria-guardrail.test.ts`.
 *
 * Fiador não tem forma: pela spec ele não vê nada do módulo.
 */

export type PapelVistoriaPortal = 'inquilino' | 'proprietario'

/** Fotos que um item contestado aceita. A tela usa o mesmo número para travar o botão. */
export const MAX_FOTOS_POR_ITEM = 10

/**
 * Tetos de reserva de foto, por inquilino, contando toda linha (pendente ou confirmada): cada reserva é uma URL
 * de upload de até 50 MB no bucket do gestão, e sem teto um laço de ids novos encheria o bucket durante os dias
 * do prazo e empurraria as fotos do laudo para fora de `LIMITE_LISTA_MIDIAS`. Por item, o dobro do que a
 * contestação aceita, para sobrar troca e upload que falhou; por vistoria, o bastante para uma contestação
 * longa. Teto fixo, e não janela de tempo como em `portal-arquivos.ts`: a janela limita o ritmo, mas não o total
 * guardado, que é o custo aqui (nada apaga foto não anexada). Errar para baixo custa ao inquilino de boa-fé
 * ouvir «limite» e ter de pedir à imobiliária.
 */
export const MAX_RESERVAS_POR_ITEM = 2 * MAX_FOTOS_POR_ITEM
export const MAX_RESERVAS_POR_VISTORIA = 60

/**
 * Problema relatado (a goteira). Teto de fotos por relato, que a tela usa para travar o botão, e de reservas,
 * pelo mesmo motivo de `MAX_RESERVAS_POR_ITEM`: cada reserva é uma URL de 50 MB no bucket.
 */
export const OCORRENCIA_FOTOS_MAX = 10
export const OCORRENCIA_RESERVAS_MAX = 2 * OCORRENCIA_FOTOS_MAX

/**
 * Relatos por inquilino por dia. Cada relato manda um e-mail à imobiliária, e sem teto um laço de POSTs vira
 * spam com o remetente dela. Cinco é folga para a semana ruim (chuva, cano, energia); passar disso é conversa
 * com a imobiliária, que o 429 sugere.
 */
export const OCORRENCIAS_POR_DIA = 5

/**
 * O relato como o próprio autor o vê. Sem quem marcou visto (nome de membro da imobiliária) e sem o id do
 * autor: a lista só traz os dele. Fotos contadas, não listadas: a Área do Cliente não reabre a foto enviada
 * (seria uma rota de URL assinada a mais para o que o inquilino tem no próprio celular).
 */
export interface OcorrenciaPortal {
  id: string
  texto: string
  criadaEm: string
  /** Quando a imobiliária marcou «visto». */
  vistaEm: string | null
  fotos: number
}

export interface ResumoVistoriaPortal {
  id: string
  tipo: TipoVistoria
  /** Efetivo: publicada de prazo vencido já aparece como aprovada por decurso, antes de o cron gravar. */
  estado: EstadoVistoria
  publicadaEm: string | null
  prazoAte: string | null
}

export interface MidiaVistoriaPortal {
  id: string
  /** `contestacao` só chega ao inquilino, e só a que ele mesmo enviou. */
  alvoTipo: 'item' | 'adendo' | 'contestacao'
  alvoId: string
  tipo: 'foto' | 'video'
  capturadaEm: string | null
  /** O hash que o laudo impresso traz: prova de que a foto do PDF é a guardada. */
  sha256: string | null
}

/** Aceite expresso ou decurso do prazo, com a data. É o que o laudo impresso registra como desfecho. */
export interface DesfechoVistoriaPortal {
  tipo: 'aceite' | 'decurso'
  em: string
}

export interface VistoriaPortalComum {
  id: string
  tipo: TipoVistoria
  estado: EstadoVistoria
  locacaoId: string
  imovel: { endereco: string }
  publicadaEm: string | null
  prazoAte: string | null
  /** Original + adendos, com cada campo corrigido marcado em `origem`. */
  laudo: LaudoVigente
  /** O laudo como foi publicado: o «ver original» da tela. */
  original: LaudoVistoria
  adendos: AdendoVistoria[]
  /** Na saída, a entrada vigente da comparação. */
  entrada?: LaudoVigente
  midias: MidiaVistoriaPortal[]
  desfecho: DesfechoVistoriaPortal | null
  /** SHA-256 do laudo publicado e dos adendos, gravados pelo banco na publicação. O laudo impresso os traz. */
  integridade: { laudoSha256: string; adendosSha256: string | null } | null
}

export interface ItemContestadoPortal {
  itemId: string
  texto: string
  midiaIds: string[]
}

export interface VistoriaPortalInquilino extends VistoriaPortalComum {
  papel: 'inquilino'
  /** Aceitar e contestar valem agora (publicada, dentro do prazo). */
  podeResponder: boolean
  contestacao: { enviadaEm: string; itens: ItemContestadoPortal[] } | null
}

/** Sem contestação, sem ocorrências e sem `podeResponder`: o proprietário vê o laudo e a situação (spec). */
export interface VistoriaPortalProprietario extends VistoriaPortalComum {
  papel: 'proprietario'
}

export type VistoriaPortal = VistoriaPortalInquilino | VistoriaPortalProprietario
