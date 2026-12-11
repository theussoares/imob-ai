import { listPublicReviews } from '~~/server/repositories/review.repository'
import type { PublicReview } from '~~/shared/models/review'

/**
 * Avaliações publicadas, para a home e o Quem somos (pacote premium).
 *
 * Lista vazia — e não 404 — quando a seção está desligada ou sem recurso
 * (`premiumSite` já chega efetivo do middleware): a página só esconde a seção,
 * e um erro aqui não pode derrubar a home.
 *
 * Falha de leitura também vira lista vazia, com log: avaliação é enfeite de
 * conversão, a home sem ela continua vendendo.
 */
export default defineEventHandler(async (event): Promise<PublicReview[]> => {
  const tenant = useTenantContext(event)
  if (!tenant.premiumSite?.sections.reviews) return []
  try {
    return await cached(tenantCacheKey(tenant.id, 'reviews:public'), () =>
      listPublicReviews(serviceSupabase(), tenant.id),
    )
  } catch (e) {
    logError('reviews.leitura_falhou', { tenant: tenant.slug, reason: errMessage(e) })
    return []
  }
})
