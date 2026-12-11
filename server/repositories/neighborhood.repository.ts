import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'
import type { BairroCanonico, CatalogoBairros } from '~~/shared/utils/neighborhood'
import {
  NEIGHBORHOOD_ALIAS_SELECT,
  NEIGHBORHOOD_SELECT,
  toBairroCanonico,
  toCatalogoBairros,
} from '~~/server/mappers/neighborhood.mapper'

type Client = SupabaseClient<Database>

/**
 * Bairros canônicos e aliases de uma imobiliária (0072).
 *
 * ⚠️ As duas tabelas não têm RLS útil para o servidor: ele lê por
 * `serviceSupabase()`, e o `tenant_id` nos dois `where` é o único filtro entre
 * os bairros de uma imobiliária e os de outra. O `tenantId` vem de
 * `requireTenantMember`/contexto de gestão/`useTenantContext`, nunca do corpo.
 */
export async function getCatalogoBairros(client: Client, tenantId: string): Promise<CatalogoBairros> {
  const [bairros, aliases] = await Promise.all([
    client.from('neighborhoods').select(NEIGHBORHOOD_SELECT).eq('tenant_id', tenantId).order('name'),
    client.from('neighborhood_aliases').select(NEIGHBORHOOD_ALIAS_SELECT).eq('tenant_id', tenantId),
  ])
  if (bairros.error) throw bairros.error
  if (aliases.error) throw aliases.error
  return toCatalogoBairros(bairros.data ?? [], aliases.data ?? [])
}

/**
 * Cria o bairro canônico, ou devolve o que já existe com o mesmo slug.
 *
 * `upsert` com `ignoreDuplicates` seguido de leitura, e não `insert` puro: dois
 * cadastros simultâneos do mesmo bairro novo bateriam na unicidade
 * `(tenant_id, slug)`, e o segundo corretor veria um erro por um bairro que
 * acabou de passar a existir.
 */
export async function criarBairroCanonico(
  client: Client,
  tenantId: string,
  bairro: { name: string; slug: string },
): Promise<BairroCanonico> {
  const { error } = await client
    .from('neighborhoods')
    .upsert({ tenant_id: tenantId, name: bairro.name, slug: bairro.slug }, { onConflict: 'tenant_id,slug', ignoreDuplicates: true })
  if (error) throw error
  const { data, error: leitura } = await client
    .from('neighborhoods')
    .select(NEIGHBORHOOD_SELECT)
    .eq('tenant_id', tenantId)
    .eq('slug', bairro.slug)
    .single()
  if (leitura) throw leitura
  return toBairroCanonico(data)
}
