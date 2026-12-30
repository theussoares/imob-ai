import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * `gestao_rede_busca_conta` (0076): login da Rede Busca de cada imobiliária. Service
 * role, sem RLS para salvar: `tenant_id` em toda query.
 *
 * Duas leituras de propósito. `lerConta` traz a senha cifrada e só serve ao servidor,
 * na hora de consultar. `lerContaPublica` é a que a API devolve à tela, e nem PEDE a
 * senha ao banco: o que não é lido não tem como escapar num payload.
 */

export interface ContaRedeBusca {
  login: string
  senhaCifrada: string
  atualizadoPorNome: string | null
  atualizadoEm: string
}

export type ContaRedeBuscaPublica = Omit<ContaRedeBusca, 'senhaCifrada'>

function falha(error: { message?: string } | null, o: string): never {
  throw createError({ statusCode: 500, statusMessage: `Falha ao ${o} o login da Rede Busca.`, message: error?.message })
}

export async function lerConta(db: SupabaseClient, tenantId: string): Promise<ContaRedeBusca | null> {
  const { data, error } = await db
    .from('gestao_rede_busca_conta')
    .select('login, senha_cifrada, atualizado_por_nome, atualizado_em')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) falha(error, 'ler')
  const r = data as { login: string; senha_cifrada: string; atualizado_por_nome: string | null; atualizado_em: string } | null
  return r ? { login: r.login, senhaCifrada: r.senha_cifrada, atualizadoPorNome: r.atualizado_por_nome, atualizadoEm: r.atualizado_em } : null
}

export async function lerContaPublica(db: SupabaseClient, tenantId: string): Promise<ContaRedeBuscaPublica | null> {
  const { data, error } = await db
    .from('gestao_rede_busca_conta')
    .select('login, atualizado_por_nome, atualizado_em')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) falha(error, 'ler')
  const r = data as { login: string; atualizado_por_nome: string | null; atualizado_em: string } | null
  return r ? { login: r.login, atualizadoPorNome: r.atualizado_por_nome, atualizadoEm: r.atualizado_em } : null
}

export async function salvarConta(
  db: SupabaseClient,
  tenantId: string,
  c: { login: string; senhaCifrada: string; userId: string; nome: string },
  agora: Date = new Date(),
): Promise<void> {
  const { error } = await db.from('gestao_rede_busca_conta').upsert(
    {
      tenant_id: tenantId,
      login: c.login,
      senha_cifrada: c.senhaCifrada,
      atualizado_por: c.userId,
      atualizado_por_nome: c.nome,
      atualizado_em: agora.toISOString(),
    },
    { onConflict: 'tenant_id' },
  )
  if (error) falha(error, 'salvar')
}

export async function removerConta(db: SupabaseClient, tenantId: string): Promise<void> {
  const { error } = await db.from('gestao_rede_busca_conta').delete().eq('tenant_id', tenantId)
  if (error) falha(error, 'remover')
}
