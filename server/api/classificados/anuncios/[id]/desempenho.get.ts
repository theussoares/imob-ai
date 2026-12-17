import { buscarAnuncioDoAnunciante } from '~~/server/repositories/classificados.repository'
import { requireAnunciante } from '~~/server/utils/classificados-auth'
import { lerDias, montarDesempenho } from '~~/server/utils/classificados-metricas'

/**
 * Desempenho do anúncio para o dono. O anúncio é conferido por tenant E anunciante da sessão ANTES de qualquer
 * leitura de métrica: o de outra pessoa é 404, igual ao que não existe (403 confirmaria que o id existe).
 */
export default defineEventHandler(async (event) => {
  const { tenant, anunciante } = await requireAnunciante(event)
  const propertyId = idDeRota(getRouterParam(event, 'id'))
  const dias = lerDias(getQuery(event).dias)
  const db = serviceSupabase()
  if (!(await buscarAnuncioDoAnunciante(db, tenant.id, anunciante.id, propertyId))) {
    throw createError({ statusCode: 404, statusMessage: 'Anúncio não encontrado.' })
  }
  return montarDesempenho(db, tenant.id, propertyId, dias)
})
