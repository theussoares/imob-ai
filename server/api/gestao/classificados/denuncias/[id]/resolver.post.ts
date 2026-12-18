import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { exigirModeracao, resolverDenuncia } from '~~/server/utils/classificados-moderacao'

/** Desfecho de uma denúncia: `{ desfecho: 'tirar_do_ar' | 'manter' }`. */
export default defineEventHandler(async (event) => {
  const ctx = await exigirModeracao(await requireGestaoMember(event))
  return resolverDenuncia(ctx, idDeRota(getRouterParam(event, 'id')), await readBody(event))
})
