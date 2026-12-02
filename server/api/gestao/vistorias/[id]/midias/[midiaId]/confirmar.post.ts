import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { confirmarMidia } from '~~/server/utils/gestao-vistoria-midias'
import { exigirModuloVistorias } from '~~/server/utils/gestao-vistorias'

/** O upload terminou: o servidor abre o objeto, confere os bytes e grava o hash. Idempotente pelo id. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  const id = idDeRota(getRouterParam(event, 'id'))
  const midiaId = idDeRota(getRouterParam(event, 'midiaId'))
  return confirmarMidia(ctx, id, midiaId)
})
