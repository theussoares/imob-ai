import { rotuloQuando } from '~~/layers/gestao/domain/fuso'
import { z } from 'zod'
import { FINALIDADES, PRODUTOS, statusEfetivo, type ConsultaFeita } from '~~/layers/gestao/domain/consulta'

/**
 * `gestao_consultas` (0063) <-> `ConsultaFeita` do domínio.
 *
 * Sem o tipo `Database` (a tabela só entra nos tipos gerados depois da migration
 * aplicada): o schema Zod é o tipo. `ator_user_id` fica na row e NÃO sai no modelo,
 * que só carrega o nome — o uuid do usuário não é assunto da tela.
 */

const restricaoSchema = z.object({
  fonte: z.enum(['SPC', 'Serasa']).optional(),
  credor: z.string(),
  valor: z.number(),
  desde: z.string(),
})

export const consultaRowSchema = z.object({
  id: z.string(),
  documento_mascarado: z.string(),
  tipo: z.enum(['cpf', 'cnpj']),
  finalidade: z.enum(FINALIDADES),
  contrato_id: z.string().nullable(),
  ator_nome: z.string(),
  situacao: z.enum(['sem-restricoes', 'com-restricoes']).nullable(),
  score: z.number().nullable(),
  restricoes: z.array(restricaoSchema),
  quando: z.string(),
  // Defaults iguais aos da 0076: a mesma leitura serve à linha nascida antes dela.
  provedor: z.enum(['simulado', 'rede-busca']).default('simulado'),
  produto: z.union([z.literal(PRODUTOS[0]), z.literal(PRODUTOS[1])]).nullable().default(null),
  status: z.enum(['em-andamento', 'concluida', 'sem-dados', 'credencial-invalida', 'erro', 'nao-concluida']).default('concluida'),
  codigo_retorno: z.number().nullable().default(null),
  mensagem_retorno: z.string().nullable().default(null),
  faturavel: z.enum(['sim', 'nao', 'indefinido']).nullable().default(null),
  expurgada_em: z.string().nullable().default(null),
})
export type GestaoConsultaRow = z.infer<typeof consultaRowSchema>

// Lista explícita: `xml_cifrado` e `documento_hmac` (0076) ficam de fora de propósito. A
// listagem vai para o navegador, e nenhum dos dois é assunto da tela.
export const COLUNAS_CONSULTA =
  'id, documento_mascarado, tipo, finalidade, contrato_id, ator_nome, situacao, score, restricoes, quando, provedor, produto, status, codigo_retorno, mensagem_retorno, faturavel, expurgada_em'

// O histórico vai a todo membro com `consulta` sem deixar rastro de quem abriu; o
// resultado (score e restrições) só sai pela consulta e pelo «usar a já feita», que
// gravam evento. Cortar no select, e não só no modelo, tira o dado do caminho inteiro.
export const COLUNAS_HISTORICO = COLUNAS_CONSULTA.replace(', score, restricoes', '')

const p = (n: number) => String(n).padStart(2, '0')

/** ISO → `dd/mm/aaaa hh:mm` no fuso do painel. */
export const quandoBrasil = (iso: string): string => rotuloQuando(iso)

/**
 * `agora` só para teste: uma reserva `em-andamento` velha (a função morreu entre reservar
 * e gravar a resposta) sai como `nao-concluida` com cobrança `indefinido` — a Rede Busca
 * pode ter respondido e cobrado sem a gente ver.
 */
export function toConsultaModel(row: unknown, agora: Date = new Date()): ConsultaFeita {
  const r = consultaRowSchema.parse(row)
  const status = statusEfetivo({ status: r.status, quandoIso: r.quando }, agora)
  const orfa = status !== r.status
  return {
    id: r.id,
    documentoMascarado: r.documento_mascarado,
    tipo: r.tipo,
    finalidade: r.finalidade,
    contratoId: r.contrato_id,
    quem: r.ator_nome,
    quando: quandoBrasil(r.quando),
    provedor: r.provedor,
    produto: r.produto,
    status,
    faturavel: orfa ? 'indefinido' : r.faturavel,
    mensagem: r.mensagem_retorno,
    expurgada: r.expurgada_em !== null,
    situacao: r.situacao,
    score: r.score,
    restricoes: r.restricoes,
    simulada: r.provedor === 'simulado',
  }
}

/**
 * Linha do histórico: mesmo formato da consulta, com score nulo e restrições vazias, como
 * no 409 de «já consultado». Os campos ficam no tipo para a tela não precisar de outro
 * modelo; a situação continua, porque é a coluna «Resultado» da lista.
 */
export function toHistoricoModel(row: unknown, agora: Date = new Date()): ConsultaFeita {
  return toConsultaModel({ ...(row as object), score: null, restricoes: [] }, agora)
}
