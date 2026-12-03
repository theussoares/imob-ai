import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { urlDaMidia } from '~~/server/utils/gestao-vistoria-midias'
import { exigirModuloVistorias } from '~~/server/utils/gestao-vistorias'

/** URL assinada de 60 s para abrir uma mídia confirmada. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  const id = idDeRota(getRouterParam(event, 'id'))
  const midiaId = idDeRota(getRouterParam(event, 'midiaId'))
  return urlDaMidia(ctx, id, midiaId)
})
