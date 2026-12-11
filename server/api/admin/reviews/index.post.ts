import { createReview } from '~~/server/repositories/review.repository'
import { lerReview } from '~~/shared/utils/review'

/** Cadastra uma avaliação. Nasce com a situação escolhida na tela (padrão: pendente). */
export default defineEventHandler(async (event) => {
  const { tenant, user } = await exigirAvaliacoes(event)
  const r = lerReview(await readBody(event))
  if (!r.ok) throw createError({ statusCode: 422, statusMessage: r.erro })
  const criada = await createReview(serviceSupabase(), tenant.id, r.review, user.id)
  await invalidateTenantCache(tenant.id)
  return criada
})
