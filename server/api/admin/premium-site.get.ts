import { getPremiumSite } from '~~/server/repositories/tenant.repository'

/** Configuração crua do site premium, para o editor. 404 sem o recurso (ver `exigirAvaliacoes`). */
export default defineEventHandler(async (event) => {
  const { tenant } = await exigirAvaliacoes(event)
  return getPremiumSite(serviceSupabase(), tenant.id)
})
