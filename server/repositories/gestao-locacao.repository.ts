import type { SupabaseClient } from '@supabase/supabase-js'
import type { Locacao } from '~~/layers/gestao/domain/types'
import { STATUS_LOCACAO } from '~~/layers/gestao/domain/locacao-status'
import {
  toLocacaoModel,
  toLocacaoRow,
  type GestaoLocacaoRow,
  type LocacaoVersionada,
} from '~~/server/mappers/gestao-locacao'
import { recusarPorLimite } from '~~/server/utils/limites-plano'

/**
 * `gestao_locacoes` (0062) e as leituras que a locação precisa de tabelas vizinhas.
 *
 * Client sem o tipo `Database`: `shared/types/database.types.ts` é gerado do banco
 * e esta tabela só passa a existir nele depois que a migration for aplicada. O
 * schema Zod do mapper faz o papel do tipo.
 *
 * Toda query leva `tenant_id` no where: o client é a service role e não há RLS
 * para salvar (CLAUDE.md, invariante 2). Colunas sempre listadas, nunca `*`.
 */

const COLUNAS = 'tenant_id, id, corretor_id, imovel_id, status, arquivado, etapa, versao, dados, updated_at'

/** Limite fixo por lista nesta fase (spec do backend). */
export const LIMITE_LISTA = 200

export interface FiltroLocacoes {
  /** true = só arquivadas; false = só as ativas */
  arquivadas: boolean
  /** Presente = escopo do corretor («só os meus»). */
  corretorId?: string | null
  /** Ausente = todos os status. */
  status?: string
}

function falha(error: { message?: string } | null, o: string): never {
  throw createError({ statusCode: 500, statusMessage: `Falha ao ${o} locações.`, message: error?.message })
}

function consulta(db: SupabaseClient, tenantId: string, filtro: FiltroLocacoes, opcoes?: { count: 'exact'; head?: boolean }) {
  let q = db.from('gestao_locacoes').select(COLUNAS, opcoes).eq('tenant_id', tenantId).eq('arquivado', filtro.arquivadas)
  if (filtro.corretorId) q = q.eq('corretor_id', filtro.corretorId)
  if (filtro.status) q = q.eq('status', filtro.status)
  // `id` desempata: com `updated_at` igual a página seguinte repetiria ou pularia linhas.
  return q.order('updated_at', { ascending: false }).order('id', { ascending: false })
}

export async function listarLocacoes(db: SupabaseClient, tenantId: string, filtro: FiltroLocacoes): Promise<LocacaoVersionada[]> {
  // Corretor sem vínculo (`brokerId` nulo) não tem «os meus»: lista vazia, e não a
  // lista de todos por esquecimento do filtro.
  if (filtro.corretorId === null) return []
  const { data, error } = await consulta(db, tenantId, filtro).limit(LIMITE_LISTA)
  if (error) falha(error, 'listar')
  return ((data ?? []) as GestaoLocacaoRow[]).map(toLocacaoModel)
}

/** Uma página, com o total que casa com o filtro (contagem do banco). */
export async function listarLocacoesPagina(
  db: SupabaseClient,
  tenantId: string,
  filtro: FiltroLocacoes,
  pagina: number,
  porPagina: number,
): Promise<{ locacoes: LocacaoVersionada[]; total: number }> {
  if (filtro.corretorId === null) return { locacoes: [], total: 0 }
  const de = (pagina - 1) * porPagina
  const { data, error, count } = await consulta(db, tenantId, filtro, { count: 'exact' }).range(de, de + porPagina - 1)
  if (error) {
    // Página além do fim: o PostgREST responde 416 (PGRST103) em vez de lista vazia; o total vem de uma contagem sem linhas.
    if ((error as { code?: string }).code !== 'PGRST103') falha(error, 'listar')
    const { count: total, error: erroContagem } = await consulta(db, tenantId, filtro, { count: 'exact', head: true })
    if (erroContagem) falha(erroContagem, 'listar')
    return { locacoes: [], total: total ?? 0 }
  }
  return { locacoes: ((data ?? []) as GestaoLocacaoRow[]).map(toLocacaoModel), total: count ?? 0 }
}

/**
 * Locações por status sob o MESMO escopo da lista (tenant, arquivadas, corretor), sem o filtro de status.
 * Contagem exata do banco por status, em paralelo: ler as linhas esbarraria no corte de 1000 do PostgREST.
 * `corretorId === null` (corretor sem vínculo) não vê nenhuma, como em `listarLocacoes`.
 */
export async function contarLocacoesPorStatus(
  db: SupabaseClient,
  tenantId: string,
  filtro: Omit<FiltroLocacoes, 'status'>,
  statusValidos: readonly string[],
): Promise<Record<string, number>> {
  if (filtro.corretorId === null) return Object.fromEntries(statusValidos.map((s) => [s, 0]))
  const pares = await Promise.all(
    statusValidos.map(async (status) => {
      const { count, error } = await consulta(db, tenantId, { ...filtro, status }, { count: 'exact', head: true })
      if (error) falha(error, 'listar')
      return [status, count ?? 0] as const
    }),
  )
  return Object.fromEntries(pares)
}

/** Teto e bloco da busca por texto: mesma razão de `listarTodasVendas`. */
export const LIMITE_BUSCA = 5000
const BLOCO = 1000

export async function listarTodasLocacoes(
  db: SupabaseClient,
  tenantId: string,
  filtro: FiltroLocacoes,
): Promise<{ locacoes: LocacaoVersionada[]; truncado: boolean }> {
  if (filtro.corretorId === null) return { locacoes: [], truncado: false }
  const rows: GestaoLocacaoRow[] = []
  for (let de = 0; de < LIMITE_BUSCA; de += BLOCO) {
    const { data, error } = await consulta(db, tenantId, filtro).range(de, de + BLOCO - 1)
    if (error) falha(error, 'listar')
    const bloco = (data ?? []) as GestaoLocacaoRow[]
    rows.push(...bloco)
    if (bloco.length < BLOCO) return { locacoes: rows.map(toLocacaoModel), truncado: false }
  }
  return { locacoes: rows.map(toLocacaoModel), truncado: true }
}

/**
 * `corretorId` presente restringe ao corretor: o id de outro corretor volta `null`,
 * igual a um id que não existe — a resposta não revela que a locação existe.
 */
export async function buscarLocacao(
  db: SupabaseClient,
  tenantId: string,
  id: string,
  escopo: { corretorId?: string | null } = {},
): Promise<LocacaoVersionada | null> {
  if (escopo.corretorId === null) return null
  let q = db.from('gestao_locacoes').select(COLUNAS).eq('tenant_id', tenantId).eq('id', id)
  if (escopo.corretorId) q = q.eq('corretor_id', escopo.corretorId)
  const { data, error } = await q.maybeSingle()
  if (error) falha(error, 'buscar')
  return data ? toLocacaoModel(data as GestaoLocacaoRow) : null
}

/**
 * As locações pelos ids, sem filtro de arquivadas nem de corretor: quem chama (a Área do Cliente) já
 * chega com os ids vindos de vínculos do próprio cliente. Ids em lote evitam uma ida ao banco por locação.
 */
export async function buscarLocacoesPorIds(db: SupabaseClient, tenantId: string, ids: string[]): Promise<LocacaoVersionada[]> {
  if (!ids.length) return []
  const { data, error } = await db.from('gestao_locacoes').select(COLUNAS).eq('tenant_id', tenantId).in('id', ids)
  if (error) falha(error, 'buscar')
  return ((data ?? []) as GestaoLocacaoRow[]).map(toLocacaoModel)
}

/**
 * Maior id do ano, para numerar a próxima abertura (`L-AAAA-NNNN`). Ordena o texto:
 * correto enquanto o número tiver 4 dígitos; passando de 9999 locações num ano por
 * imobiliária isto precisa virar coluna numérica.
 */
export async function ultimoIdDoAno(db: SupabaseClient, tenantId: string, ano: number): Promise<string | null> {
  const { data, error } = await db
    .from('gestao_locacoes')
    .select('id')
    .eq('tenant_id', tenantId)
    .ilike('id', `L-${ano}-%`)
    .order('id', { ascending: false })
    .limit(1)
  if (error) falha(error, 'numerar')
  return ((data ?? []) as { id: string }[])[0]?.id ?? null
}

/** Insere a locação nova (versão 1). `'duplicada'` = outro request pegou o mesmo número. */
export async function inserirLocacao(db: SupabaseClient, tenantId: string, locacao: Locacao): Promise<'ok' | 'duplicada'> {
  const { error } = await db.from('gestao_locacoes').insert({ ...toLocacaoRow(locacao, tenantId), versao: 1 })
  if ((error as { code?: string } | null)?.code === '23505') return 'duplicada'
  recusarPorLimite(error)
  if (error) falha(error, 'criar')
  return 'ok'
}

/**
 * Grava com concorrência otimista: o `where versao = $anterior` faz quem chegou
 * depois não achar linha para atualizar, e o `select()` final é o que mostra isso
 * (sem ele o PostgREST devolve sucesso com zero linhas afetadas).
 */
export async function gravarLocacao(
  db: SupabaseClient,
  tenantId: string,
  locacao: Locacao,
  versaoAnterior: number,
  opcoes: { semMovimento?: boolean } = {},
): Promise<'ok' | 'conflito'> {
  // `tenant_id` e `id` ficam fora do SET: a chave não muda e o tenant não é regravado.
  const { tenant_id: _t, id: _i, ...campos } = toLocacaoRow(locacao, tenantId)
  // `updated_at` é o «último movimento» que conta o encerramento presumido (`paradasAntesDoContrato`). Uma
  // gravação `semMovimento` (suspender e retomar a guarda) não mexe nele: senão retomar a guarda de uma proposta
  // parada há anos recomeçaria os 5 anos, e a política diz que o tempo suspenso não é descontado nem somado.
  const movimento = opcoes.semMovimento ? {} : { updated_at: new Date().toISOString() }
  const { data, error } = await db
    .from('gestao_locacoes')
    .update({ ...campos, versao: versaoAnterior + 1, ...movimento })
    .eq('tenant_id', tenantId)
    .eq('id', locacao.id)
    .eq('versao', versaoAnterior)
    .select('id')
  recusarPorLimite(error)
  if (error) falha(error, 'gravar')
  return ((data ?? []) as unknown[]).length ? 'ok' : 'conflito'
}

/** O corretor existe NESTA imobiliária? Impede apontar a locação para o corretor de outro cliente. */
export async function corretorDoTenant(db: SupabaseClient, tenantId: string, corretorId: string): Promise<boolean> {
  const { data, error } = await db.from('brokers').select('id').eq('tenant_id', tenantId).eq('id', corretorId).maybeSingle()
  if (error) falha(error, 'validar o corretor das')
  return !!data
}

/** O imóvel existe NESTA imobiliária? Mesma razão: `imovelId` vem do corpo da requisição. */
export async function imovelDoTenant(db: SupabaseClient, tenantId: string, imovelId: string): Promise<boolean> {
  const { data, error } = await db.from('properties').select('id').eq('tenant_id', tenantId).eq('id', imovelId).maybeSingle()
  if (error) falha(error, 'validar o imóvel das')
  return !!data
}

/**
 * Locações em andamento do imóvel (não encerradas e não arquivadas): a regra
 * «não excluir imóvel com locação ativa». O filtro roda no banco, com o mesmo
 * critério de `situacaoImovel` do domínio. Linha ilegível propaga o erro em vez
 * de ser ignorada: o guarda de exclusão falha fechado (500), nunca aberto.
 */
export async function locacoesAtivasDoImovel(db: SupabaseClient, tenantId: string, imovelId: string): Promise<Locacao[]> {
  const { data, error } = await db
    .from('gestao_locacoes')
    .select(COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('imovel_id', imovelId)
    .eq('arquivado', false)
    .neq('status', 'Encerrada')
  if (error) falha(error, 'consultar')
  return ((data ?? []) as GestaoLocacaoRow[]).map((r) => toLocacaoModel(r).locacao)
}

/**
 * Das locações `ids` deste tenant, as encerradas ANTES de `corte` (ISO). Filtra pela coluna `encerrada_em`, e
 * não pelo status ou por `arquivado`: arquivar é organização do painel, não muda o prazo do cliente. Sem
 * `encerrada_em` a linha não casa com o `lt` (null não compara), então nunca há corte.
 */
export async function encerradasAntesDe(db: SupabaseClient, tenantId: string, ids: string[], corte: string): Promise<string[]> {
  if (!ids.length) return []
  const { data, error } = await db.from('gestao_locacoes').select('id').eq('tenant_id', tenantId).in('id', ids).lt('encerrada_em', corte)
  if (error) falha(error, 'consultar')
  return ((data ?? []) as { id: string }[]).map((r) => r.id)
}

/**
 * Das locações `ids` deste tenant, as encerradas de `de` a `ate` (datas `AAAA-MM-DD`, extremos incluídos), com o
 * dia do encerramento: o aviso de fim de acesso precisa dele para dizer a data em que o acesso acaba. Coluna
 * `encerrada_em` pelo mesmo motivo de `encerradasAntesDe`: arquivar não muda o prazo do cliente.
 */
export async function encerradasNaJanela(
  db: SupabaseClient,
  tenantId: string,
  ids: string[],
  de: string,
  ate: string,
): Promise<{ id: string; encerradaEm: string }[]> {
  if (!ids.length) return []
  const { data, error } = await db
    .from('gestao_locacoes')
    .select('id, encerrada_em')
    .eq('tenant_id', tenantId)
    .in('id', ids)
    .gte('encerrada_em', de)
    .lte('encerrada_em', ate)
  if (error) falha(error, 'consultar')
  return ((data ?? []) as { id: string; encerrada_em: string }[]).map((r) => ({ id: r.id, encerradaEm: r.encerrada_em }))
}

/**
 * Locações que passaram do prazo de guarda e ainda não foram expurgadas, de TODOS os tenants, as mais antigas
 * primeiro. Só o cron de retenção chama (não há tenant no cron, como em `purgeStaleLeads`); cada escrita que
 * vem depois usa o `tenantId` devolvido aqui, que é o da linha.
 *
 * O filtro em `dados->>expurgadaEm` é o que faz o lote andar: sem ele, as `limite` primeiras já expurgadas
 * voltariam todo dia e a locação de número `limite + 1` nunca chegaria a ser lida.
 *
 * Linha que não passa no schema fica de fora (e no log), em vez de derrubar o lote inteiro.
 */
export async function locacoesParaExpurgo(
  db: SupabaseClient,
  corte: string,
  limite: number,
): Promise<{ tenantId: string; item: LocacaoVersionada }[]> {
  const { data, error } = await db
    .from('gestao_locacoes')
    .select(COLUNAS)
    .lt('encerrada_em', corte)
    .is('dados->>expurgadaEm', null)
    // Guarda suspensa (processo em curso) fica fora do lote, e não só pulada depois: pulada, ocuparia o lugar de
    // outra todo dia, e `limite` suspensas travariam a fila inteira.
    .is('guarda_suspensa_em', null)
    .order('encerrada_em', { ascending: true })
    .limit(limite)
  if (error) falha(error, 'consultar')
  return legiveis(data).map(({ tenantId, item }) => ({ tenantId, item }))
}

/** Status de antes do contrato: a locação que parou aqui nunca vai ganhar `encerradaEm` pelo botão de encerrar. */
const ANTES_DO_CONTRATO = STATUS_LOCACAO.filter((s) => s !== 'Ativa' && s !== 'Encerrada')

/**
 * Locações que pararam antes do contrato (proposta abandonada, inquilino que desistiu) e não foram tocadas
 * desde antes de `corte`, de TODOS os tenants. Sem esta busca, o CPF, a renda e os documentos de quem só fez
 * uma proposta ficariam para sempre: o expurgo conta a partir de `encerrada_em`, e ninguém encerra uma locação
 * que nunca começou (`encerrarLocacao` exige Ativa).
 *
 * A Ativa sem movimento fica de fora por decisão: contrato vencido continua valendo por prazo indeterminado
 * (Lei 8.245, art. 46, § 1º), e presumir o fim de uma locação que pode estar em curso apagaria a prova de quem
 * ainda mora lá. Essa a imobiliária encerra pelo painel.
 *
 * `updated_at` é a última gravação da locação, de qualquer origem (painel, Área do Cliente, cron). Só o cron de
 * retenção chama; cada escrita depois usa o `tenantId` devolvido, que é o da linha.
 */
export async function paradasAntesDoContrato(
  db: SupabaseClient,
  corte: string,
  limite: number,
): Promise<{ tenantId: string; item: LocacaoVersionada; ultimaGravacao: string }[]> {
  const { data, error } = await db
    .from('gestao_locacoes')
    .select(COLUNAS)
    .in('status', ANTES_DO_CONTRATO)
    .is('encerrada_em', null)
    .is('guarda_suspensa_em', null)
    .lt('updated_at', corte)
    .order('updated_at', { ascending: true })
    .limit(limite)
  if (error) falha(error, 'consultar')
  return legiveis(data)
}

/** Linha que não passa no schema fica de fora (e no log), em vez de derrubar o lote inteiro. */
function legiveis(data: unknown): { tenantId: string; item: LocacaoVersionada; ultimaGravacao: string }[] {
  return ((data ?? []) as GestaoLocacaoRow[]).flatMap((row) => {
    try {
      return [{ tenantId: row.tenant_id, item: toLocacaoModel(row), ultimaGravacao: row.updated_at }]
    } catch (e) {
      logError('gestao.locacao_ilegivel', { tenant: row.tenant_id, locacaoId: row.id, reason: errMessage(e) })
      return []
    }
  })
}
