/** Avaliação de cliente, como o painel a vê (0073). */
export const REVIEW_STATUSES = ['pending', 'approved', 'hidden'] as const
export type ReviewStatus = (typeof REVIEW_STATUSES)[number]

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: 'Pendente',
  approved: 'Publicada',
  hidden: 'Oculta',
}

export const REVIEW_SOURCES = ['google', 'manual'] as const
export type ReviewSource = (typeof REVIEW_SOURCES)[number]

export interface Review {
  id: string
  authorName: string
  rating: number
  body: string
  /** YYYY-MM-DD: a data da avaliação, não a do cadastro aqui. */
  reviewedOn: string
  source: ReviewSource
  status: ReviewStatus
}

export type ReviewInput = Omit<Review, 'id'>

/**
 * O recorte público. Sem `id` nem `status` (só sai `approved`), e o nome já
 * abreviado pelo servidor ("Maria S.") — o nome completo nunca vai ao HTML.
 */
export interface PublicReview {
  authorName: string
  rating: number
  body: string
  reviewedOn: string
  source: ReviewSource
}
