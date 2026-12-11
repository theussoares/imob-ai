import type { Database } from '~~/shared/types/database.types'
import type { PublicReview, Review, ReviewInput, ReviewSource, ReviewStatus } from '~~/shared/models/review'
import { nomeAbreviado } from '~~/shared/utils/review'

type ReviewRow = Database['public']['Tables']['tenant_reviews']['Row']
type ReviewInsert = Database['public']['Tables']['tenant_reviews']['Insert']

export type ReviewAdminRow = Pick<ReviewRow, 'id' | 'author_name' | 'rating' | 'body' | 'reviewed_on' | 'source' | 'status'>
export type ReviewPublicRow = Pick<ReviewRow, 'author_name' | 'rating' | 'body' | 'reviewed_on' | 'source'>

export function toReviewModel(row: ReviewAdminRow): Review {
  return {
    id: row.id,
    authorName: row.author_name,
    rating: row.rating,
    body: row.body,
    reviewedOn: row.reviewed_on,
    source: row.source as ReviewSource,
    status: row.status as ReviewStatus,
  }
}

/** O nome é abreviado AQUI, no servidor: o completo não pode nem chegar ao payload. */
export function toPublicReview(row: ReviewPublicRow): PublicReview {
  return {
    authorName: nomeAbreviado(row.author_name),
    rating: row.rating,
    body: row.body,
    reviewedOn: row.reviewed_on,
    source: row.source as ReviewSource,
  }
}

export function toReviewRow(input: ReviewInput, tenantId: string, userId: string): ReviewInsert {
  return {
    tenant_id: tenantId,
    author_name: input.authorName,
    rating: input.rating,
    body: input.body,
    reviewed_on: input.reviewedOn,
    source: input.source,
    status: input.status,
    updated_by: userId,
  }
}
