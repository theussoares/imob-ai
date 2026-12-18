import { requireAnunciante } from '~~/server/utils/classificados-auth'
import { lerAnuncioDaSessao } from '~~/server/utils/classificados-anuncios'

export default defineEventHandler(async (event) => {
  const sessao = await requireAnunciante(event)
  return lerAnuncioDaSessao(serviceSupabase(), sessao, idDeRota(getRouterParam(event, 'id')))
})
