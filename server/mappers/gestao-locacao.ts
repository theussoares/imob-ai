import { z } from 'zod'
import { analiseFinSchema } from '~~/server/mappers/gestao-analise'
import type { Cobranca, ContratoLocacao, Locacao } from '~~/layers/gestao/domain/types'

/**
 * Locação do gestão <-> linha de `gestao_locacoes` (0062).
 *
 * O jsonb `dados` é terreno de escrita do servidor, mas o Zod roda nos dois
 * sentidos mesmo assim: na leitura porque uma linha editada à mão (ou gravada por
 * uma versão antiga do código) não pode chegar à tela com a forma errada; na
 * escrita porque o resultado das ações puras é o que vira dado, e só o schema
 * garante que ele continua sendo uma `Locacao`.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/
const texto = (max: number) => z.string().max(max)
const iso = z.string().regex(ISO)

export const pessoaSchema = z.object({
  nome: texto(200),
  cpf: texto(20),
  telefone: texto(40).optional(),
  email: texto(200).optional(),
})

export const vistoriaSchema = z.object({
  data: iso,
  responsavel: texto(200),
  fotos: z.array(texto(300)).max(100),
  observacao: texto(4000),
})

/** Referência à vistoria do módulo (`gestao_vistorias`); o laudo não mora no jsonb da locação. */
const vistoriaPublicadaSchema = z.object({
  vistoriaId: z.string().uuid(),
  publicadaEm: z.string().datetime({ offset: true }),
})

export const contratoSchema = z.object({
  valor: z.number().finite(),
  diaVencimento: z.number().int().min(1).max(28),
  inicio: iso,
  fim: iso,
  reajuste: z.enum(['IGP-M', 'IPCA', 'Outro']),
  taxaPct: z.number().min(0).max(100),
})

const forma = z.enum(['PIX', 'Dinheiro', 'Transferência', 'Boleto', 'Outro'])

const pagamento = z.object({
  id: texto(40),
  valor: z.number().finite(),
  data: iso,
  forma,
  comprovante: texto(300).nullable().optional(),
})

const repasse = z.object({
  valor: z.number().finite(),
  repassado: z.number().finite().optional(),
  feito: z.boolean(),
  data: iso.optional(),
  forma: forma.optional(),
  comprovante: texto(300).nullable().optional(),
})

// Rótulo `dd/mm/aaaa hh:mm`, como o `hist`: não é ISO, então só se limita o tamanho.
const rotuloQuando = texto(40)

const boleto = z.object({
  documentoId: z.string().uuid(),
  nome: texto(300),
  linhaDigitavel: z.string().regex(/^\d{47,48}$/).optional(),
  anexadoEm: rotuloQuando,
  anexadoPor: texto(200),
  // Teto contra lixo, não regra de tela: ninguém troca o boleto de um mês 100 vezes. Acima dele a locação não
  // grava, então é largo de propósito.
  anteriores: z.array(z.string().uuid()).max(100).optional(),
})

const segundaVia = z.object({ pedidoEm: rotuloQuando, pedidoPor: texto(200) })

const comprovanteCliente = z.object({
  id: texto(40),
  documentoId: z.string().uuid(),
  nome: texto(300),
  valor: z.number().finite(),
  data: iso,
  enviadoEm: rotuloQuando,
  enviadoPor: texto(200),
  estado: z.enum(['pendente', 'aceito', 'recusado']),
  motivo: texto(1000).optional(),
  decididoPor: texto(200).optional(),
  decididoEm: rotuloQuando.optional(),
})

const cobranca = z.object({
  id: texto(40),
  competencia: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  valor: z.number().finite(),
  vencimento: iso,
  pago: z.object({ data: iso, comprovante: texto(300) }).optional(),
  pagamentos: z.array(pagamento).max(200).optional(),
  repasse: repasse.optional(),
  boleto: boleto.optional(),
  segundaVia: segundaVia.optional(),
  comprovantesCliente: z.array(comprovanteCliente).max(20).optional(),
})

const STATUS = [
  'Em abertura',
  'Aguardando documentação',
  'Aguardando garantia',
  'Aguardando vistoria de entrada',
  'Contrato e aluguel',
  'Ativa',
  'Encerrada',
] as const

export const locacaoSchema = z.object({
  id: z.string().regex(/^L-\d{4}-\d{4,}$/),
  tipo: z.literal('locacao'),
  locador: pessoaSchema,
  locatario: pessoaSchema,
  imovelId: texto(80),
  imovel: texto(300),
  corretorId: texto(80),
  status: z.enum(STATUS),
  updated: texto(40),
  etapa: z.number().int().min(1).max(8),
  concluidas: z.array(z.boolean()).length(8),
  garantia: z
    .object({
      tipo: z.enum(['Caução', 'Seguro-fiança', 'Fiador', 'Título de capitalização', 'Outra']),
      detalhe: texto(1000),
      // O vínculo do portal guarda `fiador:0..2` (0065): o teto de 3 é daquele check, não só de tela.
      fiadores: z.array(pessoaSchema).max(3).optional(),
    })
    .optional(),
  vistoriaEntrada: vistoriaSchema.optional(),
  vistoriaSaida: vistoriaSchema.optional(),
  vistoriaEntradaPublicada: vistoriaPublicadaSchema.optional(),
  vistoriaSaidaPublicada: vistoriaPublicadaSchema.optional(),
  contrato: contratoSchema.optional(),
  cobrancas: z.array(cobranca).max(600),
  hist: z.array(z.object({ acao: texto(300), quem: texto(200), quando: texto(40) })).max(2000),
  obs: texto(8000),
  analiseFin: analiseFinSchema.optional(),
  // Etapa 1 é a abertura e 7/8 são o fechamento; só 2 a 6 podem não se aplicar a um contrato já em curso.
  dispensadas: z.array(z.number().int().min(2).max(6)).max(5).optional(),
  encerradaEm: iso.optional(),
  expurgadaEm: iso.optional(),
  // Teto: 600 cobranças × (1 boleto + 100 substituídos + MAX_COMPROVANTES_CLIENTE). A lista é do cron, nunca
  // de quem edita.
  expurgoDocumentos: z.array(z.string().uuid()).max(600 * 121).optional(),
  guardaSuspensa: z.object({ desde: iso, motivo: texto(300), por: texto(200) }).optional(),
  arquivado: z.boolean(),
})

export interface GestaoLocacaoRow {
  tenant_id: string
  id: string
  corretor_id: string | null
  imovel_id: string | null
  status: string
  arquivado: boolean
  etapa: number
  /** Espelho de `dados.encerradaEm`: coluna própria para o cron de retenção filtrar sem abrir o jsonb (0065). */
  encerrada_em: string | null
  /**
   * Espelho de `dados.guardaSuspensa.desde` (0070). É o que o trigger dos eventos lê para recusar o DELETE da
   * prova de uma locação em disputa, e o que a busca do cron filtra sem abrir o jsonb.
   */
  guarda_suspensa_em: string | null
  versao: number
  dados: unknown
  updated_at: string
}

/** Locação com o número de versão que o cliente devolve ao agir (concorrência otimista). */
export interface LocacaoVersionada {
  locacao: Locacao
  versao: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const ehUuid = (s: string): boolean => UUID.test(s)

const ID_LOCACAO = /^L-\d{4}-\d{4,}$/
/** Forma do id da locação (`L-AAAA-NNNN`), a única que pode ir ao banco vinda de uma rota. */
export const ehIdDeLocacao = (s: string): boolean => ID_LOCACAO.test(s)

/**
 * As colunas mandam nos campos que filtram: se `dados` e coluna divergirem (edição
 * manual), vale a coluna, que é o que a listagem e o escopo do corretor usaram.
 */
export function toLocacaoModel(row: GestaoLocacaoRow): LocacaoVersionada {
  const dados = locacaoSchema.parse(row.dados)
  return {
    versao: row.versao,
    locacao: {
      ...dados,
      id: row.id,
      corretorId: row.corretor_id ?? dados.corretorId,
      imovelId: row.imovel_id ?? dados.imovelId,
      status: row.status as Locacao['status'],
      etapa: row.etapa,
      arquivado: row.arquivado,
    },
  }
}

/**
 * `tenantId` entra por parâmetro e nunca de `locacao`: o agregado do domínio não
 * conhece tenant, e é assim que o tenant não pode vir do corpo da requisição.
 * Corretor e imóvel só viram coluna se forem uuid reais (a FK exige); o valor do
 * domínio continua em `dados`.
 */
export function toLocacaoRow(locacao: Locacao, tenantId: string): Omit<GestaoLocacaoRow, 'versao' | 'updated_at'> {
  const dados = locacaoSchema.parse(locacao)
  return {
    tenant_id: tenantId,
    id: locacao.id,
    corretor_id: ehUuid(locacao.corretorId) ? locacao.corretorId : null,
    imovel_id: ehUuid(locacao.imovelId) ? locacao.imovelId : null,
    status: locacao.status,
    arquivado: locacao.arquivado,
    etapa: locacao.etapa,
    encerrada_em: dados.encerradaEm ?? null,
    guarda_suspensa_em: dados.guardaSuspensa?.desde ?? null,
    dados,
  }
}

export type ContratoSemValores = Omit<ContratoLocacao, 'valor' | 'taxaPct'>
export type CobrancaSemValores = Omit<Cobranca, 'valor' | 'repasse' | 'pago' | 'pagamentos'> & {
  /** só se foi paga e quando: o comprovante e o valor ficam com quem vê valores */
  pago?: { data: string }
  repasseFeito?: boolean
}
export type LocacaoSemValores = Omit<Locacao, 'contrato' | 'cobrancas'> & {
  contrato?: ContratoSemValores
  cobrancas: CobrancaSemValores[]
}

/** O que a permissão «Cobranças do aluguel» acrescenta por cobrança: cobrar e conferir, sem comissão nem repasse. */
export type CobrancaDeAluguel = CobrancaSemValores & Pick<Cobranca, 'valor' | 'pagamentos' | 'boleto' | 'comprovantesCliente' | 'segundaVia'>
export type LocacaoCobrancas = Omit<LocacaoSemValores, 'cobrancas'> & { cobrancas: CobrancaDeAluguel[] }

/**
 * O que um perfil SEM `valores` pode ver. É recorte por allowlist, e não
 * `delete valor`: um campo financeiro que o domínio ganhe amanhã nasce escondido
 * em vez de vazar. Fica o que a recepção precisa — datas do contrato (para o
 * aviso de fim), competência/vencimento/pago (para o aviso de aluguel) — sem
 * valor, taxa, repasse nem comprovante. O `repasse` some inteiro; o `repasseFeito`
 * é só um booleano para a tela não mostrar «repasse pendente» a quem não pode agir.
 */
export function semValores(l: Locacao): LocacaoSemValores {
  const { contrato, cobrancas, ...resto } = l
  return {
    ...resto,
    ...(contrato && { contrato: { diaVencimento: contrato.diaVencimento, inicio: contrato.inicio, fim: contrato.fim, reajuste: contrato.reajuste } }),
    cobrancas: cobrancas.map((c) => ({
      id: c.id,
      competencia: c.competencia,
      vencimento: c.vencimento,
      ...(c.pago && { pago: { data: c.pago.data } }),
      ...(c.repasse && { repasseFeito: c.repasse.feito }),
    })),
  }
}

/**
 * Parte da cobrança já recortada por `semValores` (allowlist) e acrescenta só os
 * cinco campos de quem confere aluguel. `contrato.valor`, `contrato.taxaPct` e
 * `repasse` não entram: quem só tem `cobrancasAluguel` não vê o que a imobiliária
 * ganha. Campo novo em `Cobranca` continua escondido até alguém listá-lo aqui.
 */
function cobrancasDeAluguel(origem: Cobranca[], base: CobrancaSemValores[]): CobrancaDeAluguel[] {
  return base.map((b, i) => {
    const c = origem[i]!
    return {
      ...b,
      valor: c.valor,
      ...(c.pagamentos && { pagamentos: c.pagamentos }),
      ...(c.boleto && { boleto: c.boleto }),
      ...(c.comprovantesCliente && { comprovantesCliente: c.comprovantesCliente }),
      ...(c.segundaVia && { segundaVia: c.segundaVia }),
    }
  })
}

/**
 * `verCobrancas` (permissão `cobrancasAluguel`): cobranças com valor, pagamentos, boleto, comprovantes e
 * segunda via, mas contrato sem valor/taxa e sem repasse.
 *
 * `verContrato`: quem preenche o financeiro DESTE contrato (`financeiroLivre`) vê o contrato inteiro (valor, taxa),
 * mas não as cobranças, pagamentos e repasses, que seguem de `valores`. Sem `verContrato`, da análise sobra só o
 * estado (selo da lista); quem enviou, quando e o motivo da devolução ficam com quem pode agir.
 */
export function paraPerfil(
  l: Locacao,
  verValores: boolean,
  verContrato = false,
  verCobrancas = false,
): Locacao | LocacaoSemValores | LocacaoCobrancas {
  if (verValores) return l
  const { analiseFin, ...resto } = semValores(l)
  return {
    ...resto,
    ...(verCobrancas && { cobrancas: cobrancasDeAluguel(l.cobrancas, resto.cobrancas) }),
    ...(verContrato && l.contrato && { contrato: l.contrato }),
    ...(analiseFin && { analiseFin: verContrato ? analiseFin : { status: analiseFin.status } }),
  }
}

