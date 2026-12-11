import { getPremiumSite } from '~~/server/repositories/tenant.repository'

/**
 * Configuração crua do site premium, para o editor, com as seções que o
 * recurso libera (`ativas`): a tela só mostra o editor do que a imobiliária
 * tem. 404 sem nenhuma seção.
 */
export default defineEventHandler(async (event) => {
  const { tenant, secoesAtivas } = await exigirSitePremium(event)
  return { config: await getPremiumSite(serviceSupabase(), tenant.id), ativas: secoesAtivas }
})
