import { z } from 'zod'
import type {
  AdendoVistoria,
  EventoVistoria,
  LaudoVistoria,
  MidiaVistoria,
  OcorrenciaVistoria,
  VistoriaModulo,
} from '~~/layers/gestao/domain/types'
import type { CicloVistoria } from '~~/layers/gestao/domain/vistoria-estados'
import { OPCOES_ESTADO, OPCOES_MATERIAL, OPCOES_PINTURA, type OpcaoVistoria } from '~~/layers/gestao/domain/vistoria-modelo'

/**
 * Vistoria do módulo <-> linhas de `gestao_vistorias` e vizinhas (0067).
 *
 * O laudo é jsonb sem schema no banco e chega inteiro do aparelho do vistoriador, que pode estar
 * numa versão velha do app ou com a fila corrompida. O Zod roda na escrita e na leitura: na escrita
 * porque é a única barreira entre o corpo da requisição e a prova da caução; na leitura porque uma
 * linha editada à mão não pode chegar ao PDF com a forma errada. `z.object` descarta chave
 * desconhecida: o laudo não vira depósito de qualquer coisa que o aparelho mande.
 *
 * Os tetos (ambientes, itens, tamanho de texto) são contra lixo, não regra de tela: uma casa com 60
 * cômodos ou 80 itens num cômodo não é vistoria, é payload malicioso.
 */

const id = z.string().min(1).max(64)
const texto = (max: number) => z.string().max(max)
const isoDataHora = z.string().datetime({ offset: true })
const numero = z.number().finite().min(0)

const campoItem = z.enum(['material', 'pintura', 'cor', 'estado', 'leitura', 'quantidade'])

// As listas do domínio, e não texto livre: o PDF e a comparação de saída casam por valor, e um «Bom » ou «ótimo»
// vindo de um app velho viraria diferença onde não há. `cor` fica livre: não tem lista.
const opcao = (lista: OpcaoVistoria[]) => z.enum(lista.map((o) => o.valor) as [string, ...string[]])

const itemSchema = z.object({
  id,
  nome: texto(120).min(1),
  campos: z.array(campoItem).max(6),
  refEntradaId: id.optional(),
  material: opcao(OPCOES_MATERIAL).optional(),
  pintura: opcao(OPCOES_PINTURA).optional(),
  cor: texto(60).optional(),
  estado: opcao(OPCOES_ESTADO).optional(),
  leitura: numero.optional(),
  quantidade: z.number().int().min(0).max(1000).optional(),
  observacao: texto(4000),
})

const ambienteSchema = z.object({ id, nome: texto(120).min(1), itens: z.array(itemSchema).max(80) })

export const laudoSchema = z.object({ ambientes: z.array(ambienteSchema).max(60) })

export const correcaoSchema = z.object({
  itemId: id,
  campos: itemSchema.pick({ material: true, pintura: true, cor: true, estado: true, leitura: true, quantidade: true, observacao: true }).partial(),
  // Sem justificativa o adendo não diz por que o laudo travado mudou, que é o motivo de ele existir à parte. Com
  // `trim`: só espaços passariam no `min(1)` e o PDF mostraria uma correção sem motivo.
  justificativa: z.string().trim().min(1, 'Diga por que cada item foi corrigido.').max(2000),
})

export const adendoSchema = z.object({
  id,
  numero: z.number().int().min(1),
  publicadoEm: isoDataHora,
  correcoes: z.array(correcaoSchema).max(200),
})

/** A coluna inteira é regravada a cada gravação; 50 adendos num laudo já é sinal de laudo a refazer. */
export const MAX_ADENDOS = 50
export const adendosSchema = z.array(adendoSchema).max(MAX_ADENDOS)

const tipoVistoria = z.enum(['entrada', 'saida'])
export const estadoVistoria = z.enum(['rascunho', 'em_revisao', 'devolvida', 'publicada', 'aceita', 'contestada', 'aprovada_por_decurso', 'substituida'])

/** Colunas listadas no repository: a mesma lista aqui e lá, para coluna nova não sair sem alguém escrevê-la. */
export interface GestaoVistoriaRow {
  tenant_id: string
  id: string
  locacao_id: string
  tipo: string
  estado: string
  vistoriador_member_id: string | null
  origem_id: string | null
  entrada_id: string | null
  publicada_em: string | null
  email_enviado_em: string | null
  prazo_ate: string | null
  laudo: unknown
  adendos: unknown
  versao: number
  created_at: string
}

export interface VistoriaVersionada {
  vistoria: VistoriaModulo
  versao: number
}

/** Só o ciclo da vistoria, sem o laudo: o que o cron do decurso lê. */
export interface GestaoVistoriaCicloRow {
  tenant_id: string
  id: string
  locacao_id: string
  estado: string
  vistoriador_member_id: string | null
  publicada_em: string | null
  email_enviado_em: string | null
  prazo_ate: string | null
  versao: number
}

export interface CicloComPrazoVencido {
  /** O tenant DA LINHA: o cron não tem outro, e é com ele que toda escrita seguinte filtra. */
  tenantId: string
  id: string
  locacaoId: string
  versao: number
  ciclo: CicloVistoria
}

export function toCicloComPrazo(row: GestaoVistoriaCicloRow): CicloComPrazoVencido {
  return {
    tenantId: row.tenant_id,
    id: row.id,
    locacaoId: row.locacao_id,
    versao: row.versao,
    ciclo: {
      estado: estadoVistoria.parse(row.estado),
      vistoriadorId: row.vistoriador_member_id,
      publicadaEm: row.publicada_em,
      emailEnviadoEm: row.email_enviado_em,
      prazoAte: row.prazo_ate,
    },
  }
}

export function toVistoria(row: GestaoVistoriaRow): VistoriaVersionada {
  return {
    versao: row.versao,
    vistoria: {
      id: row.id,
      locacaoId: row.locacao_id,
      tipo: tipoVistoria.parse(row.tipo),
      // Estado desconhecido lança: supor um estado seria abrir (ou travar) a escrita do laudo por engano.
      estado: estadoVistoria.parse(row.estado),
      vistoriadorId: row.vistoriador_member_id,
      origemId: row.origem_id,
      entradaId: row.entrada_id,
      publicadaEm: row.publicada_em,
      emailEnviadoEm: row.email_enviado_em,
      prazoAte: row.prazo_ate,
      laudo: laudoSchema.parse(row.laudo) as LaudoVistoria,
      adendos: adendosSchema.parse(row.adendos) as AdendoVistoria[],
      criadaEm: row.created_at,
    },
  }
}

/** Linha para insert/update. Sem `versao` e `created_at`: quem grava decide a versão; a data é do banco. */
export function toVistoriaRow(v: VistoriaModulo, tenantId: string): Omit<GestaoVistoriaRow, 'versao' | 'created_at'> {
  return {
    tenant_id: tenantId,
    id: v.id,
    locacao_id: v.locacaoId,
    tipo: tipoVistoria.parse(v.tipo),
    estado: estadoVistoria.parse(v.estado),
    vistoriador_member_id: v.vistoriadorId,
    origem_id: v.origemId,
    entrada_id: v.entradaId,
    publicada_em: v.publicadaEm,
    email_enviado_em: v.emailEnviadoEm,
    prazo_ate: v.prazoAte,
    laudo: laudoSchema.parse(v.laudo),
    adendos: adendosSchema.parse(v.adendos),
  }
}

// ---- Mídias ------------------------------------------------------------------

export interface GestaoVistoriaMidiaRow {
  tenant_id: string
  id: string
  vistoria_id: string | null
  locacao_id: string
  alvo_tipo: string
  alvo_id: string
  tipo: string
  storage_path: string
  mime: string
  tamanho: number
  sha256: string | null
  capturada_em: string | null
  recebida_em: string | null
  enviado_por_member: string | null
  enviado_por_portal_user: string | null
  confirmada: boolean
  created_at: string
}

const alvoMidia = z.enum(['item', 'adendo', 'contestacao', 'ocorrencia'])
const tipoMidia = z.enum(['foto', 'video'])

export function toMidia(row: GestaoVistoriaMidiaRow): MidiaVistoria {
  // O banco garante exatamente um remetente (check da 0067); sem nenhum, a linha está corrompida.
  const enviadoPor = row.enviado_por_member
    ? ({ tipo: 'membro', id: row.enviado_por_member } as const)
    : row.enviado_por_portal_user
      ? ({ tipo: 'portal_user', id: row.enviado_por_portal_user } as const)
      : null
  if (!enviadoPor) throw new Error(`mídia ${row.id} sem remetente`)
  return {
    id: row.id,
    vistoriaId: row.vistoria_id,
    locacaoId: row.locacao_id,
    alvoTipo: alvoMidia.parse(row.alvo_tipo),
    alvoId: row.alvo_id,
    tipo: tipoMidia.parse(row.tipo),
    storagePath: row.storage_path,
    mime: row.mime,
    tamanho: row.tamanho,
    sha256: row.sha256,
    capturadaEm: row.capturada_em,
    recebidaEm: row.recebida_em,
    enviadoPor,
    confirmada: row.confirmada,
  }
}

// ---- Eventos -----------------------------------------------------------------

export interface GestaoVistoriaEventoRow {
  tenant_id: string
  id: string
  vistoria_id: string | null
  locacao_id: string
  tipo: string
  ator_member_id: string | null
  ator_portal_user_id: string | null
  ator_nome: string
  dados: unknown
  criado_em: string
}

export function toEvento(row: GestaoVistoriaEventoRow): EventoVistoria {
  const ator: EventoVistoria['ator'] = row.ator_member_id
    ? { tipo: 'membro', id: row.ator_member_id, nome: row.ator_nome }
    : row.ator_portal_user_id
      ? { tipo: 'portal_user', id: row.ator_portal_user_id, nome: row.ator_nome }
      : { tipo: 'sistema', id: null, nome: row.ator_nome }
  const dados = row.dados && typeof row.dados === 'object' && !Array.isArray(row.dados) ? (row.dados as Record<string, unknown>) : {}
  return { id: row.id, vistoriaId: row.vistoria_id, locacaoId: row.locacao_id, tipo: row.tipo, ator, dados, criadoEm: row.criado_em }
}

// ---- Ocorrências -------------------------------------------------------------

export interface GestaoVistoriaOcorrenciaRow {
  tenant_id: string
  id: string
  locacao_id: string
  texto: string
  portal_user_id: string
  criado_em: string
  visto_por_member: string | null
  visto_em: string | null
}

export function toOcorrencia(row: GestaoVistoriaOcorrenciaRow): OcorrenciaVistoria {
  return {
    id: row.id,
    locacaoId: row.locacao_id,
    texto: row.texto,
    portalUserId: row.portal_user_id,
    criadaEm: row.criado_em,
    vistoPor: row.visto_por_member ?? null,
    vistoEm: row.visto_em ?? null,
  }
}
