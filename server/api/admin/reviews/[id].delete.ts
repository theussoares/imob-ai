import { deleteReview } from '~~/server/repositories/review.repository'

export default defineEventHandler(async (event) => {
  const { tenant } = await exigirAvaliacoes(event)
  const id = idDaAvaliacao(event)
  if (!(await deleteReview(serviceSupabase(), tenant.id, id))) {
    throw createError({ statusCode: 404, statusMessage: 'Avaliação não encontrada.' })
  }
  await invalidateTenantCache(tenant.id)
  return { ok: true }
})
