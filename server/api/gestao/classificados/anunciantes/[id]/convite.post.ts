import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModeracao, reenviarConvite } from '~~/server/utils/classificados-moderacao'

/** Reenvia o convite de assumir conta a um anunciante cadastrado em nome do dono e que ainda não a assumiu. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  return reenviarConvite(ctx, idDeRota(getRouterParam(event, 'id')))
})
