import type { SupabaseClient } from '@supabase/supabase-js'
import type { TipoEvento } from '~~/shared/models/classificados'
import type { FiltrosBusca } from '~~/shared/utils/classificados-rastreio'

/**
 * Eventos e aparições do rastreamento próprio (0077). Client sem o tipo
 * `Database`, como o repository de anúncios. Toda query leva `tenant_id`: a
 * service_role ignora RLS (CLAUDE.md, invariante 2).
 */
type Client = SupabaseClient

/** Teto da rpc: um evento de aparição não pode virar 1000 escritas. Uma página mostra bem menos. */
export const APARICOES_MAX = 60

export interface NovoEvento {
  tipo: TipoEvento
  dia: string
  visitante: string | null
  /** Hash sem user-agent, só para o limite por IP. */
  chaveIp?: string | null
  /** Já validado contra o tenant (e só anúncio no ar) por quem chama. */
  propertyId?: string
  origem?: string | null
  referencia?: string | null
  filtros?: FiltrosBusca | null
  resultados?: number
  caminho?: string
}

/** Só estes dois repetem no mesmo dia; o índice único parcial da 0077 os cobre. */
const UNICOS_NO_DIA: TipoEvento[] = ['abertura', 'clique_whatsapp']

/** Origem da última visita do mesmo visitante no mesmo dia: o clique no WhatsApp não carrega `?origem=`. */
async function origemDaVisita(db: Client, tenantId: string, dia: string, visitante: string): Promise<string | null> {
  const { data, error } = await db
    .from('classificados_eventos')
    .select('origem')
    .eq('tenant_id', tenantId)
    .eq('tipo', 'visita')
    .eq('visitante', visitante)
    .eq('dia', dia)
    .not('origem', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as { origem: string } | null)?.origem ?? null
}

/**
 * Grava um evento. Sem `origem`, herda a da última `visita` do visitante no dia.
 *
 * `abertura` e `clique_whatsapp` exigem visitante: com `visitante` NULL o índice
 * único não enxerga duplicata (NULL é sempre distinto) e o contador seria
 * inflável. Sem visitante nada é gravado.
 *
 * Insert simples e conflito `23505` tratado como "já contado". Nada de
 * `upsert`/`onConflict`: o índice é PARCIAL (`where tipo in (...)`) e o
 * Postgres não o infere a partir da lista de colunas, então o upsert falharia
 * em todo insert. Quem decide o que é duplicata é o banco, de forma atômica.
 */
export async function registrarEvento(db: Client, tenantId: string, e: NovoEvento): Promise<boolean> {
  if (UNICOS_NO_DIA.includes(e.tipo) && !e.visitante) return false

  let origem = e.origem ?? null
  if (!origem && e.visitante && e.tipo !== 'visita') origem = await origemDaVisita(db, tenantId, e.dia, e.visitante)

  const { error } = await db.from('classificados_eventos').insert({
    tenant_id: tenantId,
    tipo: e.tipo,
    dia: e.dia,
    property_id: e.propertyId ?? null,
    visitante: e.visitante,
    chave_ip: e.chaveIp ?? null,
    origem,
    referencia: e.referencia ?? null,
    filtros: e.filtros ?? null,
    resultados: e.resultados ?? null,
    caminho: e.caminho ?? null,
  })
  if (error && error.code !== '23505') throw error
  // `false` = o índice único já tinha este evento (23505): quem chama sabe se a linha é sua para desfazer.
  return !error
}

/** Desfaz um `clique_whatsapp` recém-gravado (o clique que levou 429 não é clique de verdade). */
export async function desfazerCliqueWhatsapp(
  db: Client,
  tenantId: string,
  c: { propertyId: string; visitante: string; dia: string },
): Promise<void> {
  const { error } = await db
    .from('classificados_eventos')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('tipo', 'clique_whatsapp')
    .eq('property_id', c.propertyId)
    .eq('visitante', c.visitante)
    .eq('dia', c.dia)
  if (error) throw error
}

/** Soma 1 aparição do dia por anúncio (rpc da 0077, atômica e restrita ao tenant). No máximo 60 ids, sem repetição. */
export async function somarAparicoes(db: Client, tenantId: string, dia: string, propertyIds: string[]): Promise<void> {
  const ids = [...new Set(propertyIds)].slice(0, APARICOES_MAX)
  if (!ids.length) return
  const { error } = await db.rpc('classificados_somar_aparicoes', { p_tenant: tenantId, p_dia: dia, p_ids: ids })
  if (error) throw error
}

/**
 * Códigos públicos -> ids dos anúncios DESTE tenant que estão no ar. Código
 * desconhecido, de outro tenant ou de anúncio em análise/fora do ar some do
 * resultado: o corpo vem do navegador e não pode gerar contador (nem revelar
 * a existência) de anúncio que não é público.
 */
export async function idsDeAnunciosNoAr(db: Client, tenantId: string, codigos: string[]): Promise<string[]> {
  if (!codigos.length) return []
  const { data: imoveis, error } = await db
    .from('properties')
    .select('id, code')
    .eq('tenant_id', tenantId)
    .in('code', codigos)
  if (error) throw error
  const ids = ((imoveis ?? []) as { id: string }[]).map((i) => i.id)
  if (!ids.length) return []
  const { data: anuncios, error: eAnuncios } = await db
    .from('classificados_anuncios')
    .select('property_id')
    .eq('tenant_id', tenantId)
    .eq('situacao', 'no_ar')
    .in('property_id', ids)
  if (eAnuncios) throw eAnuncios
  return ((anuncios ?? []) as { property_id: string }[]).map((a) => a.property_id)
}

/** Eventos recentes desta chave de IP neste tenant: base do limite do endpoint de eventos. */
export async function contarEventosDoIp(db: Client, tenantId: string, chaveIp: string, desdeIso: string): Promise<number> {
  const { count, error } = await db
    .from('classificados_eventos')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('chave_ip', chaveIp)
    .gte('created_at', desdeIso)
  if (error) throw error
  return count ?? 0
}

/**
 * Cliques no WhatsApp recentes desta pessoa, base do limite do redirect de contato.
 *
 * Conta por `chave_ip` (sem user-agent: trocar o UA não escapa) e só cai no
 * `visitante` quando não há IP identificável. Como o índice único dedup o mesmo
 * anúncio no dia, o total é de anúncios DISTINTOS: é exatamente a raspagem de
 * telefones que o limite quer frear, e reabrir o mesmo contato não consome nada.
 */
export async function contarCliquesWhatsapp(
  db: Client,
  tenantId: string,
  quem: { chaveIp: string | null; visitante: string },
  desdeIso: string,
): Promise<number> {
  let q = db
    .from('classificados_eventos')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('tipo', 'clique_whatsapp')
  q = quem.chaveIp ? q.eq('chave_ip', quem.chaveIp) : q.eq('visitante', quem.visitante)
  const { count, error } = await q.gte('created_at', desdeIso)
  if (error) throw error
  return count ?? 0
}
