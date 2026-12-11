import { updateReview } from '~~/server/repositories/review.repository'
import { lerReview } from '~~/shared/utils/review'

export default defineEventHandler(async (event) => {
  const { tenant, user } = await exigirAvaliacoes(event)
  const id = idDaAvaliacao(event)
  const r = lerReview(await readBody(event))
  if (!r.ok) throw createError({ statusCode: 422, statusMessage: r.erro })
  const salva = await updateReview(serviceSupabase(), tenant.id, id, r.review, user.id)
  if (!salva) throw createError({ statusCode: 404, statusMessage: 'Avaliação não encontrada.' })
  await invalidateTenantCache(tenant.id)
  return salva
})
