import { requireAnunciante } from '~~/server/utils/classificados-auth'
import { agirNoAnuncio } from '~~/server/utils/classificados-anuncios'

export default defineEventHandler(async (event) => {
  const sessao = await requireAnunciante(event)
  return agirNoAnuncio(serviceSupabase(), sessao, idDeRota(getRouterParam(event, 'id')), await readBody(event))
})
