import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModuloVistorias, agirNaVistoria } from '~~/server/utils/gestao-vistorias'

export default defineEventHandler(async (event) => {
  // Flag antes do id: sem ela, até o 400 diria que a rota existe.
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  const id = idDeRota(getRouterParam(event, 'id'))
  return agirNaVistoria(ctx, id, await readBody(event))
})
