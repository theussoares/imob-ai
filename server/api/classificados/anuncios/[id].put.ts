import { requireAnunciante } from '~~/server/utils/classificados-auth'
import { editarAnuncioDaSessao } from '~~/server/utils/classificados-anuncios'

export default defineEventHandler(async (event) => {
  const sessao = await requireAnunciante(event)
  return editarAnuncioDaSessao(serviceSupabase(), sessao, idDeRota(getRouterParam(event, 'id')), await readBody(event))
})
