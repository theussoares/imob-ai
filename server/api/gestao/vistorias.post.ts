import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModuloVistorias, criarVistoria } from '~~/server/utils/gestao-vistorias'

export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  return criarVistoria(ctx, await readBody(event))
})
