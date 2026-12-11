import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'
import type { PortalUser } from '~~/shared/models/portal'
import type { PapelPortal } from '~~/shared/models/portal-gestao'
import { toVinculoPortal, type VinculoPortal } from '~~/server/mappers/gestao-portal-vinculo'
import { toPortalUserModel } from '~~/server/mappers/portal-user.mapper'

type Client = SupabaseClient<Database>

const COLUNAS_CLIENTE = 'id, tenant_id, user_id, name, email, doc, phone, active, access_confirmed_at, first_login_at, last_recovery_at, created_at, updated_at'
const COLUNAS = 'id, tenant_id, locacao_id, papel, pessoa_ref, portal_user_id, criado_por, created_at'

/**
 * Vínculos entre uma pessoa da locação e um cliente do portal (`gestao_portal_vinculos`, 0065).
 *
 * O client é a service_role (`ctx.db`): a tabela não tem policy para ninguém, então o
 * único filtro de tenant é o `eq('tenant_id', …)` de cada query abaixo.
 */

function falha(error: { message?: string }, o: string): never {
  // O texto do PostgREST (nome de tabela, constraint) não vai na `statusMessage`: o portal é lido por
  // clientes, e esta função também serve as leituras do cliente. Vai para o log do servidor.
  logError('gestao.portal_vinculo_falhou', { operacao: o, reason: error.message ?? 'erro' })
  throw createError({ statusCode: 500, statusMessage: `Falha ao ${o} o acesso à Área do Cliente.` })
}

/** Unique `(tenant_id, locacao_id, pessoa_ref)` violado: a pessoa já tinha acesso nesta locação. */
export async function criarVinculo(
  db: Client,
  tenantId: string,
  v: Omit<VinculoPortal, 'id' | 'criadoEm'>,
): Promise<VinculoPortal | 'duplicado'> {
  const { data, error } = await db
    .from('gestao_portal_vinculos')
    .insert({
      tenant_id: tenantId,
      locacao_id: v.locacaoId,
      papel: v.papel,
      pessoa_ref: v.pessoaRef,
      portal_user_id: v.portalUserId,
      criado_por: v.criadoPor,
    })
    .select(COLUNAS)
    .single()
  if ((error as { code?: string } | null)?.code === '23505') return 'duplicado'
  if (error) falha(error, 'liberar')
  return toVinculoPortal(data!)
}

/** `locacaoId` no where: um vínculo de outra locação do mesmo tenant não é apagável por esta rota. */
export async function removerVinculo(db: Client, tenantId: string, locacaoId: string, vinculoId: string): Promise<boolean> {
  const { data, error } = await db
    .from('gestao_portal_vinculos')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('locacao_id', locacaoId)
    .eq('id', vinculoId)
    .select('id')
  if (error) falha(error, 'revogar')
  return (data?.length ?? 0) > 0
}

export async function listarVinculosDaLocacao(db: Client, tenantId: string, locacaoId: string): Promise<VinculoPortal[]> {
  const { data, error } = await db
    .from('gestao_portal_vinculos')
    .select(COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('locacao_id', locacaoId)
    .order('created_at', { ascending: true })
  if (error) falha(error, 'listar')
  return (data ?? []).map(toVinculoPortal)
}

export async function listarVinculosDoCliente(db: Client, tenantId: string, portalUserId: string): Promise<VinculoPortal[]> {
  const { data, error } = await db
    .from('gestao_portal_vinculos')
    .select(COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('portal_user_id', portalUserId)
    .order('created_at', { ascending: true })
  if (error) falha(error, 'listar')
  return (data ?? []).map(toVinculoPortal)
}

/**
 * O vínculo EXATO deste cliente com esta locação, neste papel. Os quatro filtros vão ao banco: um
 * vínculo de outro cliente, de outra locação ou de outro papel volta `null`, igual a um que não existe.
 */
export async function buscarVinculoDoCliente(
  db: Client,
  tenantId: string,
  portalUserId: string,
  locacaoId: string,
  papel: PapelPortal,
): Promise<VinculoPortal | null> {
  const { data, error } = await db
    .from('gestao_portal_vinculos')
    .select(COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('portal_user_id', portalUserId)
    .eq('locacao_id', locacaoId)
    .eq('papel', papel)
    // O mesmo cliente pode ocupar duas posições de fiador (`fiador:0` e `fiador:1`; o unique da 0065 é por
    // posição) e `maybeSingle()` com 2 linhas é erro. O recorte de fiador não usa `pessoa_ref`: qualquer uma serve.
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) falha(error, 'buscar')
  return data ? toVinculoPortal(data) : null
}

/** Cliente do portal deste tenant pelo e-mail (já normalizado). `null` se não há cadastro. */
export async function buscarClientePorEmail(db: Client, tenantId: string, email: string): Promise<PortalUser | null> {
  const { data, error } = await db.from('portal_users').select(COLUNAS_CLIENTE).eq('tenant_id', tenantId).eq('email', email).maybeSingle()
  if (error) falha(error, 'buscar')
  return data ? toPortalUserModel(data) : null
}

export async function listarClientesPorIds(db: Client, tenantId: string, ids: string[]): Promise<PortalUser[]> {
  if (!ids.length) return []
  const { data, error } = await db.from('portal_users').select(COLUNAS_CLIENTE).eq('tenant_id', tenantId).in('id', ids)
  if (error) falha(error, 'listar')
  return (data ?? []).map(toPortalUserModel)
}

/**
 * Vínculos de TODOS os tenants, em ordem de id, depois de `depoisDe` (paginação por chave: o cron apaga
 * enquanto lê, e `range` pularia linhas quando as anteriores somem). Só o cron de retenção chama: a tabela
 * só guarda acesso vivo — o corte de 90 dias apaga o resto —, então percorrê-la inteira fica do tamanho da
 * carteira ativa, e é o que permite conferir a locação de cada vínculo sem juntar as tabelas no PostgREST.
 */
export async function vinculosEmLote(
  db: Client,
  depoisDe: string | null,
  limite: number,
): Promise<{ id: string; tenantId: string; locacaoId: string }[]> {
  let q = db.from('gestao_portal_vinculos').select('id, tenant_id, locacao_id')
  if (depoisDe) q = q.gt('id', depoisDe)
  const { data, error } = await q.order('id', { ascending: true }).limit(limite)
  if (error) falha(error, 'listar')
  return (data ?? []).map((r) => ({ id: r.id, tenantId: r.tenant_id, locacaoId: r.locacao_id }))
}

/** Apaga o acesso de todos os clientes a estas locações deste tenant. Devolve quantos vínculos saíram. */
export async function removerVinculosDasLocacoes(db: Client, tenantId: string, locacaoIds: string[]): Promise<number> {
  if (!locacaoIds.length) return 0
  const { data, error } = await db
    .from('gestao_portal_vinculos')
    .delete()
    .eq('tenant_id', tenantId)
    .in('locacao_id', locacaoIds)
    .select('id')
  if (error) falha(error, 'revogar')
  return data?.length ?? 0
}

/**
 * Vínculos de TODOS os tenants que ainda não receberam o aviso de fim de acesso (0071), em ordem de id, depois
 * de `depoisDe`. Só o cron do aviso chama. Paginação por chave, como `vinculosEmLote`: a marca muda enquanto o
 * cron lê, e `range` pularia linhas quando as anteriores deixam de casar com o `is null`.
 */
export async function vinculosSemAvisoFimAcesso(
  db: Client,
  depoisDe: string | null,
  limite: number,
): Promise<{ id: string; tenantId: string; locacaoId: string; papel: PapelPortal; portalUserId: string }[]> {
  let q = db
    .from('gestao_portal_vinculos')
    .select('id, tenant_id, locacao_id, papel, portal_user_id')
    .is('aviso_fim_acesso_em', null)
  if (depoisDe) q = q.gt('id', depoisDe)
  const { data, error } = await q.order('id', { ascending: true }).limit(limite)
  if (error) falha(error, 'listar')
  return (data ?? []).map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    locacaoId: r.locacao_id,
    papel: r.papel as PapelPortal,
    portalUserId: r.portal_user_id,
  }))
}

/**
 * Marca os vínculos como avisados ANTES de enviar o e-mail, e devolve só os ids que esta chamada de fato marcou.
 * O `is('aviso_fim_acesso_em', null)` na escrita é a guarda contra duas execuções do cron ao mesmo tempo: o
 * banco serializa os updates, e quem chega depois não casa a linha e não recebe o id de volta, então não envia.
 * Alternativa descartada: ler, enviar e marcar depois — deixa a janela aberta para o envio duplo.
 */
export async function reservarAvisoFimAcesso(db: Client, tenantId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return []
  const { data, error } = await db
    .from('gestao_portal_vinculos')
    .update({ aviso_fim_acesso_em: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .in('id', ids)
    .is('aviso_fim_acesso_em', null)
    .select('id')
  if (error) falha(error, 'reservar o aviso de')
  return (data ?? []).map((r) => r.id)
}

/** Devolve a marca a `null` quando o envio falhou, para o cron tentar de novo no dia seguinte. */
export async function desfazerAvisoFimAcesso(db: Client, tenantId: string, ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await db
    .from('gestao_portal_vinculos')
    .update({ aviso_fim_acesso_em: null })
    .eq('tenant_id', tenantId)
    .in('id', ids)
  if (error) falha(error, 'desfazer o aviso de')
}
