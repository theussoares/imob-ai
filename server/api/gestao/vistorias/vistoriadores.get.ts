import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModuloVistorias, listarVistoriadores } from '~~/server/utils/gestao-vistorias'

export default defineEventHandler(async (event) => {
  const ctx = await exigirModuloVistorias(await requireGestaoMember(event))
  return listarVistoriadores(ctx)
})
