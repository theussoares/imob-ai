import { listReviews } from '~~/server/repositories/review.repository'

export default defineEventHandler(async (event) => {
  const { tenant } = await exigirAvaliacoes(event)
  return listReviews(serviceSupabase(), tenant.id)
})
