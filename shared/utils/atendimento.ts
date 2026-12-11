import type { LeadType } from '../models/lead'
import { PROPERTY_TYPE_LABELS, type PropertyType } from '../models/property'

/** O que a pessoa quer, nas palavras do formulário de atendimento. */
export const INTENCOES_ATENDIMENTO = ['comprar', 'alugar', 'vender', 'anunciar_aluguel'] as const
export type IntencaoAtendimento = (typeof INTENCOES_ATENDIMENTO)[number]

export const INTENCAO_LABELS: Record<IntencaoAtendimento, string> = {
  comprar: 'Quero comprar',
  alugar: 'Quero alugar',
  vender: 'Quero vender',
  anunciar_aluguel: 'Quero colocar para alugar',
}

/**
 * A pretensão vira o `lead_type` do funil — o mesmo campo que o painel já
 * filtra. É por isso que a pergunta é de escolha fechada e não texto livre:
 * "quero vender" escrito na mensagem não separa proprietário de comprador.
 */
export const INTENCAO_LEAD_TYPE: Record<IntencaoAtendimento, LeadType> = {
  comprar: 'busca_compra',
  alugar: 'busca_aluguel',
  vender: 'oferta_venda',
  anunciar_aluguel: 'oferta_aluguel',
}

export interface PedidoAtendimento {
  intencao: IntencaoAtendimento
  tipo: PropertyType | ''
  /** Bairro ou região, texto livre (o proprietário pode estar num bairro sem imóvel no site). */
  regiao: string
}

/**
 * A mensagem do lead e do WhatsApp, a mesma nos dois.
 *
 * Uma função só porque o formulário grava o lead E oferece continuar no
 * WhatsApp: duas montagens divergiriam, e o corretor leria no painel uma coisa
 * e no celular outra.
 */
export function mensagemDeAtendimento(p: PedidoAtendimento, nota = ''): string {
  const partes: string[] = [INTENCAO_LABELS[p.intencao]]
  if (p.tipo) partes.push(PROPERTY_TYPE_LABELS[p.tipo].toLowerCase())
  const regiao = p.regiao.trim()
  if (regiao) partes.push(`região: ${regiao}`)
  const base = partes.join(' · ')
  const obs = nota.trim()
  return obs ? `${base} — ${obs}` : base
}
