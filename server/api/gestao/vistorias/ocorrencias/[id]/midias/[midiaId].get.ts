import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { urlDaMidiaOcorrencia } from '~~/server/utils/gestao-vistoria-midias'
import { exigirModuloVistorias } from '~~/server/utils/gestao-vistorias'

/** URL assinada de 60 s de uma foto do problema relatado. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  return urlDaMidiaOcorrencia(ctx, idDeRota(getRouterParam(event, 'id')), idDeRota(getRouterParam(event, 'midiaId')))
})
