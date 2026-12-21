import type { SupabaseClient } from '@supabase/supabase-js'
import type { ConsultaFeita, Faturavel, Finalidade, Produto, Restricao, SituacaoConsulta, StatusConsulta } from '~~/layers/gestao/domain/consulta'
import { corteDeRetencaoDeConsultas } from '~~/shared/models/consulta'
import { COLUNAS_CONSULTA, COLUNAS_HISTORICO, toConsultaModel, toHistoricoModel } from '~~/server/mappers/gestao-consulta'

/**
 * `gestao_consultas` (0063). Service role, sem RLS para salvar: `tenant_id` em toda
 * query. Client sem o tipo `Database` pelo mesmo motivo do repository de locações.
 */

/** Limite de lista da fase. */
export const LIMITE_LISTA = 200

function falha(error: { message?: string } | null, o: string): never {
  throw createError({ statusCode: 500, statusMessage: `Falha ao ${o} consultas.`, message: error?.message })
}

export async function listarConsultas(db: SupabaseClient, tenantId: string): Promise<ConsultaFeita[]> {
  const { data, error } = await db
    .from('gestao_consultas')
    .select(COLUNAS_HISTORICO)
    .eq('tenant_id', tenantId)
    .order('quando', { ascending: false })
    .limit(LIMITE_LISTA)
  if (error) falha(error, 'listar')
  const feitas: ConsultaFeita[] = []
  for (const row of (data ?? []) as unknown[]) {
    try {
      feitas.push(toHistoricoModel(row))
    } catch {
      // Linha corrompida não derruba o histórico do tenant; só o id vai ao log.
      logError('gestao.consulta_invalida', { tenant: tenantId, id: (row as { id?: string })?.id })
    }
  }
  return feitas
}

/** Maior id do tenant (`C-NNNN`), para numerar a próxima. Texto ordena certo enquanto tiver 4 dígitos. */
export async function ultimoIdConsulta(db: SupabaseClient, tenantId: string): Promise<string | null> {
  const { data, error } = await db
    .from('gestao_consultas')
    .select('id')
    .eq('tenant_id', tenantId)
    .order('id', { ascending: false })
    .limit(1)
  if (error) falha(error, 'numerar')
  return ((data ?? []) as { id: string }[])[0]?.id ?? null
}

/** `'duplicada'` = outro pedido pegou o mesmo número. `quando` é o relógio do banco, não do cliente. */
export async function inserirConsulta(
  db: SupabaseClient,
  tenantId: string,
  c: ConsultaFeita,
  ator: { userId: string },
): Promise<'ok' | 'duplicada'> {
  const { error } = await db.from('gestao_consultas').insert({
    tenant_id: tenantId,
    id: c.id,
    documento_mascarado: c.documentoMascarado,
    tipo: c.tipo,
    finalidade: c.finalidade,
    contrato_id: c.contratoId,
    ator_user_id: ator.userId,
    ator_nome: c.quem,
    situacao: c.situacao,
    score: c.score,
    restricoes: c.restricoes,
    simulada: true,
    provedor: 'simulado',
    status: 'concluida',
  })
  if ((error as { code?: string } | null)?.code === '23505') return 'duplicada'
  if (error) falha(error, 'gravar')
  return 'ok'
}

// ------------------------------------------------------------ consulta real (0076)

/**
 * A consulta reaproveitável mais recente: mesmo tenant, produto e documento (pelo HMAC),
 * concluída, não expurgada e dentro de `CONSULTA_RETENCAO_MESES`. Só `concluida`: o
 * «documento não disponível» é grátis, repetir não custa nada.
 */
export async function buscarReaproveitavel(
  db: SupabaseClient,
  tenantId: string,
  p: { produto: Produto; documentoHmac: string },
  agora: Date = new Date(),
): Promise<ConsultaFeita | null> {
  const { data, error } = await db
    .from('gestao_consultas')
    .select(COLUNAS_CONSULTA)
    .eq('tenant_id', tenantId)
    .eq('produto', p.produto)
    .eq('documento_hmac', p.documentoHmac)
    .eq('status', 'concluida')
    .is('expurgada_em', null)
    .gte('quando', corteDeRetencaoDeConsultas(agora).toISOString())
    .order('quando', { ascending: false })
    .limit(1)
  if (error) falha(error, 'buscar')
  const row = ((data ?? []) as unknown[])[0]
  return row ? toConsultaModel(row, agora) : null
}

/** Outra chamada do mesmo documento e produto reservada depois de `desdeIso` (duas abas, duplo clique). */
export async function existeEmAndamento(
  db: SupabaseClient,
  tenantId: string,
  p: { produto: Produto; documentoHmac: string; desdeIso: string },
): Promise<boolean> {
  const { data, error } = await db
    .from('gestao_consultas')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('produto', p.produto)
    .eq('documento_hmac', p.documentoHmac)
    .eq('status', 'em-andamento')
    .gte('quando', p.desdeIso)
    .limit(1)
  if (error) falha(error, 'buscar')
  return ((data ?? []) as unknown[]).length > 0
}

/**
 * Grava a linha ANTES de chamar a Rede Busca. Se a função morrer no meio, a linha fica
 * como prova de que uma chamada (talvez cobrada) aconteceu — e é ela que trava uma
 * segunda chamada simultânea pelo `existeEmAndamento`.
 */
export async function reservarConsulta(
  db: SupabaseClient,
  tenantId: string,
  r: {
    id: string
    documentoMascarado: string
    tipo: 'cpf' | 'cnpj'
    finalidade: Finalidade
    contratoId: string | null
    produto: Produto
    documentoHmac: string
    ator: { userId: string; nome: string }
  },
): Promise<'ok' | 'duplicada'> {
  const { error } = await db.from('gestao_consultas').insert({
    tenant_id: tenantId,
    id: r.id,
    documento_mascarado: r.documentoMascarado,
    tipo: r.tipo,
    finalidade: r.finalidade,
    contrato_id: r.contratoId,
    ator_user_id: r.ator.userId,
    ator_nome: r.ator.nome,
    situacao: null,
    score: null,
    restricoes: [],
    simulada: false,
    provedor: 'rede-busca',
    produto: r.produto,
    status: 'em-andamento',
    documento_hmac: r.documentoHmac,
  })
  if ((error as { code?: string } | null)?.code === '23505') return 'duplicada'
  if (error) falha(error, 'gravar')
  return 'ok'
}

export async function finalizarConsulta(
  db: SupabaseClient,
  tenantId: string,
  id: string,
  f: {
    status: Exclude<StatusConsulta, 'em-andamento'>
    faturavel: Faturavel
    codigo: number | null
    mensagem: string | null
    situacao: SituacaoConsulta | null
    score: number | null
    restricoes: Restricao[]
    xmlCifrado: string | null
  },
): Promise<ConsultaFeita> {
  const { data, error } = await db
    .from('gestao_consultas')
    .update({
      status: f.status,
      faturavel: f.faturavel,
      codigo_retorno: f.codigo,
      mensagem_retorno: f.mensagem,
      situacao: f.situacao,
      score: f.score,
      restricoes: f.restricoes,
      xml_cifrado: f.xmlCifrado,
    })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select(COLUNAS_CONSULTA)
    .single()
  if (error) falha(error, 'gravar')
  return toConsultaModel(data)
}

/**
 * Segunda tentativa quando `finalizarConsulta` foi recusada (score fora da faixa, formato
 * novo do WS…): grava só o que não depende do resultado — cobrança, código e o XML cifrado.
 * Sem ela a reserva virava órfã «indefinida» e o XML, que é o que o runbook abre para
 * entender a recusa, se perdia. Status `erro` e não `concluida`: o check da 0076 exige
 * situação em toda `concluida`, e a situação é justamente o que não coube.
 *
 * Só sobre a reserva ainda `em-andamento`: se a primeira gravação passou e quem falhou foi
 * a leitura de volta, o resultado já está lá e não pode ser apagado por esta.
 */
export async function registrarResultadoNaoGravado(
  db: SupabaseClient,
  tenantId: string,
  id: string,
  f: { faturavel: Faturavel; codigo: number | null; xmlCifrado: string | null },
): Promise<boolean> {
  const { data, error } = await db
    .from('gestao_consultas')
    .update({
      status: 'erro',
      faturavel: f.faturavel,
      codigo_retorno: f.codigo,
      mensagem_retorno: 'A Rede Busca respondeu, mas o resultado não pôde ser gravado. Fale com o suporte antes de repetir.',
      situacao: null,
      score: null,
      restricoes: [],
      xml_cifrado: f.xmlCifrado,
    })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('status', 'em-andamento')
    .select('id')
  if (error) return false
  return ((data ?? []) as unknown[]).length > 0
}

/**
 * Expurgo de `CONSULTA_RETENCAO_MESES` (cron, ENTRE tenants — por isso sem `tenant_id`).
 * Apaga o conteúdo de crédito e a impressão digital; a linha fica (quem, quando, para
 * quê, código e cobrança), que é o registro de accountability e a conferência da fatura.
 */
export async function expurgarConsultas(db: SupabaseClient, corte: Date, agora: Date = new Date()): Promise<number> {
  const { data, error } = await db
    .from('gestao_consultas')
    .update({ xml_cifrado: null, documento_hmac: null, score: null, situacao: null, restricoes: [], expurgada_em: agora.toISOString() })
    .lt('quando', corte.toISOString())
    .is('expurgada_em', null)
    .select('id')
  if (error) falha(error, 'expurgar')
  return ((data ?? []) as unknown[]).length
}

/**
 * Reserva que nunca recebeu resposta (a função morreu). Cron, ENTRE tenants. Fica
 * `indefinido`: a Rede Busca pode ter concluído e cobrado sem a gente ver.
 */
export async function encerrarOrfas(db: SupabaseClient, limiteIso: string): Promise<number> {
  const { data, error } = await db
    .from('gestao_consultas')
    .update({ status: 'nao-concluida', faturavel: 'indefinido' })
    .eq('status', 'em-andamento')
    .lt('quando', limiteIso)
    .select('id')
  if (error) falha(error, 'encerrar')
  return ((data ?? []) as unknown[]).length
}

/**
 * Encerra a órfã de UM documento antes de reservar: com o índice único da reserva (0076),
 * a linha `em-andamento` de uma função que morreu travaria o documento até o cron. Mesmo
 * desfecho do cron — «não concluída», cobrança a conferir.
 */
export async function encerrarOrfasDoDocumento(
  db: SupabaseClient,
  tenantId: string,
  d: { produto: Produto; documentoHmac: string; antesDeIso: string },
): Promise<number> {
  const { data, error } = await db
    .from('gestao_consultas')
    .update({ status: 'nao-concluida', faturavel: 'indefinido' })
    .eq('tenant_id', tenantId)
    .eq('produto', d.produto)
    .eq('documento_hmac', d.documentoHmac)
    .eq('status', 'em-andamento')
    .lt('quando', d.antesDeIso)
    .select('id')
  if (error) falha(error, 'encerrar')
  return ((data ?? []) as unknown[]).length
}

/** Uma consulta do tenant pelo código (`C-NNNN`). Outra imobiliária = `null`, igual a «não existe». */
export async function buscarConsulta(db: SupabaseClient, tenantId: string, id: string): Promise<{ consulta: ConsultaFeita; quandoIso: string } | null> {
  const { data, error } = await db.from('gestao_consultas').select(COLUNAS_CONSULTA).eq('tenant_id', tenantId).eq('id', id).maybeSingle()
  if (error) falha(error, 'buscar')
  if (!data) return null
  return { consulta: toConsultaModel(data), quandoIso: (data as { quando: string }).quando }
}
