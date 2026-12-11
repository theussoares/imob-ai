import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'
import type { PublicReview, Review, ReviewInput } from '~~/shared/models/review'
import { toPublicReview, toReviewModel, toReviewRow } from '~~/server/mappers/review.mapper'

type Client = SupabaseClient<Database>

/**
 * `tenant_reviews` só é alcançável pela service_role (0073: revoke de anon e
 * authenticated). Sem RLS para segurar, o `tenant_id` no where de TODA query
 * é a única barreira entre imobiliárias — e o `status` é a única entre o que
 * foi moderado e o que não foi.
 */
const ADMIN_COLUMNS = 'id, author_name, rating, body, reviewed_on, source, status'
const PUBLIC_COLUMNS = 'author_name, rating, body, reviewed_on, source'

/** Teto da seção pública: a página não é um mural, e o HTML não cresce sem limite. */
export const PUBLIC_REVIEWS_MAX = 12

export async function listPublicReviews(client: Client, tenantId: string): Promise<PublicReview[]> {
  const { data, error } = await client
    .from('tenant_reviews')
    .select(PUBLIC_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('status', 'approved')
    .order('reviewed_on', { ascending: false })
    .limit(PUBLIC_REVIEWS_MAX)
  if (error) throw error
  return (data ?? []).map(toPublicReview)
}

export async function listReviews(client: Client, tenantId: string): Promise<Review[]> {
  const { data, error } = await client
    .from('tenant_reviews')
    .select(ADMIN_COLUMNS)
    .eq('tenant_id', tenantId)
    .order('reviewed_on', { ascending: false })
    .limit(500)
  if (error) throw error
  return (data ?? []).map(toReviewModel)
}

export async function createReview(client: Client, tenantId: string, input: ReviewInput, userId: string): Promise<Review> {
  const { data, error } = await client
    .from('tenant_reviews')
    .insert(toReviewRow(input, tenantId, userId))
    .select(ADMIN_COLUMNS)
    .single()
  if (error) throw error
  return toReviewModel(data)
}

/** `null` quando o id não é deste tenant (ou não existe): quem chama responde 404. */
export async function updateReview(
  client: Client,
  tenantId: string,
  id: string,
  input: ReviewInput,
  userId: string,
): Promise<Review | null> {
  const { tenant_id: _t, ...campos } = toReviewRow(input, tenantId, userId)
  const { data, error } = await client
    .from('tenant_reviews')
    .update({ ...campos, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select(ADMIN_COLUMNS)
    .maybeSingle()
  if (error) throw error
  return data ? toReviewModel(data) : null
}

export async function deleteReview(client: Client, tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await client
    .from('tenant_reviews')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select('id')
  if (error) throw error
  return (data ?? []).length > 0
}
